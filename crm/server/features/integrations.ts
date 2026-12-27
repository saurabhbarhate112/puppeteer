/** Outgoing connections: webhooks, team chat, SMS / WhatsApp and click-to-call. Each one is off until an administrator adds its credentials. */
import crypto from 'node:crypto';
import { db, now } from '../db/index.ts';
import { getField, hasModule } from '../meta/service.ts';
import { type Ctx } from '../core/access.ts';
import { emit } from '../core/bus.ts';
import { bad } from '../core/errors.ts';
import { notify } from '../core/notify.ts';
import { createRecord } from '../core/records.ts';
import { baseUrl, getSecret, setSecret } from '../core/settings.ts';
import { activityLinks } from '../automation/actions.ts';
import { onJob, Permanent } from '../automation/jobs.ts';
import { table } from '../meta/service.ts';
import { safeEqual, token } from '../security/crypto.ts';
import { request } from '../security/net.ts';

export interface ChatConfig { kind: 'slack' | 'teams' | 'google'; url: string }
export interface TwilioConfig { sid: string; token: string; from: string; whatsappFrom?: string; hook?: string }

/** Shared secret receivers use to check that a webhook really came from this CRM. */
export function webhookSecret(): string {
  let s = getSecret<{ key: string }>('webhook')?.key;
  if (!s) { s = 'whs_' + token(24); setSecret('webhook', { key: s }); }
  return s;
}
const ok = (r: { status: number; body: string }, who: string) => {
  if (r.status >= 200 && r.status < 300) return;
  const e = `${who} answered ${r.status}${r.body ? ': ' + r.body.replace(/\s+/g, ' ').slice(0, 200) : ''}`;
  throw r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 ? new Permanent(e) : new Error(e);
};

export async function postChat(c: ChatConfig, text: string, link?: { url: string; label: string }): Promise<void> {
  const body = c.kind === 'teams'
    ? { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body: [{ type: 'TextBlock', text, wrap: true }], ...(link ? { actions: [{ type: 'Action.OpenUrl', title: link.label, url: link.url }] } : {}) } }] }
    : { text: link ? `${text}\n<${link.url}|${link.label}>` : text };
  ok(await request(c.url, { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), 'The chat service');
}

async function twilio(c: TwilioConfig, path: string, form: Record<string, string>): Promise<any> {
  const r = await request(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.sid)}/${path}.json`, { trusted: true, body: new URLSearchParams(form).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(`${c.sid}:${c.token}`).toString('base64') } });
  if (r.status >= 300) { let m = ''; try { m = JSON.parse(r.body).message; } catch { /* not JSON */ } ok({ status: r.status, body: m || r.body }, 'Twilio'); }
  return JSON.parse(r.body);
}
export const phoneE164 = (s: string) => { const d = s.replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '').replace(/^00/, '+'); return d; };

/** Ring the user's own phone first, then connect the customer. Logs the call. */
export async function clickToCall(ctx: Ctx, module: string, rec: any, number: string): Promise<{ mode: 'twilio' | 'tel'; callId: number }> {
  const c = getSecret<TwilioConfig>('twilio');
  const me = db.value<string>('SELECT phone FROM users WHERE id = ?', [ctx.user.id]);
  const callId = createRecord(ctx, 'calls', { name: `Call with ${rec.name}`, direction: 'Outgoing', start_at: now(), status: 'Planned', phone_number: number, owner_id: ctx.user.id, ...activityLinks(module, rec) });
  if (!c?.sid || !c.from) return { mode: 'tel', callId };
  if (!me) throw bad('Add your own phone number in your profile first: the CRM rings you, then connects the customer');
  const safe = phoneE164(number);
  if (!/^\+?\d{5,15}$/.test(safe)) throw bad('That does not look like a phone number');
  await twilio(c, 'Calls', { To: phoneE164(me), From: c.from, Twiml: `<Response><Dial callerId="${phoneE164(c.from)}">${safe}</Dial></Response>` });
  return { mode: 'twilio', callId };
}

/** Text messages arriving at the Twilio number. */
export function inboundSms(url: string, signature: string, form: Record<string, string>): boolean {
  const c = getSecret<TwilioConfig>('twilio');
  if (!c?.token) return false;
  const want = crypto.createHmac('sha1', c.token).update(url + Object.keys(form).sort().map((k) => k + form[k]).join('')).digest('base64');
  if (!safeEqual(want, signature)) return false;
  const wa = form.From?.startsWith('whatsapp:');
  const from = (form.From ?? '').replace('whatsapp:', '');
  const digits = from.replace(/\D/g, '').slice(-9);
  if (form.MessageSid && db.get('SELECT 1 FROM messages WHERE external_id = ?', [form.MessageSid])) return true;
  let hit: { id: number; module: string; name: string; owner_id: number } | null = null;
  for (const m of ['contacts', 'leads', 'accounts']) {
    const cols = ['mobile', 'phone'].filter((k) => getField(m, k));
    const norm = (k: string) => `replace(replace(replace(replace(replace(COALESCE(${k}, ''), ' ', ''), '-', ''), '(', ''), ')', ''), '.', '')`;
    const r = digits.length >= 7 ? db.get(`SELECT id, name, owner_id FROM ${table(m)} WHERE deleted_at IS NULL AND (${cols.map((k) => `${norm(k)} LIKE ?`).join(' OR ')}) ORDER BY id DESC LIMIT 1`, cols.map(() => `%${digits}`)) : null;
    if (r) { hit = { ...(r as any), module: m }; break; }
  }
  db.insert('messages', { channel: wa ? 'whatsapp' : 'sms', direction: 'in', module: hit?.module ?? null, record_id: hit?.id ?? null, user_id: null, number: from, body: String(form.Body ?? '').slice(0, 4000), status: 'received', external_id: form.MessageSid ?? null, at: now() });
  if (hit) { notify([hit.owner_id], 'email', `${hit.name} sent you a ${wa ? 'WhatsApp message' : 'text message'}`, { body: form.Body, module: hit.module, recordId: hit.id }); emit({ type: 'record', module: hit.module, ids: [hit.id], by: 0 }); }
  return true;
}

export function registerIntegrations(): void {
  onJob('webhook', async (p) => {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto.createHmac('sha256', webhookSecret()).update(`${ts}.${p.body ?? ''}`).digest('hex');
    const headers: Record<string, string> = { ...(p.body ? { 'content-type': 'application/json' } : {}), 'x-hearth-timestamp': ts, 'x-hearth-signature': `sha256=${sig}` };
    for (const [k, v] of Object.entries(p.headers ?? {})) if (/^[\w-]{1,80}$/.test(k) && !/^(host|content-length|transfer-encoding|connection)$/i.test(k)) headers[k.toLowerCase()] = String(v).replace(/[\r\n]/g, '');
    ok(await request(p.url, { method: p.method, headers, body: p.body }), 'The receiving service');
  });
  onJob('chat.post', async (p) => {
    const c = getSecret<ChatConfig>('chat');
    if (!c?.url) throw new Permanent('Team chat is not connected. Add it in Settings → Integrations.');
    await postChat(c, p.text, p.id ? { url: `${baseUrl()}/${p.module}/${p.id}`, label: 'Open in CRM' } : undefined);
  });
  onJob('sms.send', async (p, job) => {
    const c = getSecret<TwilioConfig>('twilio');
    const row = db.get('SELECT id FROM messages WHERE external_id = ?', [`job:${job.id}`]) ?? { id: db.insert('messages', { channel: p.channel, direction: 'out', module: p.module, record_id: p.recordId, user_id: p.userId, number: p.number, body: p.body, status: 'queued', external_id: `job:${job.id}`, at: now() }) };
    const from = p.channel === 'whatsapp' ? c?.whatsappFrom : c?.from;
    try {
      if (!c?.sid || !from) throw new Permanent(`${p.channel === 'whatsapp' ? 'WhatsApp' : 'Text messaging'} is not connected. Add Twilio in Settings → Integrations.`);
      const pre = p.channel === 'whatsapp' ? 'whatsapp:' : '';
      const r = await twilio(c, 'Messages', { To: pre + phoneE164(p.number), From: pre + from.replace('whatsapp:', ''), Body: p.body });
      db.run("UPDATE messages SET status = 'sent', error = NULL, external_id = ? WHERE id = ?", [r.sid, row.id]);
    } catch (e) {
      const last = e instanceof Permanent || job.attempts >= job.max_attempts;
      db.run('UPDATE messages SET status = ?, error = ? WHERE id = ?', [last ? 'failed' : 'queued', (e as Error).message.slice(0, 300), row.id]);
      throw e;
    } finally { if (p.module && hasModule(p.module)) emit({ type: 'record', module: p.module, ids: [p.recordId], by: 0 }); }
  });
}

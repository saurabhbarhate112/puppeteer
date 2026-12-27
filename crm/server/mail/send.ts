/** Outgoing email: rendering, opt-out rules, tracking and delivery through SMTP. */
import nodemailer, { type Transporter } from 'nodemailer';
import { db, json, now } from '../db/index.ts';
import { getField, hasModule, table } from '../meta/service.ts';
import { usersById } from '../core/access.ts';
import { emit } from '../core/bus.ts';
import { filePath, getFile } from '../core/files.ts';
import { SHAREABLE, shareLink } from '../features/share.ts';
import { escapeHtml, merge } from '../core/merge.ts';
import { setNotifyMailer } from '../core/notify.ts';
import { baseUrl, getSecret, getSetting, org } from '../core/settings.ts';
import { decrypt, hmac, token } from '../security/crypto.ts';
import { enqueue, onJob, Permanent } from '../automation/jobs.ts';
import { accessToken, dropToken } from './microsoft.ts';

export interface Smtp { host: string; port: number; secure: boolean; user: string; pass: string; fromName?: string; fromEmail: string; perMinute?: number; /** Account whose Microsoft sign-in replaces the password. */ oauth?: number }

interface Sender { smtp: Smtp; accountId: number | null }
const pick = (r: any): Sender | null => { const s = json<Smtp | null>(r?.smtp ? decrypt(r.smtp) : null, null); return s?.host ? { smtp: { ...s, fromEmail: s.fromEmail || r.email, fromName: s.fromName || r.name, oauth: r.oauth ? r.id : undefined }, accountId: r.id as number } : null; };
/** For alerts, invitations and password resets: the company's mail server, or else the first mailbox the team shares. */
export function companySender(): Sender | null {
  const s = getSecret<Smtp>('smtp');
  return s?.host ? { smtp: s, accountId: null } : pick(db.get('SELECT * FROM email_accounts WHERE shared = 1 AND active = 1 AND smtp IS NOT NULL ORDER BY id LIMIT 1'));
}
/** The mailbox a message leaves from: chosen account → sender's own → the company's. */
export function senderFor(userId: number | null, accountId?: number | null): Sender | null {
  if (accountId) return pick(db.get('SELECT * FROM email_accounts WHERE id = ? AND active = 1 AND (shared = 1 OR user_id = ?)', [accountId, userId]));
  const own = userId ? pick(db.get('SELECT * FROM email_accounts WHERE user_id = ? AND active = 1 AND smtp IS NOT NULL ORDER BY id LIMIT 1', [userId])) : null;
  return own ?? companySender();
}
export const canSend = (userId: number | null) => !!senderFor(userId);

const pool = new Map<string, Transporter>();
/** Signs in with a password or a Microsoft token. A token only ever travels encrypted. */
const connection = (s: Smtp, access?: string) => ({ host: s.host, port: s.port, secure: s.secure, requireTLS: !!access && s.port === 587, auth: access ? { type: 'OAuth2', user: s.user, accessToken: access } : s.user ? { user: s.user, pass: s.pass } : undefined });
export async function transport(s: Smtp): Promise<Transporter> {
  const access = s.oauth ? await accessToken(s.oauth) : undefined, k = JSON.stringify([s.host, s.port, s.secure, s.user, access ?? s.pass]);
  let t = pool.get(k);
  if (!t) {
    if (pool.size > 20) { for (const x of pool.values()) x.close(); pool.clear(); }
    t = nodemailer.createTransport({ ...connection(s, access), pool: true, maxConnections: 3, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000 } as any);
    pool.set(k, t);
  }
  return t;
}
export async function testSmtp(s: Smtp, access?: string): Promise<void> {
  const t = nodemailer.createTransport({ ...connection(s, access), connectionTimeout: 10000, greetingTimeout: 10000 } as any);
  try { await t.verify(); } finally { t.close(); }
}
export const closeMail = () => { for (const t of pool.values()) t.close(); pool.clear(); };

export function toText(html: string): string {
  return html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|h\d|tr|table)>/gi, '\n').replace(/<li[^>]*>/gi, '• ').replace(/<\/li>/gi, '\n')
    .replace(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, u, t) => { const x = t.replace(/<[^>]+>/g, '').trim(); return x && x !== u ? `${x} (${u})` : u; })
    .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Nothing active belongs in an email; mail programs drop it and spam filters punish it. */
export const inert = (html: string) => html.replace(/<(script|iframe|object|embed|form|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, '').replace(/(<[^>]*?)\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '$1').replace(/((?:href|src)\s*=\s*["']?)\s*(?:javascript|vbscript|data:text)[^"'>\s]*/gi, '$1#');

export interface OutEmail {
  module?: string; recordId?: number; rec?: any; to: string[]; cc?: string[]; bcc?: string[];
  templateId?: number; subject?: string; body?: string; userId: number | null; accountId?: number | null;
  /** Sent by the system rather than a person: respects opt-out and carries an unsubscribe link. */ automated?: boolean;
  fileIds?: number[]; runAt?: string; campaignId?: number; cadenceId?: number; mailingId?: number; replyTo?: number; private?: boolean; extra?: Record<string, string>;
}
export const isUnsubscribed = (email: string) => !!db.get('SELECT 1 FROM unsubscribes WHERE email = ?', [email]);

/** Store a message and put it on the queue. Returns its id, or 0 when everyone has opted out. */
export function queueEmail(m: OutEmail): number {
  const t = m.templateId ? db.get('SELECT subject, body FROM email_templates WHERE id = ?', [m.templateId]) : null;
  const module = m.module ?? '';
  let to = m.to;
  if (m.automated) { if (m.rec?.email_opt_out) return 0; to = to.filter((e) => !isUnsubscribed(e)); if (!to.length) return 0; }
  let extra = m.extra;
  if (m.recordId && SHAREABLE.includes(module) && ((m.body ?? '') + (t?.body ?? '')).includes('{{document_link}}')) extra = { ...extra, document_link: shareLink(null, module, m.recordId) };
  const opts = { userId: m.userId ?? undefined, extra };
  const subject = merge(m.subject || t?.subject || '(no subject)', module, m.rec, opts).replace(/[\r\n]+/g, ' ').slice(0, 500);
  const html = inert(merge(m.body || t?.body || '', module, m.rec, { ...opts, extra: extra?.document_link ? { ...extra, document_link: `<a href="${extra.document_link}">${extra.document_link}</a>` } : extra, html: true }));
  const tok = token(18);
  const from = senderFor(m.userId, m.accountId);
  const parent = m.replyTo ? db.get('SELECT message_id, thread FROM emails WHERE id = ?', [m.replyTo]) : null;
  const domain = (from?.smtp.fromEmail ?? 'hearth.local').split('@').pop();
  const id = db.insert('emails', {
    direction: 'out', account_id: from?.accountId ?? null, user_id: m.userId, from_addr: from?.smtp.fromEmail ?? '', to_addrs: to.join(', '), cc: (m.cc ?? []).join(', '), bcc: (m.bcc ?? []).join(', '), subject, html, body_text: toText(html),
    message_id: `<${tok}@${domain}>`, in_reply_to: parent?.message_id ?? null, thread: parent?.thread ?? tok, status: m.runAt && m.runAt > now() ? 'scheduled' : 'queued', at: m.runAt && m.runAt > now() ? m.runAt : now(),
    token: tok, template_id: m.templateId ?? null, campaign_id: m.campaignId ?? null, cadence_id: m.cadenceId ?? null, mailing_id: m.mailingId ?? null, file_ids: JSON.stringify(m.fileIds ?? []), private: m.private,
  });
  linkEmail(id, [...to, ...(m.cc ?? [])], m.module && m.recordId ? { module: m.module, id: m.recordId } : undefined);
  enqueue('email.send', { id, automated: !!m.automated }, { runAt: m.runAt, key: `email:${id}`, recordId: m.recordId });
  return id;
}

/** File a message under the record it was sent from and everyone in the CRM with a matching address. */
export function linkEmail(emailId: number, addresses: string[], rec?: { module: string; id: number }): { module: string; id: number }[] {
  const links = new Map<number, string>();
  if (rec) links.set(rec.id, rec.module);
  for (const a of addresses.map((x) => x.toLowerCase())) {
    for (const m of ['contacts', 'leads', 'accounts', 'vendors']) {
      if (!hasModule(m) || !getField(m, 'email')) continue;
      const second = m === 'contacts' ? ' OR secondary_email = ?' : '';
      for (const r of db.all(`SELECT id${m === 'contacts' ? ', account_id' : ''} FROM ${table(m)} WHERE (email = ?${second}) AND deleted_at IS NULL${m === 'leads' ? ' AND converted_at IS NULL' : ''} LIMIT 5`, second ? [a, a] : [a])) { links.set(r.id, m); if (r.account_id) links.set(r.account_id, 'accounts'); }
    }
  }
  if (rec && hasModule(rec.module)) {
    const row = db.get(`SELECT * FROM ${table(rec.module)} WHERE id = ?`, [rec.id]);
    for (const [k, m] of [['account_id', 'accounts'], ['deal_id', 'deals']]) if (row?.[k]) links.set(row[k], m);
  }
  for (const [id, module] of links) {
    db.run('INSERT OR IGNORE INTO email_links (email_id, record_id, module) VALUES (?, ?, ?)', [emailId, id, module]);
    db.run(`UPDATE ${table(module)} SET last_activity_at = MAX(COALESCE(last_activity_at, ''), ?) WHERE id = ?`, [now(), id]);
  }
  return [...links].map(([id, module]) => ({ id, module }));
}

export const unsubToken = (email: string) => `${Buffer.from(email.toLowerCase()).toString('base64url')}.${hmac('unsub:' + email.toLowerCase()).slice(0, 22)}`;
export const clickSig = (tok: string, url: string) => hmac(`click:${tok}:${url}`).slice(0, 22);
/** Links in email only work when other people can reach this server. */
const publicUrl = () => (org().baseUrl ? baseUrl() : '');

function decorate(e: any, automated: boolean): { html: string; headers: Record<string, string> } {
  let html: string = e.html;
  const headers: Record<string, string> = {};
  const base = publicUrl();
  const single = !e.to_addrs.includes(',');
  if (base && getSetting('mail')?.tracking !== false) {
    html = html.replace(/(<a\s[^>]*?href=")(https?:\/\/[^"]+)(")/gi, (all, a, url, z) => {
      const u = url.replace(/&amp;/g, '&');
      return u.startsWith(base) ? all : `${a}${base}/t/c/${e.token}?u=${encodeURIComponent(u)}&s=${clickSig(e.token, u)}${z}`;
    });
    html += `<img src="${base}/t/o/${e.token}.gif" width="1" height="1" alt="" style="display:none">`;
  }
  if (automated) {
    if (base && single) {
      const u = `${base}/u/${unsubToken(e.to_addrs)}`;
      html += `<p style="margin-top:28px;font-size:12px;color:#777">You received this from ${escapeHtml(org().company)}${org().address ? ', ' + escapeHtml(org().address.replace(/\n/g, ', ')) : ''}. <a href="${u}" style="color:#777">Unsubscribe</a></p>`;
      headers['List-Unsubscribe'] = `<${u}>`;
      headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    } else {
      html += `<p style="margin-top:28px;font-size:12px;color:#777">You received this from ${escapeHtml(org().company)}. Reply with “unsubscribe” to stop receiving these messages.</p>`;
      headers['List-Unsubscribe'] = `<mailto:${e.from_addr}?subject=unsubscribe>`;
    }
  }
  return { html: `<!doctype html><html><body style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5;color:#1b1f1d">${html}</body></html>`, headers };
}

async function deliver(id: number, automated: boolean): Promise<void> {
  const e = db.get('SELECT * FROM emails WHERE id = ?', [id]);
  if (!e || e.status === 'sent' || e.status === 'cancelled') return;
  const s = senderFor(e.user_id, e.account_id) ?? senderFor(e.user_id);
  if (!s) { db.run("UPDATE emails SET status = 'failed', error = ? WHERE id = ?", ['Outgoing email is not set up. Add it in Settings → Connections.', id]); throw new Permanent('Outgoing email is not set up'); }
  const { html, headers } = decorate({ ...e, from_addr: s.smtp.fromEmail }, automated);
  const attachments = json<number[]>(e.file_ids, []).map((f) => getFile(f)).filter((f) => !!f).map((f) => ({ filename: f!.name as string, path: filePath(f!.sha), contentType: f!.mime as string }));
  try {
    await (await transport(s.smtp)).sendMail({
      from: { name: s.smtp.fromName || usersById().get(e.user_id)?.name || org().company, address: s.smtp.fromEmail }, to: e.to_addrs, cc: e.cc || undefined, bcc: e.bcc || undefined, subject: e.subject, html, text: e.body_text,
      messageId: e.message_id, inReplyTo: e.in_reply_to || undefined, references: e.in_reply_to || undefined, headers, attachments,
    });
    db.run("UPDATE emails SET status = 'sent', error = NULL, at = ?, from_addr = ? WHERE id = ?", [now(), s.smtp.fromEmail, id]);
  } catch (err: any) {
    const again = err.code === 'EAUTH' && !err.microsoft && !!s.smtp.oauth && dropToken(s.smtp.oauth);
    const permanent = !again && (err.responseCode >= 500 || err.code === 'EAUTH' || (err.code === 'EENVELOPE' && !(err.responseCode >= 400))); // 4xx means “try again later”
    db.run('UPDATE emails SET status = ?, error = ? WHERE id = ?', [permanent ? 'failed' : 'queued', String(err.message).slice(0, 500), id]);
    throw permanent ? new Permanent(err.message) : err;
  } finally {
    for (const l of db.all('SELECT record_id, module FROM email_links WHERE email_id = ?', [id])) emit({ type: 'record', module: l.module, ids: [l.record_id], by: 0 });
  }
}

export function registerMail(): void {
  onJob('email.send', async (p, job) => {
    try { await deliver(p.id, p.automated); } catch (e) {
      if (job.attempts >= job.max_attempts) db.run("UPDATE emails SET status = 'failed' WHERE id = ? AND status = 'queued'", [p.id]);
      throw e;
    }
  });
  onJob('email.system', async (p) => {
    const s = companySender()?.smtp;
    if (!s) throw new Permanent('Outgoing email is not set up');
    await (await transport(s)).sendMail({ from: { name: s.fromName || org().company, address: s.fromEmail }, to: p.to, subject: p.subject, html: p.html, text: toText(p.html), attachments: p.attachments, icalEvent: p.ics ? { method: 'REQUEST', content: p.ics } : undefined });
  });
  setNotifyMailer((userId, title, body, module, recordId) => {
    const u = usersById().get(userId);
    if (!u || !systemMailReady()) return;
    const url = module && recordId ? `${baseUrl()}/${module}/${recordId}` : baseUrl();
    systemEmail(u.email, title, `<p>${escapeHtml(title)}</p>${body ? `<p style="color:#555">${escapeHtml(body).replace(/\n/g, '<br>')}</p>` : ''}<p><a href="${url}">Open in ${escapeHtml(org().company)} CRM</a></p>`);
  });
}

/** Mail from the CRM itself (invites, password resets, alerts, scheduled reports). */
export function systemEmail(to: string | string[], subject: string, html: string, x: { attachments?: any[]; ics?: string } = {}): void {
  enqueue('email.system', { to, subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 300), html, ...x }, { maxAttempts: 4 });
}
export const systemMailReady = () => !!companySender();

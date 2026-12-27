/** Email, templates, mailings, campaign members, mailboxes, text messages and calls. */
import type { FastifyInstance } from 'fastify';
import { db, json, marks, now } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { can, canRecord, isAdmin, need, needRecord, requireAdmin, userName, visibility, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { getFile, saveBuffer } from '../core/files.ts';
import { merge } from '../core/merge.ts';
import { getRecord, load } from '../core/records.ts';
import { countRecords, whereFor, type ListQuery } from '../core/query.ts';
import { isEmail } from '../core/values.ts';
import { baseUrl, getSecret } from '../core/settings.ts';
import { cancelJobs, enqueue } from '../automation/jobs.ts';
import { emailOf, phoneOf } from '../automation/actions.ts';
import { documentPdf } from '../features/pdf.ts';
import { SHAREABLE, shareLink } from '../features/share.ts';
import { clickToCall } from '../features/integrations.ts';
import { canSend, isUnsubscribed, queueEmail, senderFor, testSmtp, type Smtp } from '../mail/send.ts';
import { finishSignIn, seal, servers, startSignIn } from '../mail/microsoft.ts';
import { syncAccount, testImap, type Imap } from '../mail/inbound.ts';
import { resubscribe, unsubscribe } from '../mail/track.ts';
import { decrypt, encrypt } from '../security/crypto.ts';
import { checkHost } from '../security/net.ts';
import { email as emailField, filter, id, maybeId, name, num, parse, text, z } from '../http.ts';
import { limited } from '../security/limits.ts';

/** Own mail always; other people's only when it is not private and belongs to a record you can open. */
export function emailVisible(ctx: Ctx, e: any): boolean {
  if (e.user_id === ctx.user.id) return true;
  if (e.private) return false;
  if (e.account_id && db.get('SELECT 1 FROM email_accounts WHERE id = ? AND shared = 1', [e.account_id])) return true;
  return db.all('SELECT module, record_id FROM email_links WHERE email_id = ?', [e.id]).some((l) => canRecord(ctx, l.module, l.record_id));
}
const emailRow = (e: any) => ({ id: e.id, direction: e.direction, from: e.from_addr, to: e.to_addrs, cc: e.cc, subject: e.subject, preview: (e.preview ?? e.body_text ?? '').slice(0, 200), at: e.at, status: e.status, error: e.error, opens: e.opens, clicks: e.clicks, openedAt: e.opened_at, repliedAt: e.replied_at, read: !!e.is_read, private: !!e.private, by: userName(e.user_id), files: json<any[]>(e.file_ids, []).length, campaignId: e.campaign_id });
const addresses = z.array(z.string().trim().refine(isEmail, 'One of the addresses is not valid')).max(50);

export const smtpSchema = z.object({ host: z.string().trim().min(1).max(200), port: z.number().int().min(1).max(65535), secure: z.boolean(), user: z.string().max(200).default(''), pass: z.string().max(500).default(''), fromName: z.string().max(120).default(''), fromEmail: emailField, perMinute: z.number().int().min(1).max(2000).default(60) });
const imapSchema = z.object({ host: z.string().trim().min(1).max(200), port: z.number().int().min(1).max(65535), secure: z.boolean(), user: z.string().max(200), pass: z.string().max(500).default('') });
export const mailError = (e: any): string => (e.authenticationFailed || e.responseCode === 535 || e.code === 'EAUTH' ? 'The mail server rejected the user name or password. Many providers need an “app password” here.' : e.code === 'ENOTFOUND' || e.code === 'EDNS' ? 'That mail server address could not be found.' : e.code === 'ETIMEDOUT' || e.code === 'ESOCKET' || e.code === 'ECONNREFUSED' ? 'Could not connect. Check the port and whether encryption (TLS) is on.' : e.message);

export default async function mail(api: FastifyInstance): Promise<void> {
  /* ---------- reading and writing ---------- */
  api.get('/emails', async (req: any) => {
    const ctx: Ctx = req.ctx, box = String(req.query.box ?? 'inbox'), q = String(req.query.q ?? '').slice(0, 100), page = Math.max(1, Number(req.query.page) || 1);
    const shared = db.all('SELECT id FROM email_accounts WHERE shared = 1').map((a) => a.id);
    const mine = `(e.user_id = ? OR (e.private = 0 AND e.account_id IN (${marks(shared.length) || 'NULL'})))`;
    const where: Record<string, string> = { inbox: `e.direction = 'in' AND ${mine}`, sent: `e.direction = 'out' AND e.status = 'sent' AND e.campaign_id IS NULL AND ${mine}`, scheduled: `e.status = 'scheduled' AND ${mine}`, failed: `e.status IN ('failed', 'bounced') AND ${mine}`, waiting: `e.direction = 'out' AND e.status = 'sent' AND e.replied_at IS NULL AND e.campaign_id IS NULL AND ${mine}`, opened: `e.direction = 'out' AND e.opens > 0 AND e.replied_at IS NULL AND e.campaign_id IS NULL AND ${mine}` };
    if (!where[box]) throw notFound();
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await db.read(`SELECT e.*, substr(e.body_text, 1, 200) AS preview FROM emails e WHERE ${where[box]}${q ? " AND (e.subject LIKE ? ESCAPE '\\' OR e.from_addr LIKE ? ESCAPE '\\' OR e.to_addrs LIKE ? ESCAPE '\\')" : ''} ORDER BY e.at DESC LIMIT 51 OFFSET ?`, [ctx.user.id, ...shared, ...(q ? [like, like, like] : []), (page - 1) * 50]);
    const links = rows.length ? db.all(`SELECT * FROM email_links WHERE email_id IN (${marks(rows.length)})`, rows.map((r) => r.id)) : [];
    return {
      hasMore: rows.length > 50, unread: Number(db.value(`SELECT COUNT(*) FROM emails e WHERE e.direction = 'in' AND e.is_read = 0 AND ${mine}`, [ctx.user.id, ...shared])),
      rows: rows.slice(0, 50).map((r) => ({ ...emailRow(r), links: links.filter((l) => l.email_id === r.id && hasModule(l.module)).slice(0, 3).map((l) => ({ module: l.module, id: l.record_id, name: canRecord(ctx, l.module, l.record_id) ? load(l.module, l.record_id)?.name : null })).filter((l) => l.name) })),
    };
  });
  api.get('/emails/:id', async (req: any) => {
    const ctx: Ctx = req.ctx, e = db.get('SELECT * FROM emails WHERE id = ?', [num(req.params.id)]);
    if (!e || !emailVisible(ctx, e)) throw notFound('That email does not exist or is private');
    if (!e.is_read && !ctx.readonly) db.run('UPDATE emails SET is_read = 1 WHERE id = ?', [e.id]);
    const full = (x: any) => ({ ...emailRow(x), html: x.html, text: x.body_text, bcc: x.user_id === ctx.user.id ? x.bcc : '', attachments: json<number[]>(x.file_ids, []).map((f) => getFile(f)).filter(Boolean).map((f: any) => ({ id: f.id, name: f.name, size: f.size, mime: f.mime })), mine: x.user_id === ctx.user.id });
    const thread = e.thread ? db.all('SELECT * FROM emails WHERE thread = ? AND id <> ? ORDER BY at DESC LIMIT 50', [e.thread, e.id]).filter((x) => emailVisible(ctx, x)) : [];
    return {
      ...full(e), thread: thread.map(full),
      links: db.all('SELECT module, record_id AS id FROM email_links WHERE email_id = ?', [e.id]).filter((l) => canRecord(ctx, l.module, l.id)).map((l) => ({ ...l, name: load(l.module, l.id)!.name })),
      events: db.all('SELECT type, at, url FROM email_events WHERE email_id = ? ORDER BY id DESC LIMIT 100', [e.id]),
    };
  });
  api.post('/emails', async (req: any) => {
    const ctx: Ctx = req.ctx;
    const b = parse(z.object({ module: z.string().max(60).optional(), recordId: id.optional(), to: addresses.min(1), cc: addresses.default([]), bcc: addresses.default([]), subject: z.string().trim().max(500), body: z.string().max(500000), templateId: id.optional(), accountId: maybeId, fileIds: z.array(id).max(20).default([]), sendAt: z.string().datetime().nullish(), replyTo: id.optional(), private: z.boolean().default(false), attachPdf: z.boolean().default(false), markSent: z.boolean().default(false) }), req.body);
    if (!canSend(ctx.user.id)) throw bad('Connect your mailbox first, in Settings → Email accounts');
    if (limited(`mail:${ctx.user.id}`, 300, 3600)) throw bad('You have sent a lot of email in the last hour. Use a mailing for larger groups.');
    let rec: any = null;
    if (b.module && b.recordId) { needRecord(ctx, b.module, b.recordId); rec = getRecord(ctx, b.module, b.recordId); }
    if (b.accountId && !senderFor(ctx.user.id, b.accountId)) throw bad('That mailbox cannot send email');
    for (const f of b.fileIds) { const x = getFile(f); if (!x || x.user_id !== ctx.user.id) throw bad('One of the attachments is no longer available'); }
    if (b.replyTo) { const p = db.get('SELECT * FROM emails WHERE id = ?', [b.replyTo]); if (!p || !emailVisible(ctx, p)) throw notFound(); }
    if (b.attachPdf && rec && getModule(b.module!).features.lineItems) { const f = await documentPdf(b.module!, b.recordId!); b.fileIds.push(saveBuffer(f.data, f.name, ctx.user.id)); }
    const eid = queueEmail({ module: b.module, recordId: b.recordId, rec, to: b.to, cc: b.cc, bcc: b.bcc, subject: b.subject, body: b.body, templateId: b.templateId, accountId: b.accountId, userId: ctx.user.id, fileIds: b.fileIds, runAt: b.sendAt ?? undefined, replyTo: b.replyTo, private: b.private });
    if (b.markSent && rec && b.module && ['quotes', 'invoices'].includes(b.module) && rec.status === 'Draft') { const { updateRecord } = await import('../core/records.ts'); updateRecord(ctx, b.module, rec.id, { status: 'Sent' }); }
    return { id: eid };
  });
  api.delete('/emails/:id', async (req: any) => {
    const e = db.get('SELECT * FROM emails WHERE id = ?', [num(req.params.id)]);
    if (!e || (e.user_id !== req.ctx.user.id && !isAdmin(req.ctx))) throw notFound();
    if (['scheduled', 'queued'].includes(e.status)) { db.run("UPDATE jobs SET status = 'cancelled', done_at = ? WHERE type = 'email.send' AND status = 'pending' AND json_extract(payload, '$.id') = ?", [now(), e.id]); }
    db.run('DELETE FROM emails WHERE id = ?', [e.id]);
    audit(req.ctx, 'email.delete', { name: e.subject });
    return { ok: true };
  });
  api.patch('/emails/:id', async (req: any) => {
    const b = parse(z.object({ read: z.boolean().optional(), private: z.boolean().optional(), link: z.object({ module: z.string(), id }).optional(), unlink: id.optional() }), req.body);
    const ctx: Ctx = req.ctx, e = db.get('SELECT * FROM emails WHERE id = ?', [num(req.params.id)]);
    if (!e || !emailVisible(ctx, e)) throw notFound();
    if (b.read !== undefined) db.run('UPDATE emails SET is_read = ? WHERE id = ?', [b.read, e.id]);
    if (b.private !== undefined) { if (e.user_id !== ctx.user.id) throw forbidden('Only the owner can make an email private'); db.run('UPDATE emails SET private = ? WHERE id = ?', [b.private, e.id]); }
    if (b.link) { needRecord(ctx, b.link.module, b.link.id); db.run('INSERT OR IGNORE INTO email_links (email_id, record_id, module) VALUES (?, ?, ?)', [e.id, b.link.id, b.link.module]); }
    if (b.unlink) db.run('DELETE FROM email_links WHERE email_id = ? AND record_id = ?', [e.id, b.unlink]);
    return { ok: true };
  });
  /** What a message will look like for one record, before it is sent. */
  api.post('/emails/preview', { config: { reads: true } }, async (req: any) => {
    const b = parse(z.object({ module: z.string().max(60).optional(), recordId: id.optional(), subject: z.string().max(500).default(''), body: z.string().max(500000).default(''), templateId: id.optional() }), req.body);
    const ctx: Ctx = req.ctx, t = b.templateId ? template(ctx, b.templateId) : null;
    const rec = b.module && b.recordId ? getRecord(ctx, b.module, b.recordId) : null;
    const extra = rec && SHAREABLE.includes(b.module!) && (t?.body ?? b.body).includes('{{document_link}}') ? { document_link: shareLink(ctx, b.module!, rec.id) } : undefined;
    const o = { userId: ctx.user.id, extra };
    return { subject: merge(t?.subject ?? b.subject, b.module ?? '', rec, o), body: merge(t?.body ?? b.body, b.module ?? '', rec, { ...o, html: true }), to: rec ? emailOf(b.module!, rec) : null, optedOut: rec ? !!rec.email_opt_out || (!!emailOf(b.module!, rec) && isUnsubscribed(emailOf(b.module!, rec)!)) : false };
  });
  api.get('/email-insights', async (req: any) => {
    const ctx: Ctx = req.ctx, days = Math.min(365, Math.max(7, Number(req.query.days) || 30)), since = new Date(Date.now() - days * 864e5).toISOString();
    const everyone = isAdmin(ctx, 'reports');
    const sums = "COUNT(*) AS sent, SUM(opens > 0) AS opened, SUM(clicks > 0) AS clicked, SUM(replied_at IS NOT NULL) AS replied, SUM(status = 'bounced') AS bounced";
    const base = `FROM emails e WHERE e.direction = 'out' AND e.status IN ('sent', 'bounced') AND e.at >= ?${everyone ? '' : ' AND e.user_id = ?'}`, p = everyone ? [since] : [since, ctx.user.id];
    const [total, byTemplate, byPerson] = await Promise.all([db.read(`SELECT ${sums} ${base}`, p), db.read(`SELECT t.name, ${sums} FROM (SELECT * ${base}) e JOIN email_templates t ON t.id = e.template_id GROUP BY t.id ORDER BY sent DESC LIMIT 20`, p), db.read(`SELECT user_id, ${sums} ${base} GROUP BY user_id ORDER BY sent DESC LIMIT 20`, p)]);
    return { days, total: total[0], templates: byTemplate, people: byPerson.map((r) => ({ ...r, name: userName(r.user_id) || 'System' })) };
  });

  /* ---------- templates ---------- */
  const template = (ctx: Ctx, tid: number) => { const t = db.get('SELECT * FROM email_templates WHERE id = ? AND (shared = 1 OR user_id = ?)', [tid, ctx.user.id]); if (!t) throw notFound('That template no longer exists'); return t; };
  const templateBody = z.object({ name, module: z.string().max(60).nullish(), folder: z.string().trim().max(60).default('General'), subject: z.string().trim().min(1).max(500), body: z.string().min(1).max(500000), shared: z.boolean().default(true) });
  api.get('/templates', async (req: any) => db.all('SELECT t.*, (SELECT COUNT(*) FROM emails e WHERE e.template_id = t.id) AS used FROM email_templates t WHERE t.shared = 1 OR t.user_id = ? ORDER BY t.folder, t.name', [req.ctx.user.id]).map((t) => ({ ...t, shared: !!t.shared, mine: t.user_id === req.ctx.user.id || isAdmin(req.ctx, 'massEmail') })));
  const own = (ctx: Ctx, t: any) => { if (t.user_id !== ctx.user.id && !isAdmin(ctx, 'massEmail')) throw forbidden('Only the author or an administrator can change this template'); };
  api.post('/templates', async (req: any) => { const b = parse(templateBody, req.body); if (b.module && !hasModule(b.module)) throw notFound(); return { id: db.insert('email_templates', { ...b, module: b.module || null, folder: b.folder || 'General', user_id: req.ctx.user.id, created_at: now() }) }; });
  api.put('/templates/:id', async (req: any) => { const t = template(req.ctx, num(req.params.id)); own(req.ctx, t); const b = parse(templateBody, req.body); db.update('email_templates', t.id, { ...b, module: b.module || null, updated_at: now() }); return { ok: true }; });
  api.delete('/templates/:id', async (req: any) => { const t = template(req.ctx, num(req.params.id)); own(req.ctx, t); db.run('DELETE FROM email_templates WHERE id = ?', [t.id]); return { ok: true }; });

  /* ---------- mailings (one message to many people) ---------- */
  const audience = z.object({ module: z.string().max(60), filter: filter.nullish(), ids: z.array(id).max(50000).optional(), campaignId: maybeId });
  api.post('/mailings/check', { config: { reads: true } }, async (req: any) => {
    const ctx: Ctx = req.ctx, b = parse(audience, req.body);
    requireAdmin({ ...ctx, readonly: false }, 'massEmail');
    need(ctx, b.module, 'read');
    if (!getField(b.module, 'email')) throw bad('This kind of record has no email address');
    const q: ListQuery = { filter: b.filter, ids: b.ids };
    if (b.campaignId && !b.filter && !b.ids) q.ids = db.all('SELECT record_id FROM campaign_members WHERE campaign_id = ?', [b.campaignId]).map((r) => r.record_id);
    const w = whereFor(ctx, b.module, q);
    const total = await countRecords(ctx, b.module, q);
    const [r] = await db.read(`SELECT COUNT(DISTINCT lower(t.email)) AS n FROM ${table(b.module)} t WHERE ${w.sql} AND t.email IS NOT NULL AND t.email <> ''${getField(b.module, 'email_opt_out') ? ' AND COALESCE(t.email_opt_out, 0) = 0' : ''} AND t.email NOT IN (SELECT email FROM unsubscribes)`, w.params);
    return { total, reachable: r.n };
  });
  api.get('/mailings', async (req: any) => { requireAdmin({ ...req.ctx, readonly: false }, 'massEmail'); return db.all("SELECT m.*, SUM(e.status = 'sent') AS sent, SUM(e.opens > 0) AS opened, SUM(e.clicks > 0) AS clicked, SUM(e.replied_at IS NOT NULL) AS replied, SUM(e.status IN ('bounced', 'failed')) AS bounced FROM mailings m LEFT JOIN emails e ON e.mailing_id = m.id GROUP BY m.id ORDER BY m.id DESC LIMIT 200").map((m) => ({ ...m, record_ids: undefined, by: userName(m.user_id) })); });
  api.post('/mailings', async (req: any) => {
    const ctx: Ctx = req.ctx;
    requireAdmin(ctx, 'massEmail');
    const b = parse(audience.extend({ name, subject: z.string().trim().max(500).default(''), body: z.string().max(500000).default(''), templateId: maybeId, accountId: maybeId, runAt: z.string().datetime().nullish() }), req.body);
    need(ctx, b.module, 'read');
    if (!getField(b.module, 'email')) throw bad('This kind of record has no email address');
    const t = b.templateId ? template(ctx, b.templateId) : null;
    if (!t && !(b.subject && b.body)) throw bad('Write a subject and message, or choose a template');
    if (!senderFor(ctx.user.id, b.accountId)) throw bad('Outgoing email is not set up yet');
    let campaign = b.campaignId;
    if (campaign) needRecord(ctx, 'campaigns', campaign);
    const at = b.runAt && b.runAt > now() ? b.runAt : now();
    const mid = db.insert('mailings', { name: b.name, module: b.module, filter: b.filter ? JSON.stringify(b.filter) : null, record_ids: b.ids ? JSON.stringify(b.ids) : null, campaign_id: campaign, account_id: b.accountId, subject: b.subject || t!.subject, body: b.body || t!.body, template_id: b.templateId, status: 'scheduled', run_at: at, user_id: ctx.user.id, created_at: now() });
    enqueue('mailing.run', { id: mid }, { runAt: at, key: `mailing:${mid}` });
    audit(ctx, 'mailing.create', { module: b.module, name: b.name });
    return { id: mid };
  });
  api.post('/mailings/:id/cancel', async (req: any) => {
    requireAdmin(req.ctx, 'massEmail');
    const m = num(req.params.id);
    if (!db.run("UPDATE mailings SET status = 'cancelled' WHERE id = ? AND status = 'scheduled'", [m]).changes) throw bad('This mailing has already started');
    cancelJobs(`mailing:${m}`);
    return { ok: true };
  });
  /** Send yourself a test copy. */
  api.post('/mailings/test', async (req: any) => {
    const ctx: Ctx = req.ctx, b = parse(z.object({ module: z.string(), recordId: id.optional(), subject: z.string().max(500), body: z.string().max(500000) }), req.body);
    if (!canSend(ctx.user.id)) throw bad('Outgoing email is not set up yet');
    const sample = b.recordId ?? db.value<number>(`SELECT id FROM ${table(getModule(b.module).key)} WHERE deleted_at IS NULL ORDER BY id DESC LIMIT 1`);
    const rec = sample && canRecord(ctx, b.module, sample) ? getRecord(ctx, b.module, sample) : null;
    queueEmail({ to: [ctx.user.email], module: b.module, rec, subject: `[Test] ${b.subject}`, body: b.body, userId: ctx.user.id, private: true });
    return { ok: true };
  });
  api.get('/campaigns/:id/members', async (req: any) => {
    const ctx: Ctx = req.ctx, cid = num(req.params.id);
    needRecord(ctx, 'campaigns', cid);
    const rows = db.all('SELECT * FROM campaign_members WHERE campaign_id = ? ORDER BY added_at DESC LIMIT 2000', [cid]);
    const names = new Map<number, any>();
    for (const m of ['leads', 'contacts']) {
      const ids = rows.filter((r) => r.module === m).map((r) => r.record_id);
      if (!ids.length || !can(ctx, m, 'read')) continue;
      const v = visibility(ctx, m, 'read');
      for (const r of db.all(`SELECT t.id, t.name, t.email FROM ${table(m)} t WHERE t.deleted_at IS NULL AND t.id IN (SELECT value FROM json_each(?)) AND ${v.sql}`, [JSON.stringify(ids), ...v.params])) names.set(r.id, r);
    }
    const stats = db.get(`SELECT COUNT(*) AS members, SUM(module = 'leads') AS leads, SUM(module = 'contacts') AS contacts, SUM(status IN ('Opened', 'Clicked', 'Responded')) AS opened, SUM(status = 'Responded') AS responded FROM campaign_members WHERE campaign_id = ?`, [cid]);
    const deals = db.get("SELECT COUNT(*) AS deals, SUM(CASE WHEN probability = 100 AND closed_at IS NOT NULL THEN amount * fx_rate END) AS won, SUM(CASE WHEN closed_at IS NULL THEN amount * fx_rate END) AS open FROM m_deals WHERE campaign_id = ? AND deleted_at IS NULL", [cid]);
    return { stats: { ...stats, ...deals }, rows: rows.filter((r) => names.has(r.record_id)).slice(0, 500).map((r) => ({ id: r.record_id, module: r.module, status: r.status, at: r.added_at, ...names.get(r.record_id) })) };
  });
  api.patch('/campaigns/:id/members/:rid', async (req: any) => { const cid = num(req.params.id); needRecord(req.ctx, 'campaigns', cid, 'edit'); const b = parse(z.object({ status: z.string().trim().min(1).max(40) }), req.body); db.run('UPDATE campaign_members SET status = ? WHERE campaign_id = ? AND record_id = ?', [b.status, cid, num(req.params.rid)]); return { ok: true }; });
  api.delete('/campaigns/:id/members/:rid', async (req: any) => { const cid = num(req.params.id); needRecord(req.ctx, 'campaigns', cid, 'edit'); db.run('DELETE FROM campaign_members WHERE campaign_id = ? AND record_id = ?', [cid, num(req.params.rid)]); return { ok: true }; });
  api.get('/unsubscribes', async (req: any) => { requireAdmin({ ...req.ctx, readonly: false }, 'massEmail'); return db.all('SELECT email, at, source FROM unsubscribes ORDER BY at DESC LIMIT 1000'); });
  api.post('/unsubscribes', async (req: any) => { requireAdmin(req.ctx, 'massEmail'); const b = parse(z.object({ email: emailField, on: z.boolean() }), req.body); if (b.on) unsubscribe(b.email, `added by ${req.ctx.user.name}`); else resubscribe(b.email); audit(req.ctx, b.on ? 'email.optout' : 'email.optin', { name: b.email }); return { ok: true }; });

  /* ---------- mailboxes ---------- */
  const strip = (cfg: string | null) => { const c = json<any>(cfg ? decrypt(cfg) : null, null); return c ? { ...c, pass: '', hasPass: !!c.pass } : null; };
  const boxView = (a: any) => ({ id: a.id, name: a.name, email: a.email, shared: !!a.shared, inbound: a.inbound, smtp: strip(a.smtp), imap: strip(a.imap), microsoft: !!a.oauth, lastSync: a.last_sync_at, error: a.last_error, active: !!a.active, mine: true, userId: a.user_id });
  api.get('/mailboxes', async (req: any) => db.all(`SELECT * FROM email_accounts WHERE user_id = ?${isAdmin(req.ctx) ? ' OR shared = 1' : ''} ORDER BY id`, [req.ctx.user.id]).map(boxView));
  /** Sender choices when writing an email. */
  api.get('/senders', async (req: any) => { const s = getSecret<Smtp>('smtp'); return [...db.all('SELECT id, name, email FROM email_accounts WHERE active = 1 AND smtp IS NOT NULL AND (user_id = ? OR shared = 1) ORDER BY user_id = ? DESC, id', [req.ctx.user.id, req.ctx.user.id]), ...(s?.host ? [{ id: null, name: s.fromName, email: s.fromEmail }] : [])]; });
  const boxBody = z.object({ name, email: emailField, shared: z.boolean().default(false), inbound: z.enum(['match', 'lead', 'case']).default('match'), smtp: smtpSchema.nullish(), imap: imapSchema.nullish(), active: z.boolean().default(true) });
  async function saveBox(ctx: Ctx, raw: any, old: any): Promise<any> {
    const b = parse(boxBody, raw);
    if (b.shared) requireAdmin(ctx);
    if (!b.smtp && !b.imap) throw bad('Fill in the details for sending, receiving, or both');
    if (old?.oauth) { // the servers are Microsoft's and stay so: a token must never travel to an address typed in here
      if (b.email !== old.email) throw bad('To use another address, connect it as a new mailbox');
      const m = servers({ name: b.name, email: old.email, send: !!b.smtp, receive: !!b.imap });
      return { name: b.name, shared: b.shared, inbound: b.shared ? b.inbound : 'match', smtp: m.smtp ? encrypt(JSON.stringify(m.smtp)) : null, imap: m.imap ? encrypt(JSON.stringify(m.imap)) : null, active: b.active };
    }
    const keep = (n: any, o: string | null) => { if (!n) return null; const was = json<any>(o ? decrypt(o) : null, null); if (!n.pass && was?.pass && was.host === n.host && was.user === n.user) n.pass = was.pass; return n; };
    const smtp = keep(b.smtp, old?.smtp ?? null), imap = keep(b.imap, old?.imap ?? null);
    if (smtp) { if (!isAdmin(ctx)) await checkHost(smtp.host); try { await testSmtp(smtp); } catch (e) { throw bad(`Sending: ${mailError(e)}`); } }
    if (imap) { if (!isAdmin(ctx)) await checkHost(imap.host); try { await testImap(imap as Imap); } catch (e) { throw bad(`Receiving: ${mailError(e)}`); } }
    return { name: b.name, email: b.email, shared: b.shared, inbound: b.shared ? b.inbound : 'match', smtp: smtp ? encrypt(JSON.stringify(smtp)) : null, imap: imap ? encrypt(JSON.stringify(imap)) : null, active: b.active };
  }
  api.post('/mailboxes', async (req: any) => {
    if (limited(`box:${req.ctx.user.id}`, 30, 600)) throw bad('Too many attempts. Wait a few minutes.');
    const v = await saveBox(req.ctx, req.body, null);
    const bid = db.insert('email_accounts', { ...v, user_id: req.ctx.user.id, created_at: now() });
    audit(req.ctx, 'mailbox.add', { name: v.email });
    return { id: bid };
  });
  const box = (ctx: Ctx, bid: number) => { const a = db.get('SELECT * FROM email_accounts WHERE id = ?', [bid]); if (!a || (a.user_id !== ctx.user.id && !(a.shared && isAdmin(ctx)))) throw notFound(); return a; };
  api.put('/mailboxes/:id', async (req: any) => { const a = box(req.ctx, num(req.params.id)); if (limited(`box:${req.ctx.user.id}`, 30, 600)) throw bad('Too many attempts. Wait a few minutes.'); db.update('email_accounts', a.id, await saveBox(req.ctx, req.body, a)); return { ok: true }; });
  /* Microsoft: people sign in there and come back with a code. */
  const signIn = z.object({ id: z.number().int().optional(), name, email: emailField, shared: z.boolean().default(false), inbound: z.enum(['match', 'lead', 'case']).default('match'), send: z.boolean().default(true), receive: z.boolean().default(true) });
  api.post('/mailboxes/microsoft/start', async (req: any) => {
    const b = parse(signIn, req.body);
    if (b.shared) requireAdmin(req.ctx);
    if (!b.send && !b.receive) throw bad('Choose sending, receiving, or both');
    if (b.id) { const o = box(req.ctx, b.id); if (!o.oauth) throw bad('This mailbox does not use Microsoft sign-in'); b.email = o.email; }
    if (limited(`box:${req.ctx.user.id}`, 30, 600)) throw bad('Too many attempts. Wait a few minutes.');
    return { url: startSignIn(req.ctx.user.id, String(req.headers.origin ?? baseUrl()), b) };
  });
  api.post('/mailboxes/microsoft/finish', async (req: any) => {
    const b = parse(z.object({ state: z.string().min(1).max(200), code: z.string().min(1).max(5000) }), req.body), { draft: d, tokens } = await finishSignIn(req.ctx.user.id, b.state, b.code);
    if (d.shared) requireAdmin(req.ctx);
    const old = d.id ? box(req.ctx, d.id) : null, m = servers(d);
    const why = (e: any) => (/5\.7\.139|SmtpClientAuthentication/i.test(`${e.message} ${e.response}`) ? 'sending through other programs is switched off for this mailbox. In the Microsoft 365 admin centre: Users, this person, Mail, Manage email apps, tick “Authenticated SMTP”.' : e.authenticationFailed || e.code === 'EAUTH' ? `Microsoft did not let this account into ${d.email}. Check the address${d.shared ? ', and that you have full access to this shared mailbox' : ', and that you signed in with the same account'}.` : mailError(e));
    if (m.smtp) try { await testSmtp(m.smtp, tokens.access); } catch (e) { throw bad(`Sending: ${why(e)}`); }
    if (m.imap) try { await testImap({ ...m.imap, access: tokens.access }); } catch (e) { throw bad(`Receiving: ${why(e)}`); }
    const v = { name: d.name, email: d.email, shared: d.shared, inbound: d.shared ? d.inbound : 'match', smtp: m.smtp && encrypt(JSON.stringify(m.smtp)), imap: m.imap && encrypt(JSON.stringify(m.imap)), oauth: seal(tokens), active: true, last_error: null };
    const bid = old ? old.id : db.insert('email_accounts', { ...v, user_id: req.ctx.user.id, created_at: now() });
    if (old) db.update('email_accounts', bid, v);
    audit(req.ctx, old ? 'mailbox.signin' : 'mailbox.add', { name: d.email });
    return { id: bid, email: d.email };
  });
  api.delete('/mailboxes/:id', async (req: any) => { const a = box(req.ctx, num(req.params.id)); db.run('DELETE FROM email_accounts WHERE id = ?', [a.id]); audit(req.ctx, 'mailbox.delete', { name: a.email }); return { ok: true }; });
  api.post('/mailboxes/:id/sync', async (req: any) => { const a = box(req.ctx, num(req.params.id)); if (!a.imap) throw bad('This mailbox is not set up for receiving'); try { return await syncAccount(a.id); } catch (e: any) { throw bad(e.message); } });

  /* ---------- texts and calls ---------- */
  api.post('/records/:module/:id/message', async (req: any) => {
    const ctx: Ctx = req.ctx, { module } = req.params, rid = num(req.params.id);
    needRecord(ctx, module, rid);
    const b = parse(z.object({ body: z.string().trim().min(1).max(1600), channel: z.enum(['sms', 'whatsapp']).default('sms'), number: text(40).optional() }), req.body);
    if (!getSecret('twilio')) throw bad('Text messages need a Twilio account. An administrator can connect it in Settings → Connections.');
    const rec = getRecord(ctx, module, rid), number = b.number || phoneOf(module, rec);
    if (!number) throw bad('This record has no phone number');
    enqueue('sms.send', { module, recordId: rid, number, body: merge(b.body, module, rec, { userId: ctx.user.id }), channel: b.channel, userId: ctx.user.id }, { recordId: rid });
    return { ok: true };
  });
  api.post('/records/:module/:id/call', async (req: any) => {
    const ctx: Ctx = req.ctx, { module } = req.params, rid = num(req.params.id);
    needRecord(ctx, module, rid);
    need(ctx, 'calls', 'create');
    const rec = getRecord(ctx, module, rid), number = text(40).parse(req.body?.number ?? '') || phoneOf(module, rec);
    if (!number) throw bad('This record has no phone number');
    return clickToCall(ctx, module, rec, number);
  });
}

/** First-run setup, signing in and out, and everything about “me”. */
import type { FastifyInstance } from 'fastify';
import { config } from '../config.ts';
import { db, json, now } from '../db/index.ts';
import { invalidateMeta, layoutRulesOf, layoutsOf, metaVersion, pipelines } from '../meta/service.ts';
import { CURRENCIES, STANDARD } from '../meta/standard.ts';
import { invalidateAccess, isAdmin, teamOf, usersById, visibleModules, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { ownValues } from '../core/merge.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { NOTIFY_TYPES } from '../core/notify.ts';
import { clearSettings, getSetting, org, security, setSetting, baseUrl, getSecret } from '../core/settings.ts';
import { aiReady } from '../features/assistant.ts';
import { microsoftReady } from '../mail/microsoft.ts';
import { canSend, systemEmail, systemMailReady } from '../mail/send.ts';
import { seedBase } from '../seed/base.ts';
import { addSample } from '../seed/sample.ts';
import { COOKIE, confirmPassword, endSessions, installed, login, setPassword, startSession, trustedHost } from '../security/auth.ts';
import { decrypt, encrypt, hashPassword, newTotpSecret, passwordProblem, sha256, token, verifyTotp } from '../security/crypto.ts';
import { limited } from '../security/limits.ts';
import { email, json as anyJson, name, num, parse, text, z, type Req } from '../http.ts';
import { portalSettings } from '../public/portal.ts';

const validTz = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
const tzField = z.string().max(60).refine(validTz, 'Choose a valid time zone');
const money = (c: string) => CURRENCIES.some(([x]) => x === c);
let settingUp = false;

export function bootData(ctx: Ctx, sid?: string): any {
  const u = db.get('SELECT * FROM users WHERE id = ?', [ctx.user.id])!;
  const o = org();
  const mods = visibleModules(ctx);
  return {
    installed: true, version: config.version, metaVersion,
    user: { id: u.id, name: u.name, email: u.email, title: u.title, phone: u.phone, timezone: u.timezone, tz: ctx.tz, signature: u.signature, prefs: json(u.prefs, {}), roleId: u.role_id, profileId: u.profile_id, available: !!u.available, twoStep: !!u.totp_enabled, admin: ctx.perms.admin.setup ? { setup: true, users: true, customize: true, automation: true, data: true, security: true, massEmail: true, reports: true, viewAll: true, editAll: true, bulk: true } : ctx.perms.admin, team: teamOf(ctx.user.id) },
    step: u.must_change ? 'password' : security().require2fa && !u.totp_enabled ? '2fa' : null,
    org: { company: o.company, currency: o.currency, locale: o.locale, dateFormat: o.dateFormat, weekStart: o.weekStart, fiscalStart: o.fiscalStart, timezone: o.timezone, accent: o.accent, logo: !!o.logoFileId, baseUrl: o.baseUrl },
    modules: mods,
    layouts: Object.fromEntries(mods.map((m) => [m.key, layoutsOf(m.key).filter((l) => l.isDefault || !l.profileIds.length || l.profileIds.includes(ctx.user.profile_id) || isAdmin(ctx))])),
    layoutRules: Object.fromEntries(mods.map((m) => [m.key, layoutRulesOf(m.key).filter((r) => r.active)])),
    pipelines: pipelines(),
    currencies: db.all('SELECT code, name, symbol, rate FROM currencies WHERE active = 1 OR code = ? ORDER BY code', [o.currency]),
    users: [...usersById().values()].map((x) => ({ id: x.id, name: x.name, active: !!x.active })),
    tags: db.all('SELECT name, color FROM tags ORDER BY name LIMIT 500'),
    webTabs: db.all('SELECT id, name, url, icon FROM web_tabs ORDER BY position, id'),
    unread: Number(db.value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read = 0', [ctx.user.id])),
    approvals: Number(db.value("SELECT COUNT(*) FROM approvals a WHERE status = 'pending' AND EXISTS (SELECT 1 FROM json_each(a.approvers) WHERE value = ?)", [ctx.user.id])),
    can: { email: canSend(ctx.user.id), sms: !!getSecret('twilio'), ai: aiReady(), microsoft: microsoftReady(), chat: !!getSecret('chat'), portal: portalSettings().enabled },
    ownValues: ownValues().map(({ key, label }) => ({ key, label })),
    session: sid ? sid.slice(0, 12) : null,
  };
}

export default async function session(api: FastifyInstance): Promise<void> {
  const open = { config: { public: true } }, early = { config: { early: true } };
  api.get('/health', open, async () => ({ ok: true, version: config.version }));
  api.get('/boot', open, async (req: any) => {
    if (!installed()) return { installed: false, currencies: CURRENCIES.map(([code, n]) => ({ code, name: n })), modules: STANDARD.map((m) => ({ key: m.key, plural: m.plural, group: m.group })) };
    if (!req.ctx || req.keyId) return { installed: true, user: null, org: { company: org().company, accent: org().accent, logo: !!org().logoFileId }, canReset: systemMailReady() };
    return bootData(req.ctx, req.sid);
  });

  api.post('/setup', open, async (req: any, reply) => {
    if (installed() || settingUp) throw bad('This CRM is already set up. Sign in instead.');
    if (!trustedHost(req)) throw forbidden('Open the CRM by its local address to finish setup');
    const b = parse(z.object({ company: name, name, email, password: z.string(), currency: z.string().refine(money, 'Choose a currency'), timezone: tzField, locale: z.string().max(20).regex(/^[A-Za-z0-9-]+$/).default('en-US'), dateFormat: z.enum(['dmy', 'mdy', 'ymd']).default('dmy'), weekStart: z.number().int().min(0).max(6).default(1), privateRecords: z.boolean().default(false), hidden: z.array(z.string()).max(30).default([]), sample: z.boolean().default(false), accent: z.string().max(20).default('navy') }), req.body);
    const problem = passwordProblem(b.password, [b.email.split('@')[0], b.name]);
    if (problem) throw bad(problem, { password: problem });
    settingUp = true;
    try {
      const hash = await hashPassword(b.password);
      const uid = db.tx(() => {
        const { adminProfile, topRole } = seedBase({ currency: b.currency, privateRecords: b.privateRecords, hidden: b.hidden.filter((k) => STANDARD.some((m) => m.key === k)) });
        setSetting('org', { company: b.company, currency: b.currency, timezone: b.timezone, locale: b.locale, dateFormat: b.dateFormat, weekStart: b.weekStart, accent: b.accent });
        const id = db.insert('users', { email: b.email, name: b.name, password_hash: hash, role_id: topRole, profile_id: adminProfile, prefs: JSON.stringify({ welcome: true }), signature: `<p>${b.name.replace(/[<>&"]/g, '')}<br>${b.company.replace(/[<>&"]/g, '')}</p>`, created_at: now() });
        db.run('UPDATE dashboards SET owner_id = ?', [id]);
        db.run('UPDATE reports SET owner_id = ?', [id]);
        setSetting('installed', { at: now(), version: config.version });
        return id;
      });
      invalidateAccess();
      audit({ user: { id: uid } as any, ip: req.ip }, 'setup', { name: b.company });
      if (b.sample) addSample(uid);
      startSession(req, reply, uid);
      return { ok: true };
    } catch (e) { invalidateMeta(); invalidateAccess(); clearSettings(); throw e; } finally { settingUp = false; }
  });

  api.post('/login', open, async (req: any, reply) => {
    const b = parse(z.object({ email: z.string().max(254), password: z.string().max(200), code: z.string().max(40).optional() }), req.body);
    if (!installed()) throw bad('Finish setting up first');
    return login(req, reply, b.email, b.password, b.code);
  });
  api.post('/logout', open, async (req: any, reply) => {
    if (req.sid) { db.run('DELETE FROM sessions WHERE id = ?', [req.sid]); audit(req.ctx, 'logout'); }
    (reply as any).clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  api.post('/forgot', open, async (req: any) => {
    const b = parse(z.object({ email: z.string().max(254) }), req.body);
    if (!systemMailReady()) throw bad('Email is not set up on this CRM. Ask your administrator to reset your password.');
    if (!limited(`forgot:${req.ip}`, 5, 900)) {
      const u = db.get('SELECT id, name, email FROM users WHERE email = ? AND active = 1', [b.email.trim()]);
      if (u) {
        const t = token(32);
        setSetting(`reset:${u.id}`, { hash: sha256(t), until: new Date(Date.now() + 36e5).toISOString() });
        systemEmail(u.email, 'Reset your password', `<p>Someone (hopefully you) asked to reset the password for ${u.email}.</p><p><a href="${baseUrl()}/reset/${u.id}.${t}">Choose a new password</a></p><p style="color:#777">This link works for one hour. If it was not you, ignore this message.</p>`);
        audit({ user: u as any, ip: req.ip }, 'password.reset_requested');
      }
    }
    return { ok: true };
  });
  api.post('/reset', open, async (req: any, reply) => {
    const b = parse(z.object({ token: z.string().max(200), password: z.string() }), req.body);
    if (limited(`reset:${req.ip}`, 10, 900)) throw bad('Too many attempts. Try again later.');
    const [uid, t] = b.token.split('.');
    const r = getSetting<any>(`reset:${Number(uid)}`);
    const u = db.get('SELECT * FROM users WHERE id = ? AND active = 1', [Number(uid) || 0]);
    if (!r || !u || !t || r.until < now() || r.hash !== sha256(t)) throw bad('This link has expired. Ask for a new one.');
    const problem = passwordProblem(b.password, [u.email.split('@')[0], u.name]);
    if (problem) throw bad(problem, { password: problem });
    await setPassword(u.id, b.password);
    db.run('DELETE FROM settings WHERE key = ?', [`reset:${u.id}`]);
    setSetting(`reset:${u.id}`, null);
    endSessions(u.id);
    audit({ user: u as any, ip: req.ip }, 'password.reset');
    if (u.totp_enabled) return { ok: true, signIn: true };
    startSession(req, reply, u.id);
    return { ok: true };
  });

  /* ---------- me ---------- */
  api.patch('/me', early, async (req: any) => {
    const b = parse(z.object({ name: name.optional(), title: text().optional(), phone: text(60).optional(), timezone: z.string().max(60).refine((t) => !t || validTz(t), 'Choose a valid time zone').optional(), signature: z.string().max(20000).optional(), available: z.boolean().optional() }), req.body);
    const v: any = { ...b };
    if (Object.keys(v).length) db.update('users', req.ctx.user.id, v);
    invalidateAccess();
    return { ok: true };
  });
  /** Interface choices (theme, columns, sidebar…). Merged key by key; null removes a key. */
  api.patch('/me/prefs', early, async (req: any) => {
    const b = parse(z.record(z.string().max(60), anyJson), req.body);
    const p = json<any>(db.value('SELECT prefs FROM users WHERE id = ?', [req.ctx.user.id]), {});
    for (const [k, v] of Object.entries(b)) if (v === null) delete p[k]; else p[k] = v;
    const s = JSON.stringify(p);
    if (s.length > 200000) throw bad('Too many saved preferences');
    db.run('UPDATE users SET prefs = ? WHERE id = ?', [s, req.ctx.user.id]);
    return { prefs: p };
  });
  api.get('/me/notifications-setup', async (req: any) => ({ types: Object.entries(NOTIFY_TYPES).map(([key, t]) => ({ key, ...t })), chosen: json(db.value('SELECT notify FROM users WHERE id = ?', [req.ctx.user.id]), {}), emailReady: systemMailReady() }));
  api.put('/me/notifications-setup', async (req: any) => {
    const b = parse(z.partialRecord(z.enum(Object.keys(NOTIFY_TYPES) as [string]), z.object({ app: z.boolean(), email: z.boolean() })), req.body);
    db.run('UPDATE users SET notify = ? WHERE id = ?', [JSON.stringify(b), req.ctx.user.id]);
    return { ok: true };
  });
  api.post('/me/password', early, async (req: any) => {
    const b = parse(z.object({ current: z.string(), password: z.string() }), req.body);
    await confirmPassword(req.ctx, b.current).catch((e) => { throw Object.assign(e, { fields: { current: 'Not right' } }); });
    const problem = b.password === b.current ? 'Choose a password you have not used before' : passwordProblem(b.password, [req.ctx.user.email.split('@')[0], req.ctx.user.name]);
    if (problem) throw bad(problem, { password: problem });
    await setPassword(req.ctx.user.id, b.password);
    endSessions(req.ctx.user.id, req.sid);
    audit(req.ctx, 'password.change');
    return { ok: true };
  });
  api.post('/me/2fa/start', early, async (req: any) => {
    if (db.value('SELECT totp_enabled FROM users WHERE id = ?', [req.ctx.user.id])) throw bad('Two-step sign-in is already on');
    const secret = newTotpSecret();
    db.run('UPDATE users SET totp_secret = ? WHERE id = ?', [encrypt(secret), req.ctx.user.id]);
    return { secret, uri: `otpauth://totp/${encodeURIComponent(`${org().company}:${req.ctx.user.email}`)}?secret=${secret}&issuer=${encodeURIComponent(org().company)}` };
  });
  const freshCodes = (uid: number) => { const codes = Array.from({ length: 10 }, () => token(8).replace(/[^a-zA-Z0-9]/g, 'x').toLowerCase().slice(0, 10)); db.run('UPDATE users SET recovery = ? WHERE id = ?', [JSON.stringify(codes.map(sha256)), uid]); return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`); };
  api.post('/me/2fa/confirm', early, async (req: any) => {
    const b = parse(z.object({ code: z.string().max(20) }), req.body);
    if (limited(`2fa:${req.ctx.user.id}`, 20, 600)) throw bad('Too many attempts. Try again later.');
    const u = db.get('SELECT * FROM users WHERE id = ?', [req.ctx.user.id])!;
    const step = u.totp_secret && !u.totp_enabled ? verifyTotp(decrypt(u.totp_secret), b.code) : 0;
    if (!step) throw bad('That code is not right. Check that your phone’s clock is correct.', { code: 'Not right' });
    db.run('UPDATE users SET totp_enabled = 1, totp_last = ? WHERE id = ?', [step, u.id]);
    endSessions(u.id, req.sid);
    audit(req.ctx, '2fa.on');
    return { codes: freshCodes(u.id) };
  });
  api.post('/me/2fa/codes', async (req: any) => { await confirmPassword(req.ctx, req.body?.password); if (!db.value('SELECT totp_enabled FROM users WHERE id = ?', [req.ctx.user.id])) throw bad('Two-step sign-in is off'); return { codes: freshCodes(req.ctx.user.id) }; });
  api.post('/me/2fa/off', async (req: any) => {
    await confirmPassword(req.ctx, req.body?.password);
    if (security().require2fa) throw bad('Your administrator requires two-step sign-in');
    db.run("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last = 0, recovery = '[]' WHERE id = ?", [req.ctx.user.id]);
    audit(req.ctx, '2fa.off');
    return { ok: true };
  });
  api.get('/me/sessions', async (req: any) => db.all('SELECT id, created_at, seen_at, ip, ua FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY seen_at DESC', [req.ctx.user.id, now()]).map((s) => ({ ...s, id: s.id.slice(0, 12), current: s.id === req.sid })));
  api.delete('/me/sessions/:sid', async (req: any) => {
    if (req.params.sid === 'others') endSessions(req.ctx.user.id, req.sid);
    else db.run('DELETE FROM sessions WHERE user_id = ? AND substr(id, 1, 12) = ?', [req.ctx.user.id, req.params.sid]);
    return { ok: true };
  });
  api.get('/me/keys', async (req: any) => db.all('SELECT id, name, prefix, readonly, created_at, used_at, expires_at FROM api_keys WHERE user_id = ? ORDER BY id DESC', [req.ctx.user.id]).map((k) => ({ ...k, readonly: !!k.readonly })));
  api.post('/me/keys', async (req: any) => {
    if (req.keyId) throw forbidden('Create API keys from the app');
    const b = parse(z.object({ name, readonly: z.boolean().default(false), days: z.number().int().min(1).max(3650).nullish(), password: z.string() }), req.body);
    await confirmPassword(req.ctx, b.password);
    const key = `hc_${token(30)}`;
    const id = db.insert('api_keys', { user_id: req.ctx.user.id, name: b.name, prefix: key.slice(0, 9), hash: sha256(key), readonly: b.readonly, created_at: now(), expires_at: b.days ? new Date(Date.now() + b.days * 864e5).toISOString() : null });
    audit(req.ctx, 'apikey.create', { name: b.name });
    return { id, key };
  });
  api.delete('/me/keys/:id', async (req: Req | any) => {
    if (!db.run('DELETE FROM api_keys WHERE id = ? AND user_id = ?', [num(req.params.id), req.ctx.user.id]).changes) throw notFound();
    audit(req.ctx, 'apikey.delete');
    return { ok: true };
  });
  api.post('/me/calendar-link', async (req: any) => {
    let t = db.value<string>('SELECT calendar_token FROM users WHERE id = ?', [req.ctx.user.id]);
    if (!t || req.body?.renew) { t = token(24); db.run('UPDATE users SET calendar_token = ? WHERE id = ?', [t, req.ctx.user.id]); }
    return { url: `${baseUrl()}/ical/${t}.ics` };
  });
}

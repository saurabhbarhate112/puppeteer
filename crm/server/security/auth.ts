/** Sign-in, sessions, API keys and the checks that run before every request. */
import net from 'node:net';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.ts';
import { db, now } from '../db/index.ts';
import { ctxFor, usersById, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { AppError, bad, forbidden } from '../core/errors.ts';
import { baseUrl, getSetting, org, security } from '../core/settings.ts';
import { burnPassword, decrypt, hashPassword, sha256, token, verifyPassword, verifyTotp } from './crypto.ts';
import { limited } from './limits.ts';

export const COOKIE = 'hearth';
export const installed = () => !!getSetting('installed');

/* ---------- where requests may come from ---------- */

export function ipAllowed(ip: string, list = security().allowedIps): boolean {
  if (!list.length) return true;
  const a = ip.replace(/^::ffff:/, '');
  if (a === '127.0.0.1' || a === '::1') return true;
  const b = new net.BlockList();
  for (const x of list) { const [addr, bits] = x.trim().split('/'); const fam = net.isIPv6(addr) ? 'ipv6' : 'ipv4'; if (net.isIP(addr)) { if (bits) b.addSubnet(addr, Number(bits), fam); else b.addAddress(addr, fam); } }
  return b.check(a, net.isIPv6(a) ? 'ipv6' : 'ipv4');
}
export function checkIpList(list: string[], mine: string): void {
  for (const x of list) { const [a, bits, more] = x.split('/'); const max = net.isIPv6(a) ? 128 : 32; if (!net.isIP(a) || more !== undefined || (bits !== undefined && !(/^\d+$/.test(bits) && Number(bits) <= max))) throw bad(`“${x}” is not an IP address or range`); }
  if (list.length && !ipAllowed(mine, list)) throw bad(`Your own address (${mine}) is not in the list. Saving this would lock you out.`);
}
/** A page on another website must never be able to act as the signed-in person. */
export function sameOrigin(req: FastifyRequest): boolean {
  const o = req.headers.origin;
  if (!o) return true;
  let host: string;
  try { host = new URL(o).host; } catch { return false; }
  if (host === req.host) return true;
  try { return !!org().baseUrl && host === new URL(baseUrl()).host; } catch { return false; }
}
/** First-run setup is only open to pages that were really opened on this server (stops DNS-rebinding tricks). */
export function trustedHost(req: FastifyRequest): boolean {
  const h = req.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return config.trustProxy || net.isIP(h) > 0 || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || !h.includes('.');
}

/* ---------- sessions ---------- */

export function startSession(req: FastifyRequest, reply: FastifyReply, userId: number): void {
  const sid = token(32), at = now(), hours = security().sessionHours;
  db.insert('sessions', { id: sha256(sid), user_id: userId, created_at: at, seen_at: at, expires_at: new Date(Date.now() + hours * 36e5).toISOString(), ip: req.ip, ua: String(req.headers['user-agent'] ?? '').slice(0, 300) });
  db.run('UPDATE users SET failed = 0, locked_until = NULL, last_login_at = ? WHERE id = ?', [at, userId]);
  (reply as any).setCookie(COOKIE, sid, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: hours * 3600 });
}
export function endSessions(userId: number, exceptSid?: string): void { db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, exceptSid ?? '']); }

/** Attach the person (or API key) behind a request, if any. Never throws: routes decide what they require. */
export function identify(req: any): void {
  req.ctx = undefined;
  const at = now();
  const auth = req.headers.authorization;
  if (auth?.startsWith('Bearer hc_')) {
    const k = db.get('SELECT * FROM api_keys WHERE hash = ? AND (expires_at IS NULL OR expires_at > ?)', [sha256(auth.slice(7)), at]);
    if (k && usersById().get(k.user_id)?.active) {
      req.ctx = ctxFor(k.user_id, { ip: req.ip, source: 'api', readonly: !!k.readonly });
      req.keyId = k.id;
      if (!k.used_at || k.used_at < new Date(Date.now() - 6e4).toISOString()) db.run('UPDATE api_keys SET used_at = ? WHERE id = ?', [at, k.id]);
    }
    return;
  }
  const c = req.cookies?.[COOKIE];
  if (!c) return;
  const sid = sha256(c);
  const s = db.get('SELECT * FROM sessions WHERE id = ? AND expires_at > ?', [sid, at]);
  if (!s || !usersById().get(s.user_id)?.active) return;
  const idle = security().idleMinutes;
  if (idle && Date.parse(s.seen_at) < Date.now() - idle * 6e4) { db.run('DELETE FROM sessions WHERE id = ?', [sid]); return; }
  // The browser polls in the background; only real use keeps an idle session alive.
  if (!req.headers['x-background'] && Date.parse(s.seen_at) < Date.now() - 6e4) db.run('UPDATE sessions SET seen_at = ? WHERE id = ?', [at, sid]);
  req.ctx = ctxFor(s.user_id, { ip: req.ip, source: req.headers['x-form'] ? 'ui-form' : 'ui' });
  req.sid = sid;
}

/** Guard for everything under /api. Routes marked `config.public` skip the sign-in requirement. */
export function guard(app: FastifyInstance): void {
  app.addHook('onRequest', async (req: any) => {
    const open = req.routeOptions.config?.public;
    if (!['GET', 'HEAD'].includes(req.method) && !req.keyId && (!sameOrigin(req) || !req.headers['x-crm'])) throw forbidden('This request did not come from the CRM');
    if (open) return;
    if (!installed()) throw new AppError(401, 'Finish setting up first');
    if (!req.ctx) throw new AppError(401, 'Please sign in');
    if (!ipAllowed(req.ip)) throw forbidden('Your network is not allowed to use this CRM');
    if (limited(`api:${req.ctx.user.id}`, 3000, 60)) throw new AppError(429, 'Too many requests. Wait a minute and try again.');
    if (req.ctx.readonly && !['GET', 'HEAD'].includes(req.method) && !req.routeOptions.config?.reads) throw forbidden('This API key can only read');
    if (!req.keyId && !req.routeOptions.config?.early) {
      const u = db.get('SELECT must_change, totp_enabled FROM users WHERE id = ?', [req.ctx.user.id])!;
      if (u.must_change) throw new AppError(403, 'Choose a new password first', undefined, { step: 'password' });
      if (security().require2fa && !u.totp_enabled) throw new AppError(403, 'Turn on two-step sign-in first', undefined, { step: '2fa' });
    }
  });
}

/* ---------- signing in ---------- */

export async function login(req: FastifyRequest, reply: FastifyReply, email: string, password: string, code?: string): Promise<{ ok: true } | { needCode: true }> {
  if (limited(`login:${req.ip}`, 30, 600)) throw new AppError(429, 'Too many attempts. Wait ten minutes and try again.');
  if (!ipAllowed(req.ip)) throw forbidden('Your network is not allowed to use this CRM');
  const u = db.get('SELECT * FROM users WHERE email = ? AND active = 1', [email.trim()]);
  const s = security();
  const who = { user: { id: u?.id ?? null } as any, ip: req.ip };
  const wrong = (): never => { throw new AppError(401, 'Wrong email or password'); };
  if (!u) { await burnPassword(password); audit(who, 'login.failed', { name: email.slice(0, 200) }); return wrong(); }
  if (u.locked_until && u.locked_until > now()) { await burnPassword(password); throw new AppError(429, `Too many wrong attempts. Try again in ${Math.ceil((Date.parse(u.locked_until) - Date.now()) / 6e4)} minutes, or ask an administrator.`); }
  const strike = (reason: string) => {
    db.run('UPDATE users SET failed = failed + 1 WHERE id = ?', [u.id]);
    if (u.failed + 1 >= s.maxFailed) { db.run('UPDATE users SET failed = 0, locked_until = ? WHERE id = ?', [new Date(Date.now() + s.lockMinutes * 6e4).toISOString(), u.id]); audit(who, 'login.locked', { name: u.name }); }
    audit(who, 'login.failed', { name: u.name, details: { reason } });
  };
  if (!(await verifyPassword(password, u.password_hash))) { strike('password'); return wrong(); }
  if (u.totp_enabled) {
    if (!code) return { needCode: true };
    if (!useCode(u, code)) { strike('code'); throw new AppError(401, 'That code is not right. Codes change every 30 seconds.', { code: 'Not right' }); }
  }
  startSession(req, reply, u.id);
  audit(who, 'login', { name: u.name });
  return { ok: true };
}
/** Accept an authenticator code (once) or a recovery code (once). */
export function useCode(u: any, code: string): boolean {
  const c = code.replace(/[\s-]/g, '');
  if (/^\d{6}$/.test(c)) { const step = verifyTotp(decrypt(u.totp_secret), c, u.totp_last); if (step) db.run('UPDATE users SET totp_last = ? WHERE id = ?', [step, u.id]); return !!step; }
  const codes: string[] = JSON.parse(u.recovery || '[]'), h = sha256(c.toLowerCase());
  if (!codes.includes(h)) return false;
  db.run('UPDATE users SET recovery = ? WHERE id = ?', [JSON.stringify(codes.filter((x) => x !== h)), u.id]);
  return true;
}
export async function setPassword(userId: number, pw: string, mustChange = false): Promise<void> {
  db.run('UPDATE users SET password_hash = ?, must_change = ?, failed = 0, locked_until = NULL WHERE id = ?', [await hashPassword(pw), mustChange, userId]);
}
export async function confirmPassword(ctx: Ctx, pw: unknown): Promise<void> {
  if (limited(`confirm:${ctx.user.id}`, 10, 900)) throw new AppError(429, 'Too many attempts. Try again later.');
  const u = db.get('SELECT password_hash FROM users WHERE id = ?', [ctx.user.id])!;
  if (typeof pw !== 'string' || !(await verifyPassword(pw.slice(0, 200), u.password_hash))) throw bad('Your current password is not right', { password: 'Not right' });
}

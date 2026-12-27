/** Microsoft 365 and Outlook.com mailboxes. Microsoft takes no passwords there any more: people sign in at Microsoft, and the CRM keeps a renewable token. */
import crypto from 'node:crypto';
import { config } from '../config.ts';
import { notify } from '../core/notify.ts';
import { getSecret } from '../core/settings.ts';
import { db, json, now } from '../db/index.ts';
import { bad } from '../core/errors.ts';
import { decrypt, encrypt, token } from '../security/crypto.ts';
import { request } from '../security/net.ts';

export interface MicrosoftApp { clientId: string; secret: string; tenant: string }
interface Tokens { refresh: string; access: string; at: number; until: number }
export interface Draft { id?: number; name: string; email: string; shared: boolean; inbound: string; send: boolean; receive: boolean }

const SCOPE = 'https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send offline_access';
const AGAIN = 'Microsoft asks you to sign in again. Open Settings → Email accounts.';
export const microsoftReady = () => !!getSecret<MicrosoftApp>('microsoft');
const endpoint = (a: MicrosoftApp, what: string) => `${config.microsoft.login}/${encodeURIComponent(a.tenant || 'common')}/oauth2/v2.0/${what}`;
/** EAUTH: trying again later does not help, a person has to act. */
const refused = (message: string) => Object.assign(new Error(message), { code: 'EAUTH', microsoft: true });

async function ask(body: Record<string, string>): Promise<Tokens> {
  const a = getSecret<MicrosoftApp>('microsoft');
  if (!a) throw refused('The Microsoft connection was removed. An administrator can add it in Settings → Connections.');
  const r = await request(endpoint(a, 'token'), { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: String(new URLSearchParams({ client_id: a.clientId, client_secret: a.secret, scope: SCOPE, ...body })) });
  const t = json<any>(r.body, {}), at = Date.now();
  if (r.status === 200 && t.access_token) return { access: t.access_token, refresh: t.refresh_token || body.refresh_token || '', at, until: at + (Number(t.expires_in) || 3600) * 1000 };
  if (t.error === 'invalid_client' || t.error === 'unauthorized_client') throw refused('Microsoft does not accept the client ID or secret. The secret may have expired. An administrator can enter a new one in Settings → Connections.');
  if (r.status >= 400 && r.status < 500 && r.status !== 429 && t.error) throw refused(body.refresh_token ? AGAIN : `Microsoft said: ${String(t.error_description || t.error).split(/\r?\n/)[0].slice(0, 300)}`);
  throw new Error('Microsoft could not be reached. The CRM tries again by itself.');
}

/* ---------- signing in ---------- */
const waiting = new Map<string, { userId: number; verifier: string; redirect: string; draft: Draft; until: number }>();
export function startSignIn(userId: number, origin: string, draft: Draft): string {
  const a = getSecret<MicrosoftApp>('microsoft');
  if (!a) throw bad('An administrator first sets up Microsoft in Settings → Connections');
  if (!/^https:\/\//.test(origin) && !/^http:\/\/localhost(:\d+)?$/.test(origin)) throw bad('Microsoft only allows this from an https address, or from http://localhost on the computer the CRM runs on. Open the CRM there and try again.');
  for (const [k, w] of waiting) if (w.until < Date.now() || waiting.size > 500) waiting.delete(k);
  const state = token(24), verifier = token(48), redirect = `${origin}/oauth/microsoft`;
  waiting.set(state, { userId, verifier, redirect, draft, until: Date.now() + 15 * 60_000 });
  // A shared mailbox has no sign-in of its own: people pick their own account, so no name is suggested then.
  return `${endpoint(a, 'authorize')}?${new URLSearchParams({ client_id: a.clientId, response_type: 'code', response_mode: 'query', redirect_uri: redirect, scope: SCOPE, state, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account', ...(draft.shared ? {} : { login_hint: draft.email }) })}`;
}
export async function finishSignIn(userId: number, state: string, code: string): Promise<{ draft: Draft; tokens: Tokens }> {
  const w = waiting.get(state);
  if (!w || w.userId !== userId || w.until < Date.now()) throw bad('This sign-in is no longer valid. Please start again.');
  waiting.delete(state);
  let tokens: Tokens;
  try { tokens = await ask({ grant_type: 'authorization_code', code, redirect_uri: w.redirect, code_verifier: w.verifier }); } catch (e) { throw bad((e as Error).message); }
  if (!tokens.refresh) throw bad('Microsoft did not give lasting access. Please start again.');
  return { draft: w.draft, tokens };
}

/* ---------- using the token ---------- */
export const seal = (t: Tokens) => encrypt(JSON.stringify(t));
const read = (id: number) => json<Tokens | null>(decrypt(db.value<string>('SELECT oauth FROM email_accounts WHERE id = ?', [id])), null);
const running = new Map<number, Promise<string>>();
/** A token that works now. It lasts about an hour, and is renewed here when it is about to end. */
export async function accessToken(id: number): Promise<string> {
  const t = read(id);
  if (!t) throw refused(AGAIN);
  if (t.until > Date.now() + 120_000) return t.access;
  let p = running.get(id);
  if (!p) { p = renew(id, t).finally(() => running.delete(id)); running.set(id, p); }
  return p;
}
async function renew(id: number, t: Tokens): Promise<string> {
  try {
    const n = await ask({ grant_type: 'refresh_token', refresh_token: t.refresh });
    db.run('UPDATE email_accounts SET oauth = ? WHERE id = ?', [seal(n), id]);
    return n.access;
  } catch (e: any) {
    const a = db.get('SELECT user_id, email, last_error FROM email_accounts WHERE id = ?', [id]);
    if (e.microsoft && a && a.last_error !== e.message) { db.run('UPDATE email_accounts SET last_error = ?, last_sync_at = ? WHERE id = ?', [e.message, now(), id]); notify([a.user_id], 'data', `${a.email} is no longer connected`, { body: e.message }); }
    throw e;
  }
}
/** The mail server refused a token that should still work (for example after a password change). True when a new one is worth trying. */
export function dropToken(id: number): boolean {
  const t = read(id);
  if (!t || Date.now() - t.at < 120_000) return false;
  db.run('UPDATE email_accounts SET oauth = ? WHERE id = ?', [seal({ ...t, until: 0 }), id]);
  return true;
}
export const servers = (d: { name: string; email: string; send: boolean; receive: boolean }) => {
  const [sh, sp] = config.microsoft.smtp, [ih, ip] = config.microsoft.imap;
  return {
    smtp: d.send ? { host: sh, port: sp, secure: sp === 465, user: d.email, pass: '', fromName: d.name, fromEmail: d.email, perMinute: 30 } : null, // Microsoft allows 30 a minute
    imap: d.receive ? { host: ih, port: ip, secure: ip === 993, user: d.email, pass: '' } : null,
  };
};

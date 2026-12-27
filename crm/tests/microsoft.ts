/** Stand-ins for Microsoft's sign-in, sending and receiving servers. They check every value the way Microsoft documents it. */
import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { SMTPServer } from 'smtp-server';
import './helper.ts';
const { config } = await import('../server/config.ts');

export const CLIENT = '1a2b3c4d-1111-2222-3333-444455556666', SECRET = 'Zx8Q~the-secret-value';

/* Microsoft's token server */
const codes = new Map<string, { challenge: string; redirect: string }>();
export const good = new Set<string>(), asked: string[] = [];
/** Turn these to see how the CRM copes. */
export const state = { revoked: false, down: false, smtpOff: false };
let refresh = 'refresh-1', n = 1;
const login = http.createServer((q, r) => {
  let body = ''; q.on('data', (d) => (body += d)); q.on('end', () => {
    const b = new URLSearchParams(body), say = (s: number, o: any) => { r.writeHead(s, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    asked.push(b.get('grant_type')!);
    if (state.down) return say(503, {});
    if (q.url !== '/contoso.example/oauth2/v2.0/token') return say(400, { error: 'invalid_request', error_description: 'wrong address' });
    if (b.get('client_id') !== CLIENT || b.get('client_secret') !== SECRET) return say(401, { error: 'invalid_client', error_description: 'AADSTS7000215: Invalid client secret' });
    if (b.get('grant_type') === 'authorization_code') {
      const c = codes.get(b.get('code')!);
      if (!c || c.redirect !== b.get('redirect_uri') || c.challenge !== crypto.createHash('sha256').update(b.get('code_verifier') ?? '').digest('base64url')) return say(400, { error: 'invalid_grant', error_description: 'AADSTS70008: The code has expired.\r\nTrace ID: 1' });
      codes.delete(b.get('code')!);
    } else if (state.revoked || b.get('refresh_token') !== refresh) return say(400, { error: 'invalid_grant', error_description: 'AADSTS50173: revoked' });
    refresh = `refresh-${++n}`; const access = `access-${n}`; good.add(access);
    say(200, { access_token: access, refresh_token: refresh, expires_in: 3599, token_type: 'Bearer' });
  });
});
/* Its mail servers take a token and nothing else */
export const box: { raw: string; user: string }[] = [];
const smtp = new SMTPServer({ disabledCommands: ['STARTTLS'], allowInsecureAuth: true, authMethods: ['XOAUTH2'], onAuth: (x, _s, cb) => (state.smtpOff ? cb(Object.assign(new Error('5.7.139 Authentication unsuccessful, SmtpClientAuthentication is disabled for the Tenant.'), { responseCode: 535 })) : good.has(x.accessToken ?? '') ? cb(null, { user: x.username }) : cb(new Error('5.7.3 Authentication unsuccessful'))), onData: (s, _x, cb) => { let raw = ''; s.on('data', (d) => (raw += d)); s.on('end', () => { box.push({ raw, user: String(_x.user) }); cb(); }); } });
export const inbox: string[] = [], loggedIn: string[] = [];
const imap = net.createServer((c) => {
  let buf = ''; c.on('error', () => {}); c.write('* OK [CAPABILITY IMAP4rev1 SASL-IR AUTH=XOAUTH2] ready\r\n');
  const line = (l: string) => {
    const m = /^(\S+) (UID )?(\w+) ?(.*)$/i.exec(l); if (!m) return;
    const [, tag, , cmd, rest] = m, ok = () => c.write(`${tag} OK done\r\n`);
    switch (cmd.toUpperCase()) {
      case 'CAPABILITY': c.write('* CAPABILITY IMAP4rev1 SASL-IR AUTH=XOAUTH2\r\n'); return ok();
      case 'LOGIN': return c.write(`${tag} NO LOGIN failed.\r\n`);
      case 'AUTHENTICATE': { const x = /^user=(.*)\x01auth=Bearer (.*)\x01\x01$/.exec(Buffer.from(rest.split(' ')[1] ?? '', 'base64').toString()); if (x && good.has(x[2])) { loggedIn.push(x[1]); return ok(); } return c.write(`${tag} NO AUTHENTICATE failed.\r\n`); }
      case 'LIST': case 'LSUB': if (/INBOX|\*|%/.test(rest)) c.write('* LIST (\\HasNoChildren) "/" "INBOX"\r\n'); return ok();
      case 'SELECT': case 'EXAMINE': c.write(`* ${inbox.length} EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Seen)\r\n* OK [UIDVALIDITY 7] x\r\n* OK [UIDNEXT ${inbox.length + 1}] x\r\n`); return ok();
      case 'SEARCH': c.write(`* SEARCH ${inbox.map((_, i) => i + 1).join(' ')}\r\n`); return ok();
      case 'FETCH': { const k = Number(rest.split(' ')[0]), b = inbox[k - 1]; if (b) c.write(`* ${k} FETCH (UID ${k} BODY[]${/<0/.test(rest) ? '<0>' : ''} {${Buffer.byteLength(b)}}\r\n${b})\r\n`); return ok(); }
      case 'LOGOUT': c.write('* BYE\r\n'); ok(); return c.end();
      default: return ok();
    }
  };
  c.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); line(l); } });
});
const listen = (s: any) => new Promise<number>((r) => s.listen(0, '127.0.0.1', () => r((s.server ?? s).address().port)));
/** What the person does at Microsoft: agree, and get sent back with a code. */
export const approve = (url: string) => { const q = new URL(url).searchParams, code = crypto.randomUUID(); codes.set(code, { challenge: q.get('code_challenge')!, redirect: q.get('redirect_uri')! }); return { state: q.get('state')!, code }; };
config.microsoft.login = `http://127.0.0.1:${await listen(login)}`; config.microsoft.smtp = ['127.0.0.1', await listen(smtp)]; config.microsoft.imap = ['127.0.0.1', await listen(imap)];
export const loginUrl = config.microsoft.login;
export const close = async () => { login.close(); imap.close(); await new Promise<void>((r) => smtp.close(() => r())); };
for (const s of [login, imap, (smtp as any).server]) s.unref();

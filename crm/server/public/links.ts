/** Addresses found in emails and calendars: tracking, unsubscribe, calendar feed, company logo, inbound texts. */
import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.ts';
import { readFile, getFile, INLINE } from '../core/files.ts';
import { baseUrl, org } from '../core/settings.ts';
import { icsFeed } from '../features/calendar.ts';
import { inboundSms } from '../features/integrations.ts';
import { clickSig, unsubToken } from '../mail/send.ts';
import { signal, unsubscribe } from '../mail/track.ts';
import { safeEqual } from '../security/crypto.ts';
import { limited } from '../security/limits.ts';
import { h, message, page } from './page.ts';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const byToken = (t: string) => db.get("SELECT * FROM emails WHERE token = ? AND direction = 'out'", [t]);
/** Mail scanners fetch links before the reader does; ignore opens within seconds of sending. */
const early = (e: any) => Date.now() - Date.parse(e.at) < 4000;

export default async function links(app: FastifyInstance): Promise<void> {
  app.get('/t/o/:file', async (req: any, reply) => {
    const e = byToken(String(req.params.file).replace(/\.gif$/, ''));
    if (e && e.opens < 500 && !early(e) && !req.ctx) signal(e, 'open');
    return reply.type('image/gif').header('cache-control', 'no-store, private').send(GIF);
  });
  app.get('/t/c/:token', async (req: any, reply) => {
    const url = String(req.query.u ?? '');
    // Signed, so this address can never be used to send people somewhere we did not link to.
    if (!/^https?:\/\//i.test(url) || !safeEqual(String(req.query.s ?? ''), clickSig(req.params.token, url))) return message(req, reply, 'Link not valid', 'This link is broken or has been changed.', { status: 404 });
    const e = byToken(req.params.token);
    if (e && e.clicks < 500 && !req.ctx) signal(e, 'click', url.slice(0, 1000));
    return reply.redirect(url, 302);
  });
  const emailOf = (tok: string): string | null => { const [a] = String(tok).split('.'); const email = Buffer.from(a, 'base64url').toString('utf8'); return email.includes('@') && safeEqual(unsubToken(email), String(tok)) ? email : null; };
  app.get('/u/:token', async (req: any, reply) => {
    const email = emailOf(req.params.token);
    if (!email) return message(req, reply, 'Link not valid', 'This unsubscribe link is broken. Reply to the email instead and we will remove you.', { status: 404 });
    if (db.get('SELECT 1 FROM unsubscribes WHERE email = ?', [email])) return message(req, reply, 'You are unsubscribed', `${email} will not receive marketing email from ${org().company}.`);
    return page(req, reply, { title: 'Unsubscribe', body: h`<form class="card" method="post"><h1>Unsubscribe?</h1><p class="mute">${email} will no longer receive marketing email from ${org().company}.</p><button>Unsubscribe</button></form>` });
  });
  app.post('/u/:token', async (req: any, reply) => {
    const email = emailOf(req.params.token);
    if (!email) return message(req, reply, 'Link not valid', 'This unsubscribe link is broken.', { status: 404 });
    unsubscribe(email, 'unsubscribe link');
    return message(req, reply, 'You are unsubscribed', `${email} will not receive marketing email from ${org().company}.`);
  });
  app.get('/ical/:file', async (req: any, reply) => {
    if (limited(`ical:${req.ip}`, 120, 60)) return reply.code(429).send('Slow down');
    const s = icsFeed(String(req.params.file).replace(/\.ics$/, ''));
    return s ? reply.type('text/calendar; charset=utf-8').header('cache-control', 'private, max-age=300').send(s) : reply.code(404).send('Not found');
  });
  app.get('/logo', async (_req, reply) => {
    const id = org().logoFileId, f = id ? getFile(id) : null, data = id ? readFile(id) : null;
    if (!f || !data || !INLINE.has(f.mime) || !f.mime.startsWith('image/')) return reply.code(404).send();
    return reply.type(f.mime).header('cache-control', 'public, max-age=300').send(data);
  });
  app.post('/hooks/twilio', async (req: any, reply) => {
    const url = `${baseUrl()}/hooks/twilio`;
    if (!inboundSms(url, String(req.headers['x-twilio-signature'] ?? ''), req.body ?? {})) return reply.code(403).send('Bad signature');
    return reply.type('text/xml').send('<Response/>');
  });
}

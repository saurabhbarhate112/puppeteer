/** The HTTP server: security headers, sign-in, API routes, public pages and the web app. */
import fs from 'node:fs';
import path from 'node:path';
import fastifyCompress from '@fastify/compress';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { config } from './config.ts';
import { AppError } from './core/errors.ts';
import { noteOrigin } from './core/settings.ts';
import { restoring } from './features/backup.ts';
import booking from './public/booking.ts';
import documents from './public/documents.ts';
import forms from './public/forms.ts';
import links from './public/links.ts';
import portal from './public/portal.ts';
import adminRoutes from './routes/admin.ts';
import automationRoutes from './routes/automation.ts';
import customizeRoutes from './routes/customize.ts';
import dataRoutes from './routes/data.ts';
import insightRoutes from './routes/insights.ts';
import mailRoutes from './routes/mail.ts';
import recordRoutes from './routes/records.ts';
import salesRoutes from './routes/sales.ts';
import sessionRoutes from './routes/session.ts';
import streamRoutes from './routes/stream.ts';
import { guard, identify, trustedHost } from './security/auth.ts';

/**
 * Inline styles are allowed because received emails are shown with their own formatting (in a sandboxed frame);
 * scripts only ever come from this server. Pages can be framed by the CRM itself for web tabs.
 */
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self'; frame-src 'self' https: http: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ trustProxy: config.trustProxy, bodyLimit: 6 * 1024 * 1024, forceCloseConnections: true, routerOptions: { ignoreTrailingSlash: true, maxParamLength: 2000 } });

  app.addHook('onSend', async (req, reply, payload) => {
    const set = (k: string, v: string) => { if (!reply.hasHeader(k)) reply.header(k, v); };
    set('content-security-policy', CSP);
    set('x-content-type-options', 'nosniff');
    set('referrer-policy', 'same-origin');
    set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    set('cross-origin-opener-policy', 'same-origin');
    if (req.protocol === 'https') set('strict-transport-security', 'max-age=31536000');
    if (req.url.startsWith('/api/')) set('cache-control', 'no-store');
    // Files travel as they are: a .gz file sent as “compressed content” would be unpacked by the browser on the way.
    if (reply.hasHeader('content-disposition')) req.headers['x-no-compression'] = '1';
    return payload;
  });
  app.addHook('onRequest', async (req) => {
    if (restoring) throw new AppError(503, 'The CRM is restoring a backup. Try again in a minute.');
    if (trustedHost(req)) noteOrigin(`${req.protocol}://${req.host}`);
  });
  await app.register(fastifyCookie);
  app.addHook('onRequest', async (req) => { identify(req); });
  await app.register(fastifyCompress, { threshold: 1024, encodings: ['gzip', 'deflate'] });
  await app.register(fastifyMultipart, { limits: { fileSize: config.maxUpload, files: 20, fields: 200, fieldSize: 1024 * 1024 } });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 1024 * 1024 }, (_req, body, done) => {
    const out: Record<string, string | string[]> = Object.create(null);
    for (const [k, v] of new URLSearchParams(body as string)) out[k] = k in out ? ([] as string[]).concat(out[k], v) : v;
    done(null, out);
  });

  app.setErrorHandler((e: any, req, reply) => {
    if (e instanceof AppError) return reply.code(e.status).send({ error: e.message, fields: e.fields, data: e.data });
    const status = e.statusCode >= 400 && e.statusCode < 500 ? e.statusCode : 500;
    if (status === 500) console.error(`[error] ${req.method} ${req.url.split('?')[0]}`, e);
    const known: Record<number, string> = { 413: 'That is too large', 415: 'That kind of request is not supported', 500: 'Something went wrong on the server. It has been written to the log.' };
    return reply.code(status).send({ error: e.code === 'FST_REQ_FILE_TOO_LARGE' ? `Files can be up to ${Math.round(config.maxUpload / 1048576)} MB` : known[status] ?? 'The request could not be read' });
  });

  await app.register(async (api) => {
    guard(api);
    for (const r of [sessionRoutes, recordRoutes, mailRoutes, salesRoutes, insightRoutes, automationRoutes, customizeRoutes, adminRoutes, dataRoutes, streamRoutes]) await api.register(r);
    api.setNotFoundHandler(() => { throw new AppError(404, 'There is nothing at this address'); });
  }, { prefix: '/api' });
  for (const r of [forms, booking, documents, portal, links]) await app.register(r);

  /* The web app. Built files carry a hash in their name, so browsers can keep them for good. */
  const root = path.resolve(import.meta.dirname, import.meta.url.endsWith('.ts') ? '../dist/web' : '../web');
  const index = path.join(root, 'index.html');
  if (fs.existsSync(index)) {
    await app.register(fastifyStatic, {
      root, index: false, wildcard: false, preCompressed: true, cacheControl: false,
      setHeaders: (res, file) => { res.header('cache-control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'); },
    });
  }
  app.setNotFoundHandler((req, reply) => {
    if (!['GET', 'HEAD'].includes(req.method) || /^\/(api|assets)\//.test(req.url) || /\.\w{2,5}(\?|$)/.test(req.url)) return reply.code(404).send({ error: 'There is nothing at this address' });
    if (!fs.existsSync(index)) return reply.code(503).type('text/plain').send('The web app has not been built yet. Run: npm run build');
    return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(fs.readFileSync(index));
  });
  return app;
}

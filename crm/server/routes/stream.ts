/** Live updates: one Server-Sent Events connection per open tab. */
import type { FastifyInstance } from 'fastify';
import { bus, type BusEvent } from '../core/bus.ts';
import { can } from '../core/access.ts';
import { identify } from '../security/auth.ts';

export const streams = new Set<() => void>();
export default async function stream(api: FastifyInstance): Promise<void> {
  api.get('/stream', async (req: any, reply) => {
    const uid = req.ctx.user.id;
    if ([...streams].length > 2000) return reply.code(503).send();
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no', 'x-content-type-options': 'nosniff' });
    res.write('retry: 5000\n\n');
    const send = (type: string, data: unknown) => { if (res.writableLength < 1e6) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`); };
    const on = (e: BusEvent) => {
      if (e.type === 'meta') return send('meta', {});
      if (e.type === 'record') { if (req.ctx && can(req.ctx, e.module, 'read')) send('record', { module: e.module, ids: e.ids.slice(0, 200), by: e.by }); return; }
      if (e.userId === uid) send(e.type, e.data);
    };
    bus.on('event', on);
    // The session is checked again on every beat, so signing out or being switched off ends the stream.
    const beat = setInterval(() => { req.headers['x-background'] = '1'; try { identify(req); } catch { return; } if (req.ctx?.user.id !== uid) return close(); res.write(': \n\n'); }, 25000);
    const close = () => { clearInterval(beat); bus.off('event', on); streams.delete(close); res.end(); };
    streams.add(close);
    req.raw.on('close', close);
    return reply;
  });
}

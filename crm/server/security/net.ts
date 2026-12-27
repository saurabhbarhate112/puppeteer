/** Guards for outgoing requests that use an address typed in by a user (webhooks, chat hooks, mail servers). */
import dns from 'node:dns';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { config } from '../config.ts';
import { bad } from '../core/errors.ts';

const blocked = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) blocked.addSubnet(a, p, 'ipv6');

export function isPrivate(ip: string): boolean {
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (m) ip = m[1];
  const v = net.isIP(ip);
  if (!v) return true;
  if (v === 6 && /^::ffff:/i.test(ip)) return true;
  return blocked.check(ip, v === 4 ? 'ipv4' : 'ipv6');
}

/** DNS lookup that refuses private addresses at connection time, which also defeats DNS rebinding. */
function guardedLookup(host: string, opts: any, cb: any): void {
  dns.lookup(host, { ...opts, all: true }, (err, list: any) => {
    if (err) return cb(err);
    const ok = config.allowPrivateHosts ? list : list.filter((x: any) => !isPrivate(x.address));
    if (!ok.length) return cb(new Error('Address points to a private network. Set CRM_ALLOW_PRIVATE_HOSTS=1 to allow it.'));
    if (opts.all) cb(null, ok); else cb(null, ok[0].address, ok[0].family);
  });
}

export function checkUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw bad('Enter a full web address starting with https://'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw bad('Only http and https addresses are allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!config.allowPrivateHosts && ((net.isIP(host) && isPrivate(host)) || /^localhost$|\.localhost$|\.internal$|\.local$/i.test(host))) throw bad('That address is on a private network. Set CRM_ALLOW_PRIVATE_HOSTS=1 to allow it.');
  return u;
}

export interface OutResponse { status: number; body: string }
/** Minimal HTTP client: no redirects, 15 s timeout, 1 MB response cap. */
export function request(raw: string, o: { method?: string; headers?: Record<string, string>; body?: string; timeout?: number; trusted?: boolean } = {}): Promise<OutResponse> {
  const u = o.trusted ? new URL(raw) : checkUrl(raw);
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(u, { method: o.method ?? 'POST', headers: { 'user-agent': 'HearthCRM', ...(o.body ? { 'content-length': String(Buffer.byteLength(o.body)) } : {}), ...o.headers }, timeout: o.timeout ?? 15000, ...(o.trusted ? {} : { lookup: guardedLookup }) }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => { size += c.length; if (size > 1024 * 1024) req.destroy(new Error('Response too large')); else chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('The server did not respond in time')));
    req.on('error', reject);
    if (o.body) req.write(o.body);
    req.end();
  });
}

/** Mail servers typed in by ordinary users must be public; administrators may use an internal one. */
export async function checkHost(host: string): Promise<void> {
  if (config.allowPrivateHosts) return;
  let list: { address: string }[];
  try { list = await dns.promises.lookup(host, { all: true }); } catch { throw bad('That server address could not be found'); }
  if (!list.length || list.some((x) => isPrivate(x.address))) throw bad('That server is on a private network. Ask an administrator to connect it.');
}

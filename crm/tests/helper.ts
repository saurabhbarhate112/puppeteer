/** Starts a complete CRM on a free port with a throw-away data folder, and gives tests small signed-in clients. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hearth-test-'));
process.env.CRM_DATA_DIR ??= dir;
process.env.CRM_QUIET = '1';
process.env.CRM_ALLOW_PRIVATE_HOSTS ??= '1';
const DATA = process.env.CRM_DATA_DIR;

const { start, stop } = await import('../server/start.ts');
const { config } = await import('../server/config.ts');
// Imports run before this file's code, so a stray static import of server code could load the real data folder. Never test on that.
if (config.dataDir !== path.resolve(DATA!)) throw new Error('Import server code through tests/helper.ts, not directly');
export const { db } = await import('../server/db/index.ts');
export const { drainJobs } = await import('../server/automation/jobs.ts');
export const { clearLimits } = await import('../server/security/limits.ts');
export const scheduler = await import('../server/automation/scheduler.ts');
export const { decrypt, totpAt } = await import('../server/security/crypto.ts');
export const settings = await import('../server/core/settings.ts');

export const app = await start({ listen: false, scheduler: false });
await app.listen({ port: 0, host: '127.0.0.1' });
export const base = `http://127.0.0.1:${(app.server.address() as any).port}`;
export const PASSWORD = 'correct horse battery';

export class Client {
  cookie = '';
  key = '';
  headers: Record<string, string> = {};
  async raw(method: string, url: string, body?: any, headers: Record<string, string> = {}): Promise<Response> {
    const form = body instanceof FormData;
    const r = await fetch(base + url, {
      method, redirect: 'manual', body: body === undefined ? undefined : form || typeof body === 'string' ? body : JSON.stringify(body),
      headers: { ...(body !== undefined && !form && typeof body !== 'string' ? { 'content-type': 'application/json' } : {}), ...(this.key ? { authorization: `Bearer ${this.key}` } : { 'x-crm': '1' }), ...(this.cookie ? { cookie: this.cookie } : {}), ...this.headers, ...headers },
    });
    const set = r.headers.getSetCookie();
    for (const c of set) { const [kv] = c.split(';'); const [k] = kv.split('='); this.cookie = [...this.cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')), ...(kv.endsWith('=') ? [] : [kv])].join('; '); }
    return r;
  }
  async call(method: string, url: string, body?: any): Promise<any> {
    const r = await this.raw(method, '/api' + url, body);
    const t = await r.text();
    let j: any;
    try { j = t ? JSON.parse(t) : null; } catch { j = t; }
    if (r.status >= 400) throw Object.assign(new Error(`${method} ${url} → ${r.status}: ${j?.error ?? t.slice(0, 200)}`), { status: r.status, body: j });
    return j;
  }
  get = (u: string) => this.call('GET', u);
  post = (u: string, b: any = {}) => this.call('POST', u, b);
  put = (u: string, b: any = {}) => this.call('PUT', u, b);
  patch = (u: string, b: any = {}) => this.call('PATCH', u, b);
  del = (u: string) => this.call('DELETE', u);
  /** The call must be refused with this status; returns the error body. */
  async fails(status: number, method: string, url: string, body?: any): Promise<any> {
    const r = await this.raw(method, '/api' + url, body), t = await r.text();
    assert.equal(r.status, status, `${method} ${url} should give ${status}, got ${r.status}: ${t.slice(0, 300)}`);
    try { return JSON.parse(t); } catch { return t; }
  }
  /* shortcuts */
  add = async (module: string, values: any, x: any = {}): Promise<number> => (await this.post(`/records/${module}`, { values, ...x })).id;
  rec = (module: string, id: number) => this.get(`/records/${module}/${id}?plain=1`);
  edit = (module: string, id: number, values: any, x: any = {}) => this.patch(`/records/${module}/${id}`, { values, ...x });
  list = async (module: string, rules: any[] = [], x: any = {}): Promise<any[]> => (await this.post(`/records/${module}/query`, { filter: { logic: 'and', rules }, ...x })).rows;
  names = async (module: string, rules: any[] = [], x: any = {}): Promise<string[]> => (await this.list(module, rules, { sort: [{ field: 'name', dir: 'asc' }], ...x })).map((r) => r.name);
}

export async function setup(x: any = {}): Promise<Client> {
  const c = new Client();
  await c.post('/setup', { company: 'Acme Ltd', name: 'Ada Admin', email: 'ada@example.com', password: PASSWORD, currency: 'EUR', timezone: 'Europe/Berlin', ...x });
  return c;
}
/** Create a colleague and return a client signed in as them. */
export async function colleague(admin: Client, name: string, o: { profile?: string; role?: string } = {}): Promise<Client & { id: number }> {
  const roles = await admin.get('/admin/roles'), profiles = await admin.get('/admin/profiles');
  const email = `${name.toLowerCase().replace(/\W+/g, '.')}@example.com`;
  const u = await admin.post('/admin/users', { name, email, roleId: (roles.find((r: any) => r.name === o.role) ?? roles[roles.length - 1]).id, profileId: profiles.find((p: any) => p.name === (o.profile ?? 'Standard')).id });
  const c = new Client() as Client & { id: number };
  await c.post('/login', { email, password: u.password });
  await c.post('/me/password', { current: u.password, password: PASSWORD + ' 2' });
  c.id = u.id;
  return c;
}
export async function finish(): Promise<void> {
  await stop(app);
  if (DATA === dir) fs.rmSync(dir, { recursive: true, force: true });
}
export const day = (n = 0) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
export const at = (h: number) => new Date(Date.now() + h * 36e5).toISOString();
export const rule = (field: string, op: string, value?: any, value2?: any) => ({ field, op, value, value2 });
export const all = (...rules: any[]) => ({ logic: 'and', rules });
export const dataDir = DATA;

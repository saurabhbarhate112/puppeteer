/** Finds every route in the source and tries it: signed out, as an ordinary colleague, and with nonsense. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { base, clearLimits, Client, colleague, db, finish, PASSWORD, setup } from '../helper.ts';

const dir = path.resolve(import.meta.dirname, '../../server/routes');
const routes = fs.readdirSync(dir).flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/\bapi\.(get|post|put|patch|delete)(?:<[^(]*>)?\('([^']+)'/g)].map((m) => ({ file: f, method: m[1].toUpperCase(), url: m[2] })));
let a: Client, bot: Client, kim: Client & { id: number }, ids: Record<string, number> = {};
before(async () => {
  a = await setup({ sample: true }); kim = await colleague(a, 'Kim Lee');
  bot = new Client(); bot.key = (await a.post('/me/keys', { name: 'sweep', password: PASSWORD })).key; // signing out or losing a session does not stop it
  for (const m of ['leads', 'contacts', 'accounts', 'deals', 'quotes', 'invoices', 'tasks', 'products']) ids[m] = db.value(`SELECT MIN(id) FROM m_${m} WHERE deleted_at IS NULL`);
});
after(finish);
const fill = (url: string, m = 'deals', id: any = ids[m]) => url.replace(':module', m).replace(':target', 'tasks').replace(/:(\w+)/g, () => String(id));

test('there are routes to check', () => { assert.ok(routes.length > 200, String(routes.length)); });

test('signed out, every route is closed except signing in', async () => {
  const c = new Client(), open: string[] = [];
  for (const r of routes) {
    clearLimits();
    const x = await c.raw(r.method, '/api' + fill(r.url), r.method === 'GET' ? undefined : {});
    if (x.status !== 401) open.push(`${r.method} ${r.url} ${x.status}`);
    await x.arrayBuffer();
  }
  assert.deepEqual(open.map((x) => x.replace(/ \d+$/, '')).sort(), ['GET /boot', 'GET /health', 'POST /forgot', 'POST /login', 'POST /logout', 'POST /reset', 'POST /setup'].sort(), open.join('\n'));
});

test('an ordinary colleague reaches nothing under administration', async () => {
  const bad: string[] = [];
  for (const r of routes.filter((x) => /^\/(admin|setup)\b/.test(x.url) && x.url !== '/setup').flatMap((x) => (x.url === '/admin/settings/:key' ? ['org', 'security', 'backup', 'mail', 'pdf', 'portal', 'payments'].map((k) => ({ ...x, url: `/admin/settings/${k}` })) : [x]))) {
    const x = await kim.raw(r.method, '/api' + fill(r.url, 'deals', 1), r.method === 'GET' ? undefined : {}), t = await x.text();
    if (x.status !== 403) bad.push(`${r.method} ${r.url} ${x.status} ${t.slice(0, 80)}`);
  }
  assert.deepEqual(bad, []);
});

test('somebody else’s private records stay closed on every record route', async () => {
  const defaults = Object.fromEntries((await a.get('/admin/sharing')).defaults.map((d: any) => [d.module, d.sharing]));
  await a.put('/admin/sharing/defaults', Object.fromEntries(Object.keys(defaults).map((m) => [m, 'private'])));
  const secret = 'Zirkonium', email = 'zirkonium@secret.example', acc = await a.add('accounts', { name: secret }), ct = await a.add('contacts', { last_name: secret, email, account_id: acc }), own = { leads: await a.add('leads', { last_name: secret, company: secret }), contacts: ct, accounts: acc, deals: await a.add('deals', { name: secret, amount: 1, close_date: '2030-01-01', stage: 'Qualification', account_id: acc, contact_id: ct }), quotes: await a.add('quotes', { name: secret, account_id: acc }, { lineItems: [{ product_name: secret, quantity: 1, unit_price: 5, discount: 0, discount_type: 'percent', tax_rate: 0 }] }), tasks: await a.add('tasks', { name: secret }) } as Record<string, number>;
  await a.post(`/records/deals/${own.deals}/notes`, { body: secret });
  const bad: string[] = []; let tried = 0;
  for (const [m, id] of Object.entries(own)) for (const r of routes.filter((x) => /:id\b/.test(x.url) && /^\/(records|leads|contacts|sales|activities|quotes|mail|calls|portal|timeline|files)\b/.test(x.url))) {
    const bodies = r.method === 'GET' ? [undefined] : [{}, { values: { name: 'mine now', owner_id: kim.id }, body: 'x', text: 'x', confirm: 'ERASE', transition: '1', userIds: [kim.id], access: 'edit', tags: ['x'], follow: true, format: 'pdf', status: 'Sent' }];
    for (const body of bodies) { tried++; clearLimits(); const x = await kim.raw(r.method, '/api' + fill(r.url, m, id), body), t = await x.text(); if (x.status < 400 && (t.includes(secret) || r.method !== 'GET')) bad.push(`${r.method} ${r.url} ${m} ${x.status} ${t.slice(0, 100)}`); }
  }
  for (const u of ['/search?q=zirkonium', '/home', '/recents', '/feed', '/reports', ...Object.keys(own).map((m) => `/lookup/${m}?q=zirk`), ...Object.keys(own).map((m) => `/duplicates/${m}`), `/calendar?from=2026-01-01&to=2027-01-01`]) { const t = await (await kim.raw('GET', '/api' + u)).text(); if (/zirkonium/i.test(t)) bad.push(`${u} shows it`); }
  for (const m of Object.keys(own)) {
    for (const [u, b] of [[`/records/${m}/query`, {}], [`/records/${m}/query`, { q: 'zirkonium' }], [`/records/${m}/similar`, { values: { name: secret, last_name: secret, email } }], [`/export/${m}`, { format: 'csv' }], ['/reports/run', { module: m, def: { type: 'tabular', columns: ['name'] } }]] as [string, any][]) { const t = await (await kim.raw('POST', '/api' + u, b)).text(); if (t.includes(secret)) bad.push(`${u} ${m} shows it`); }
    await kim.raw('POST', `/api/records/${m}/bulk`, { action: 'delete', select: { ids: [own[m]] } });
    assert.ok(!(await a.rec(m, own[m])).deleted_at, `${m} still there`); assert.equal((await a.rec(m, own[m])).owner_id, 1);
  }
  await a.put('/admin/sharing/defaults', defaults); assert.ok(tried > 200, `only ${tried} tries`);
  assert.deepEqual(bad, []);
});

const JUNK: any[] = [undefined, [], 'text', null, { name: { $gt: '' } }, { values: [] }, { values: null, ids: 'all' }, { filter: { logic: 'or', rules: [{ field: "x'; DROP TABLE users; --", op: 'is', value: {} }] }, sort: [{ field: '1; SELECT', dir: 'x' }], page: -1, pageSize: 1e9 },
  { id: '../../etc/passwd', key: '../../secret.key', name: 'x'.repeat(20000), module: '__proto__', def: { type: 'summary', groups: [{ field: 'constructor' }] }, select: { ids: [1e308, -1, 'a'] }, items: [{}], widgets: [{}], fields: [{}], stages: [{}], steps: [null], actions: [{ type: 'nope' }] }];
test('nonsense gets a polite refusal, never a crash', { timeout: 120000 }, async () => {
  const bad: string[] = [], before = db.value<number>('SELECT COUNT(*) FROM users');
  const tries = routes.filter((r) => !['/logout', '/stream', '/setup'].includes(r.url)).flatMap((r) => (r.method === 'GET' ? [fill(r.url), fill(r.url, 'nope'), fill(r.url, 'leads', '1%20OR%201=1'), fill(r.url, 'leads', '-9007199254740993'), fill(r.url) + '?q=%22%27*(&from=x&to=y&page=-5&ids=a,b&period=%00&module=__proto__&field=x', fill(r.url, 'leads', '..%2f..%2fsecret.key')].map((u) => [r, u, undefined]) : JUNK.flatMap((j) => [[r, fill(r.url), j], [r, fill(r.url, 'leads', 99999999), j]])) as [any, string, any][]);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (;;) {
      const t = tries.shift(); if (!t) return;
      clearLimits();
      const x = await bot.raw(t[0].method, '/api' + t[1], t[2] === undefined ? undefined : JSON.stringify(t[2]), t[2] === undefined ? {} : { 'content-type': 'application/json' }), text = await x.text();
      if (x.status >= 500) bad.push(`${t[0].method} ${t[1].slice(0, 90)} ${JSON.stringify(t[2])?.slice(0, 60)} → ${x.status} ${text.slice(0, 100)}`);
      if (/SQLITE|at \w+ \(|node:internal|\.ts:\d/.test(text) && x.headers.get('content-type')?.includes('json') && x.status >= 400) bad.push(`${t[1]} shows its insides: ${text.slice(0, 120)}`);
    }
  }));
  assert.deepEqual([...new Set(bad)], []);
  assert.equal(db.value('SELECT COUNT(*) FROM users'), before);
  assert.equal(db.value('PRAGMA integrity_check'), 'ok');
  assert.equal((await fetch(base + '/')).status, 200);
});

test('nonsense on the public pages is harmless too', async () => {
  const src = path.resolve(dir, '../public'), pub = fs.readdirSync(src).flatMap((f) => [...fs.readFileSync(path.join(src, f), 'utf8').matchAll(/\bapp\.(get|post)\('([^']+)'/g)].map((m) => ({ method: m[1].toUpperCase(), url: m[2] })));
  assert.ok(pub.length > 15); const bad: string[] = [];
  for (const r of pub) for (const id of ['x', '%00', '..%2f..%2fsecret.key', 'a.b', "1'--", '0'.repeat(3000)]) for (const body of r.method === 'GET' ? [undefined] : ['', 'a=1&a=2&_t=9', JSON.stringify([])]) {
    clearLimits();
    const x = await fetch(base + r.url.replace(/:\w+/g, id).replace('*', id), { method: r.method, redirect: 'manual', body, headers: body === undefined ? {} : { 'content-type': body.startsWith('[') ? 'application/json' : 'application/x-www-form-urlencoded' } }), t = await x.text();
    if (x.status >= 500 || /SQLITE|node:internal/.test(t)) bad.push(`${r.method} ${r.url} ${id.slice(0, 20)} ${body} → ${x.status} ${t.slice(0, 80)}`);
  }
  assert.deepEqual(bad, []);
});

/** Sign-in, sessions, keys, permissions and the ways people might try to get around them. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { all, app, base, clearLimits, Client, colleague, day, db, decrypt, finish, PASSWORD, rule, setup, totpAt } from '../helper.ts';

let a: Client, sam: Client & { id: number }, kim: Client & { id: number }, boss: Client & { id: number }, viewer: Client & { id: number };
before(async () => {
  a = await setup({ privateRecords: true });
  sam = await colleague(a, 'Sam Seller'); kim = await colleague(a, 'Kim Lee');
  boss = await colleague(a, 'Bo Boss', { role: 'Manager', profile: 'Standard' });
  viewer = await colleague(a, 'Vi Viewer', { profile: 'Read only' });
});
after(finish);

test('setup runs once only', async () => { await new Client().fails(400, 'POST', '/setup', { company: 'X', name: 'X', email: 'x@example.com', password: PASSWORD, currency: 'EUR', timezone: 'UTC' }); });

test('nothing is available without signing in', async () => {
  const c = new Client();
  for (const u of ['/records/leads/1', '/home', '/admin/users', '/files/1', '/reports', '/stream', '/openapi.json', '/admin/backups', '/search?q=a']) await c.fails(401, 'GET', u);
  await c.fails(401, 'POST', '/records/leads/query', {});
  const b = await c.get('/boot');
  assert.equal(b.user, null); assert.equal(b.modules, undefined); assert.equal(b.users, undefined);
});

test('requests from other sites are refused', async () => {
  const id = await a.add('leads', { last_name: 'Csrf' });
  for (const h of [{ 'x-crm': '' }, { origin: 'https://evil.example' }, { origin: 'null' }]) assert.equal((await a.raw('DELETE', `/api/records/leads/${id}`, undefined, h as any)).status, 403);
  const form = await fetch(`${base}/api/records/leads`, { method: 'POST', headers: { cookie: a.cookie, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' }, body: 'values[last_name]=x' });
  assert.equal(form.status, 403);
  assert.equal((await a.rec('leads', id)).name, 'Csrf');
});

test('the session cookie cannot be read by scripts and is stored hashed', async () => {
  const c = new Client(), r = await c.raw('POST', '/api/login', { email: 'ada@example.com', password: PASSWORD });
  const set = r.headers.get('set-cookie')!;
  assert.match(set, /HttpOnly/i); assert.match(set, /SameSite=Lax/i);
  const v = /hearth=([^;]+)/.exec(set)![1];
  assert.equal(db.get('SELECT 1 FROM sessions WHERE id = ?', [v]), undefined);
  await c.post('/logout');
  await c.fails(401, 'GET', '/home');
  c.cookie = `hearth=${v}`;
  await c.fails(401, 'GET', '/home');
});

test('wrong passwords lock the account for a while', async () => {
  const x = await colleague(a, 'Lo Locked');
  const c = new Client();
  for (let i = 0; i < 8; i++) await c.fails(401, 'POST', '/login', { email: 'lo.locked@example.com', password: 'wrong' });
  const e = await c.fails(429, 'POST', '/login', { email: 'lo.locked@example.com', password: PASSWORD + ' 2' });
  assert.match(e.error, /Try again in/);
  await a.post(`/admin/users/${x.id}/unlock`);
  await c.post('/login', { email: 'lo.locked@example.com', password: PASSWORD + ' 2' });
  await c.fails(401, 'POST', '/login', { email: 'nobody@example.com', password: 'x' });
  clearLimits();
});

test('weak passwords are refused', async () => { for (const p of ['short', 'password123', 'aaaaaaaaaaaa', 'ada']) await a.fails(400, 'POST', '/me/password', { current: PASSWORD, password: p }); });

test('new colleagues must choose their own password first', async () => {
  const roles = await a.get('/admin/roles'), profiles = await a.get('/admin/profiles');
  const u = await a.post('/admin/users', { name: 'New Person', email: 'new@example.com', roleId: roles.at(-1).id, profileId: profiles.find((p: any) => p.name === 'Standard').id });
  const c = new Client();
  await c.post('/login', { email: 'new@example.com', password: u.password });
  assert.equal((await c.fails(403, 'GET', '/home')).data.step, 'password');
  assert.equal((await c.get('/boot')).step, 'password');
  await c.post('/me/password', { current: u.password, password: 'a much better password' });
  await c.get('/home');
});

test('two-step sign-in: codes work once, recovery codes work once', async () => {
  const x = await colleague(a, 'Tia Twostep'), pw = PASSWORD + ' 2';
  const { secret } = await x.post('/me/2fa/start');
  const step = Math.floor(Date.now() / 30000);
  await x.fails(400, 'POST', '/me/2fa/confirm', { code: '000000' });
  const { codes } = await x.post('/me/2fa/confirm', { code: totpAt(secret, step) });
  assert.equal(codes.length, 10);
  assert.notEqual(db.value('SELECT totp_secret FROM users WHERE id = ?', [x.id]), secret);
  assert.equal(decrypt(db.value('SELECT totp_secret FROM users WHERE id = ?', [x.id])), secret);
  const c = new Client();
  assert.equal((await c.post('/login', { email: 'tia.twostep@example.com', password: pw })).needCode, true);
  await c.fails(401, 'GET', '/home');
  await c.fails(401, 'POST', '/login', { email: 'tia.twostep@example.com', password: pw, code: totpAt(secret, step) });
  await c.post('/login', { email: 'tia.twostep@example.com', password: pw, code: totpAt(secret, step + 1) });
  await c.get('/home');
  const d = new Client();
  await d.post('/login', { email: 'tia.twostep@example.com', password: pw, code: codes[0] });
  await new Client().fails(401, 'POST', '/login', { email: 'tia.twostep@example.com', password: pw, code: codes[0] });
  await x.fails(400, 'POST', '/me/2fa/off', { password: 'nope' });
  await c.post('/me/2fa/off', { password: pw });
  clearLimits();
});

test('two-step sign-in can be required for everyone', async () => {
  await a.put('/admin/settings/security', { require2fa: true });
  assert.equal((await sam.fails(403, 'GET', '/home')).data.step, '2fa');
  await a.fails(403, 'GET', '/home');
  const { setSetting, security } = await import('../../server/core/settings.ts');
  setSetting('security', { ...security(), require2fa: false });
  await sam.get('/home');
});

test('sessions can be listed and ended; keys work and can be limited to reading', async () => {
  const other = new Client();
  await other.post('/login', { email: 'sam.seller@example.com', password: PASSWORD + ' 2' });
  assert.equal((await sam.get('/me/sessions')).length, 2);
  await sam.del('/me/sessions/others');
  await other.fails(401, 'GET', '/home');
  await sam.fails(400, 'POST', '/me/keys', { name: 'k', password: 'wrong' });
  const k = await sam.post('/me/keys', { name: 'Full', password: PASSWORD + ' 2' }), r = await sam.post('/me/keys', { name: 'Read', readonly: true, password: PASSWORD + ' 2' });
  const api = new Client(); api.key = k.key;
  const id = await api.add('leads', { last_name: 'Via API' });
  assert.equal((await api.rec('leads', id)).name, 'Via API');
  await api.fails(403, 'POST', '/me/keys', { name: 'more', password: PASSWORD + ' 2' });
  const ro = new Client(); ro.key = r.key;
  assert.equal((await ro.list('leads', [rule('last_name', 'is', 'Via API')])).length, 1);
  await ro.fails(403, 'POST', '/records/leads', { values: { last_name: 'No' } });
  await ro.fails(403, 'DELETE', `/records/leads/${id}`);
  await sam.del(`/me/keys/${k.id}`);
  await api.fails(401, 'GET', '/home');
  const bogus = new Client(); bogus.key = 'hc_' + 'x'.repeat(40); await bogus.fails(401, 'GET', '/home');
});

test('private records: only the owner, their manager and administrators see them', async () => {
  const id = await sam.add('deals', { name: 'Secret deal', close_date: day(9), amount: 77777 });
  assert.equal((await sam.rec('deals', id)).name, 'Secret deal');
  assert.equal((await boss.rec('deals', id)).name, 'Secret deal');
  assert.equal((await a.rec('deals', id)).name, 'Secret deal');
  // Every way in must be closed for a colleague.
  for (const [m, u, b] of [
    ['GET', `/records/deals/${id}`], ['GET', `/records/deals/${id}?plain=1`], ['PATCH', `/records/deals/${id}`, { values: { amount: 1 } }], ['GET', `/records/deals/${id}/timeline`],
    ['POST', `/records/deals/${id}/notes`, { body: 'hi' }], ['POST', `/records/deals/${id}/clone`], ['POST', `/records/deals/${id}/follow`, {}], ['PUT', `/records/deals/${id}/members`, [{ user_id: kim.id, access: 'edit' }]],
    ['POST', `/records/deals/${id}/transition`, { transition: 'x' }], ['PUT', `/records/deals/${id}/roles`, []], ['POST', `/deals/${id}/quote`], ['GET', `/records/deals/${id}/related/quotes/deal_id`], ['POST', '/assistant/summary', { module: 'deals', id }],
    ['GET', `/records/deals/${id}/consents`], ['GET', `/records/deals/${id}/products`], ['POST', `/records/deals/${id}/message`, { body: 'x' }],
  ] as [string, string, any?][]) { const r = await kim.raw(m, '/api' + u, b); assert.ok([400, 403, 404].includes(r.status), `${m} ${u} → ${r.status}`); assert.doesNotMatch(await r.text(), /Secret|77777/); }
  await kim.fails(403, 'DELETE', `/records/deals/${id}`);
  assert.equal((await kim.list('deals', [rule('name', 'is', 'Secret deal')])).length, 0);
  assert.equal((await kim.post('/records/deals/count', {})).count, 0);
  assert.equal((await kim.post('/records/deals/totals', { columns: ['amount'] })).sums.amount, 0);
  assert.equal((await kim.post('/records/deals/query', { ids: [id] })).rows.length, 0);
  assert.equal((await kim.get('/search?q=Secret')).groups.length, 0);
  assert.equal((await kim.get('/lookup/deals?q=Secret')).length, 0);
  assert.equal((await kim.post('/records/deals/bulk', { action: 'update', select: { ids: [id] }, values: { amount: 1 } })).done, 0);
  const rep = await kim.post('/reports/run', { module: 'deals', def: { type: 'summary', groups: [{ field: 'stage' }], metrics: [{ fn: 'sum', field: 'amount' }] } });
  assert.equal(rep.totals[0] ?? 0, 0);
  const csv = await (await kim.raw('POST', '/api/export/deals', { format: 'csv' })).text();
  assert.doesNotMatch(csv, /Secret/);
  const f = await kim.get('/forecast'); assert.doesNotMatch(JSON.stringify(f), /77777/);
  assert.doesNotMatch(JSON.stringify(await kim.get('/feed')), /Secret/);
  // Guessing values through a filter on a linked record must not work either.
  const con = await kim.add('quotes', { name: 'Probe' });
  await kim.fails(400, 'PATCH', `/records/quotes/${con}`, { values: { deal_id: id } });
  assert.equal((await a.rec('deals', id)).amount, 77777);
});

test('sharing one record, sharing rules and groups open access again', async () => {
  const id = await sam.add('accounts', { name: 'Shared Co', industry: 'Energy' });
  await kim.fails(404, 'GET', `/records/accounts/${id}`);
  await sam.put(`/records/accounts/${id}/members`, [{ user_id: kim.id, access: 'read' }]);
  assert.equal((await kim.rec('accounts', id)).name, 'Shared Co');
  await kim.fails(403, 'PATCH', `/records/accounts/${id}`, { values: { phone: '1' } });
  await sam.put(`/records/accounts/${id}/members`, [{ user_id: kim.id, access: 'edit' }]);
  await kim.edit('accounts', id, { phone: '12345' });
  await sam.put(`/records/accounts/${id}/members`, []);
  await kim.fails(404, 'GET', `/records/accounts/${id}`);
  const g = await a.post('/admin/groups', { name: 'Energy team', members: [{ type: 'user', id: kim.id }] });
  const s = await a.post('/admin/sharing/rules', { module: 'accounts', name: 'Energy', cond: all(rule('industry', 'any', ['Energy'])), to: [{ type: 'group', id: g.id }], access: 'read' });
  assert.equal((await kim.list('accounts')).length, 1);
  await kim.fails(403, 'PATCH', `/records/accounts/${id}`, { values: { phone: '1' } });
  await a.put(`/admin/sharing/rules/${s.id}`, { module: 'accounts', name: 'Sam to Kim', from: [{ type: 'user', id: sam.id }], to: [{ type: 'user', id: kim.id }], access: 'edit' });
  await kim.edit('accounts', id, { phone: '77777' });
  await a.del(`/admin/sharing/rules/${s.id}`);
  assert.equal((await kim.list('accounts')).length, 0);
});

test('territories give their members access', async () => {
  const id = await sam.add('accounts', { name: 'Paris Co', billing_city: 'Paris' });
  await a.post('/admin/territories', { name: 'Paris', members: [kim.id], rules: { accounts: all(rule('billing_city', 'is', 'Paris')) } });
  assert.ok((await a.post('/admin/territories/apply')).changed >= 1);
  assert.equal((await kim.rec('accounts', id)).name, 'Paris Co');
  await sam.edit('accounts', id, { billing_city: 'Lyon' });
  await kim.fails(404, 'GET', `/records/accounts/${id}`);
});

test('read-only people cannot change anything', async () => {
  await viewer.fails(403, 'POST', '/records/leads', { values: { last_name: 'x' } });
  await viewer.fails(403, 'POST', '/records/leads/bulk', { action: 'delete', select: { ids: [1000] } });
  await viewer.fails(403, 'POST', '/import/leads/upload', new FormData());
  await viewer.fails(403, 'POST', '/export/leads', {});
});

test('fields can be hidden or locked per profile, everywhere', async () => {
  const p = (await a.get('/admin/profiles')).find((x: any) => x.name === 'Standard');
  await a.put(`/admin/profiles/${p.id}`, { name: p.name, description: p.description, perms: { ...p.perms, fields: { 'accounts.annual_revenue': 'hidden', 'accounts.tax_id': 'readonly' } } });
  const id = await a.add('accounts', { name: 'Hidden Co', annual_revenue: 987654, tax_id: 'TX1' });
  await a.put(`/records/accounts/${id}/members`, [{ user_id: kim.id, access: 'edit' }]);
  assert.doesNotMatch(JSON.stringify(await kim.get(`/records/accounts/${id}`)), /987654|annual_revenue/);
  assert.doesNotMatch(JSON.stringify(await kim.get(`/records/accounts/${id}/timeline`)), /987654/);
  assert.ok(!(await kim.get('/boot')).modules.find((m: any) => m.key === 'accounts').fields.some((f: any) => f.key === 'annual_revenue'));
  await kim.fails(400, 'POST', '/records/accounts/query', { filter: all(rule('annual_revenue', 'gt', 1)) });
  await kim.fails(400, 'POST', '/records/accounts/query', { sort: [{ field: 'annual_revenue', dir: 'asc' }] });
  await kim.fails(400, 'POST', '/records/contacts/query', { filter: all(rule('account_id.annual_revenue', 'gt', 1)) });
  await kim.fails(400, 'POST', '/reports/run', { module: 'accounts', def: { type: 'summary', metrics: [{ fn: 'sum', field: 'annual_revenue' }] } });
  assert.doesNotMatch(await (await kim.raw('POST', '/api/export/accounts', { format: 'csv' })).text(), /987654/);
  for (const v of [{ annual_revenue: 1 }, { tax_id: 'changed' }]) await kim.raw('PATCH', `/api/records/accounts/${id}`, { values: v });
  const r = await a.rec('accounts', id);
  assert.equal(r.annual_revenue, 987654); assert.equal(r.tax_id, 'TX1');
  await a.put(`/admin/profiles/${p.id}`, { name: p.name, description: p.description, perms: p.perms });
});

test('administration is closed to everyone else', async () => {
  for (const [m, u, b] of [
    ['GET', '/admin/users'], ['POST', '/admin/users', {}], ['GET', '/admin/roles'], ['PUT', '/admin/profiles/1', {}], ['GET', '/admin/settings/org'], ['PUT', '/admin/settings/security', {}], ['GET', '/admin/integrations'], ['PUT', '/admin/integrations/ai', {}],
    ['GET', '/admin/audit'], ['GET', '/admin/audit.csv'], ['GET', '/admin/backups'], ['POST', '/admin/backups'], ['POST', '/admin/backups/x/download', { password: PASSWORD }], ['POST', '/admin/backups/x/restore', {}], ['GET', '/admin/system'], ['POST', '/setup/modules', {}], ['GET', '/setup/modules'],
    ['GET', '/automation/workflows'], ['POST', '/automation/workflows', {}], ['POST', '/mailings', {}], ['POST', '/recycle-bin/purge', { all: true }], ['GET', '/admin/webforms'], ['DELETE', '/admin/sample'], ['PUT', '/setup/pipelines/1', {}], ['PUT', '/admin/currencies/USD', { rate: 2 }],
  ] as [string, string, any?][]) await kim.fails(403, m, u, b);
});

test('partial administrators cannot give themselves more rights', async () => {
  const std = (await a.get('/admin/profiles')).find((x: any) => x.name === 'Standard');
  const p = await a.post('/admin/profiles', { name: 'Office manager', perms: { modules: std.perms.modules, fields: {}, admin: { users: true, security: true } } });
  const om = await colleague(a, 'Olga Office', { profile: 'Office manager' });
  const roles = await om.get('/admin/roles'), adminP = (await om.get('/admin/profiles')).find((x: any) => x.name === 'Administrator');
  const me = (await om.get('/admin/users')).find((u: any) => u.id === om.id);
  await om.fails(403, 'PUT', `/admin/users/${om.id}`, { name: me.name, email: me.email, roleId: roles[0].id, profileId: adminP.id });
  await om.fails(403, 'POST', '/admin/users', { name: 'Evil', email: 'evil@example.com', roleId: roles[0].id, profileId: adminP.id });
  await om.fails(403, 'POST', '/admin/users/1/reset-password');
  await om.fails(403, 'POST', '/admin/users/1/active', { active: false });
  await om.fails(403, 'PUT', `/admin/profiles/${p.id}`, { name: 'Office manager', perms: { modules: {}, admin: { users: true, security: true, setup: true } } });
  await om.post('/admin/users', { name: 'Fine', email: 'fine@example.com', roleId: roles.at(-1).id, profileId: std.id });
});

test('someone who leaves is signed out and their work moves on', async () => {
  const l = await colleague(a, 'Lea Leaver');
  const id = await l.add('leads', { last_name: 'Handover' });
  await l.add('tasks', { name: 'Open task' });
  const r = await a.post(`/admin/users/${l.id}/active`, { active: false, transferTo: sam.id });
  assert.equal(r.moved, 2);
  await l.fails(401, 'GET', '/home');
  assert.equal((await sam.rec('leads', id)).owner_id, sam.id);
  await a.fails(400, 'POST', '/admin/users/1/active', { active: false });
});

test('the audit log records who did what and cannot be changed', async () => {
  const r = await a.get('/admin/audit?action=user');
  assert.ok(r.rows.some((x: any) => x.action === 'user.off'));
  assert.ok((await a.get('/admin/audit?action=login.failed')).rows.length);
  assert.throws(() => db.run('UPDATE audit_log SET name = ?', ['x']), /cannot be changed/);
  assert.match(await (await a.raw('GET', '/api/admin/audit.csv')).text(), /user\.create/);
});

test('hostile input: injection, scripts, prototype tricks, odd ids and huge bodies', async () => {
  const evil = `'); DROP TABLE m_leads; --`;
  const id = await a.add('leads', { last_name: evil, company: '<img src=x onerror=alert(1)>', description: '{{constructor}}' });
  assert.equal((await a.rec('leads', id)).last_name, evil);
  for (const f of [`name" OR 1=1 --`, 'name; DROP', '__proto__', 'constructor', 'owner_id.password_hash', 'created_by.totp_secret', 'id) UNION SELECT password_hash FROM users --']) { await a.fails(400, 'POST', '/records/leads/query', { filter: all(rule(f, 'is', 'x')) }); await a.fails(400, 'POST', '/records/leads/query', { sort: [{ field: f, dir: 'asc' }] }); assert.doesNotMatch(await (await a.raw('POST', '/api/records/leads/query', { columns: [f] })).text(), /scrypt/); }
  await a.fails(400, 'POST', '/records/leads', '{"values":{"__proto__":{"admin":true},"last_name":"P"}}');
  assert.equal(({} as any).admin, undefined);
  for (const m of ['users', '../users', 'm_leads', 'sqlite_master', '__proto__', 'constructor']) await a.fails(404, 'GET', `/records/${encodeURIComponent(m)}/1`);
  await a.edit('leads', id, { id: 1, deleted_at: 'x', created_by: 999, score: 99999, nonsense: 1 } as any).catch(() => {});
  const r = await a.rec('leads', id); assert.equal(r.id, id); assert.notEqual(r.created_by, 999); assert.notEqual(r.score, 99999);
  assert.equal((await a.raw('POST', '/api/records/leads', { values: { last_name: 'x'.repeat(7e6) } })).status, 413);
  for (const u of ['/api/files/../../secret.key', '/assets/../../../data/crm.db', '/..%2f..%2fdata%2fsecret.key', '/api/admin/backups/..%2f..%2fetc']) { const x = await a.raw('GET', u); assert.ok(x.status >= 400 || (x.headers.get('content-type') ?? '').includes('html'), u); assert.doesNotMatch(await x.text(), /SQLite format/); }
});

test('uploaded pages never run as part of the CRM', async () => {
  const id = await a.add('accounts', { name: 'Upload Co' }), fd = new FormData();
  fd.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'x.html');
  fd.append('file2', new Blob(['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'], { type: 'image/svg+xml' }), 'x.svg');
  await a.post(`/records/accounts/${id}/files`, fd);
  for (const f of (await a.get(`/records/accounts/${id}/timeline?kind=file`)).items) { const r = await a.raw('GET', `/api/files/${f.fileId}`); assert.match(r.headers.get('content-disposition')!, /^attachment/); assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.match(r.headers.get('content-security-policy')!, /default-src 'none'/); await kim.fails(404, 'GET', `/files/${f.fileId}`); }
});

test('spreadsheet formulas in exports are neutralised', async () => {
  await a.add('leads', { last_name: 'Formula', company: '=HYPERLINK("http://evil")' });
  const csv = await (await a.raw('POST', '/api/export/leads', { format: 'csv', query: { filter: all(rule('last_name', 'is', 'Formula')) } })).text();
  assert.match(csv, /'=HYPERLINK/);
});

test('every page carries protective headers', async () => {
  const r = await fetch(base + '/api/boot');
  assert.match(r.headers.get('content-security-policy')!, /script-src 'self';/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.match(r.headers.get('content-security-policy')!, /frame-ancestors 'none'/); assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('allowed networks: own address must stay in the list', async () => {
  await a.fails(400, 'PUT', '/admin/settings/security', { allowedIps: ['not an ip'] });
  await a.put('/admin/settings/security', { allowedIps: ['10.0.0.0/8'] });
  const r = await app.inject({ url: '/api/home', headers: { cookie: a.cookie }, remoteAddress: '203.0.113.5' });
  assert.equal(r.statusCode, 403);
  await a.put('/admin/settings/security', { allowedIps: [] });
});

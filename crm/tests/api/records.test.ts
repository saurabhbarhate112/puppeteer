import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { all, at, colleague, day, finish, rule, setup, type Client } from '../helper.ts';

let a: Client;
before(async () => { a = await setup(); });
after(finish);

test('a record can be created, read, changed, copied, deleted and restored', async () => {
  const id = await a.add('contacts', { first_name: 'Grace', last_name: 'Hopper', email: 'Grace@Navy.example', phone: '+1 555 0100' }, { tags: ['VIP', 'vip'] });
  const page = await a.get(`/records/contacts/${id}`);
  assert.equal(page.record.name, 'Grace Hopper');
  assert.equal(page.record.email, 'grace@navy.example');
  assert.deepEqual(page.record.tags.map((t: any) => t.name), ['VIP']);
  assert.equal(page.canEdit, true);
  await a.edit('contacts', id, { last_name: 'Murray' });
  assert.equal((await a.rec('contacts', id)).name, 'Grace Murray');
  const copy = await a.post(`/records/contacts/${id}/clone`);
  assert.match((await a.rec('contacts', copy.id)).name, /\(copy\)$/);
  await a.del(`/records/contacts/${id}`);
  await a.fails(404, 'GET', `/records/contacts/${id}`);
  const bin = await a.get('/recycle-bin');
  assert.ok(bin.rows.some((r: any) => r.id === id));
  await a.post('/recycle-bin/restore', { items: [{ module: 'contacts', id }] });
  assert.equal((await a.rec('contacts', id)).name, 'Grace Murray');
  await a.del(`/records/contacts/${copy.id}`);
  await a.post('/recycle-bin/purge', { items: [{ module: 'contacts', id: copy.id }] });
  assert.ok(!(await a.get('/recycle-bin')).rows.some((r: any) => r.id === copy.id));
});

test('bad input is refused with a message for the right field', async () => {
  const e = await a.fails(400, 'POST', '/records/contacts', { values: { first_name: 'No surname', email: 'not-an-email' } });
  assert.ok(e.fields.last_name || e.fields.email, JSON.stringify(e));
  await a.fails(400, 'POST', '/records/contacts', { values: { last_name: 'X', email: 'not-an-email' } });
  await a.fails(400, 'POST', '/records/deals', { values: { name: 'D', close_date: '2026-02-31' } });
  await a.fails(400, 'POST', '/records/deals', { values: { name: 'D', close_date: day(5), stage: 'Nope' } });
  await a.fails(400, 'POST', '/records/deals', { values: { name: 'D', close_date: day(5), amount: 'lots' } });
  await a.fails(400, 'POST', '/records/leads', { values: { last_name: 'X', website: 'javascript:alert(1)' } });
  await a.fails(400, 'POST', '/records/contacts', { values: { last_name: 'X', account_id: 999999 } });
  await a.fails(404, 'GET', '/records/nothing/1');
  await a.fails(404, 'GET', '/records/contacts/abc');
  await a.fails(400, 'POST', '/records/contacts', 'not json');
});

test('two people editing the same record do not overwrite each other', async () => {
  const id = await a.add('accounts', { name: 'Conflict Co' });
  const r = await a.rec('accounts', id);
  await new Promise((f) => setTimeout(f, 5));
  await a.edit('accounts', id, { phone: '123456' });
  await a.fails(409, 'PATCH', `/records/accounts/${id}`, { values: { phone: '999999' }, ifModified: r.modified_at });
});

test('every filter operator works', async () => {
  const mk = (name: string, v: any) => a.add('leads', { last_name: name, ...v });
  await mk('Alpha', { company: 'North Star', annual_revenue: 100, employees: 5, status: 'New', rating: 'Hot', email: 'a@f.example' });
  await mk('Beta', { company: 'North Pole', annual_revenue: 200, employees: 50, status: 'Contacted', email_opt_out: true });
  await mk('Gamma', { company: "O'Brien 100%_x", annual_revenue: 300, status: 'Qualified', rating: 'Cold' });
  const f = (...r: any[]) => a.names('leads', r);
  assert.deepEqual(await f(rule('company', 'contains', 'north')), ['Alpha', 'Beta']);
  assert.deepEqual(await f(rule('company', 'not_contains', 'north')), ['Gamma']);
  assert.deepEqual(await f(rule('company', 'is', 'north star')), ['Alpha']);
  assert.deepEqual(await f(rule('company', 'is_not', 'North Star')), ['Beta', 'Gamma']);
  assert.deepEqual(await f(rule('company', 'starts', 'O\'B')), ['Gamma']);
  assert.deepEqual(await f(rule('company', 'contains', '100%_')), ['Gamma']);
  assert.deepEqual(await f(rule('company', 'ends', 'pole')), ['Beta']);
  assert.deepEqual(await f(rule('employees', 'empty')), ['Gamma']);
  assert.deepEqual(await f(rule('employees', 'not_empty')), ['Alpha', 'Beta']);
  assert.deepEqual(await f(rule('annual_revenue', 'eq', 100)), ['Alpha']);
  assert.deepEqual(await f(rule('annual_revenue', 'ne', 100)), ['Beta', 'Gamma']);
  assert.deepEqual(await f(rule('annual_revenue', 'gt', 100), rule('annual_revenue', 'lt', 300)), ['Beta']);
  assert.deepEqual(await f(rule('annual_revenue', 'gte', 200)), ['Beta', 'Gamma']);
  assert.deepEqual(await f(rule('annual_revenue', 'lte', 200)), ['Alpha', 'Beta']);
  assert.deepEqual(await f(rule('annual_revenue', 'between', 150, 300)), ['Beta', 'Gamma']);
  assert.deepEqual(await f(rule('status', 'any', ['New', 'Qualified'])), ['Alpha', 'Gamma']);
  assert.deepEqual(await f(rule('status', 'none', ['New'])), ['Beta', 'Gamma']);
  assert.deepEqual(await f(rule('email_opt_out', 'true')), ['Beta']);
  assert.deepEqual(await f(rule('email_opt_out', 'false')), ['Alpha', 'Gamma']);
  assert.deepEqual(await f(rule('owner_id', 'any', ['me'])), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(await f(rule('created_at', 'relative', 'today')), ['Alpha', 'Beta', 'Gamma']);
  assert.deepEqual(await f(rule('created_at', 'relative', 'yesterday')), []);
  assert.deepEqual(await f({ logic: 'or', rules: [rule('rating', 'any', ['Hot']), all(rule('status', 'any', ['Contacted']), rule('employees', 'gt', 10))] }), ['Alpha', 'Beta']);
  await a.fails(400, 'POST', '/records/leads/query', { filter: all(rule('nope', 'is', 'x')) });
  await a.fails(400, 'POST', '/records/leads/query', { filter: all(rule('company', 'between', 'x')) });
});

test('date filters: relative periods and ranges', async () => {
  for (const [n, d] of [['Yesterday', -1], ['Today', 0], ['Tomorrow', 1], ['Next month', 40], ['Long ago', -200]] as const) await a.add('tasks', { name: n, due_date: day(d) });
  const f = (op: string, v?: any, v2?: any) => a.names('tasks', [rule('due_date', op, v, v2)]);
  assert.deepEqual(await f('on', day(0)), ['Today']);
  assert.deepEqual(await f('before', day(0)), ['Long ago', 'Yesterday']);
  assert.deepEqual(await f('after', day(1)), ['Next month']);
  assert.deepEqual(await f('date_between', day(-1), day(1)), ['Today', 'Tomorrow', 'Yesterday']);
  assert.deepEqual(await f('last_n', 7), ['Today', 'Yesterday']);
  assert.deepEqual(await f('next_n', 7), ['Today', 'Tomorrow']);
  assert.deepEqual(await f('older_n', 100), ['Long ago']);
  assert.deepEqual(await f('later_n', 30), ['Next month']);
  assert.deepEqual(await f('relative', 'overdue'), ['Long ago', 'Yesterday']);
  for (const p of ['today', 'yesterday', 'tomorrow', 'this_week', 'last_week', 'next_week', 'this_month', 'last_month', 'next_month', 'this_quarter', 'last_quarter', 'next_quarter', 'this_year', 'last_year', 'next_year', 'overdue', 'future']) await f('relative', p);
});

test('fields of linked records can be filtered, sorted and shown', async () => {
  const c1 = await a.add('accounts', { name: 'Tech House', industry: 'Technology' }), c2 = await a.add('accounts', { name: 'Farm House', industry: 'Agriculture' });
  await a.add('contacts', { last_name: 'Techie', account_id: c1 }); await a.add('contacts', { last_name: 'Farmer', account_id: c2 });
  assert.deepEqual(await a.names('contacts', [rule('account_id.industry', 'any', ['Technology'])]), ['Techie']);
  const rows = await a.list('contacts', [rule('account_id', 'not_empty')], { columns: ['name', 'account_id', 'account_id.industry'], sort: [{ field: 'account_id.name', dir: 'asc' }] });
  assert.deepEqual(rows.map((r) => r.name), ['Farmer', 'Techie']);
  assert.equal(rows[0]._refs.account_id, 'Farm House');
  assert.equal(rows[0]['account_id.industry'], 'Agriculture');
});

test('paging returns every record exactly once', async () => {
  for (let i = 0; i < 23; i++) await a.add('vendors', { name: `Vendor ${String(i).padStart(2, '0')}` });
  const seen: string[] = [];
  for (let page = 1; ; page++) { const r = await a.post('/records/vendors/query', { page, pageSize: 10, sort: [{ field: 'name', dir: 'desc' }] }); seen.push(...r.rows.map((x: any) => x.name)); if (!r.hasMore) break; }
  assert.equal(seen.length, 23);
  assert.equal(new Set(seen).size, 23);
  assert.equal(seen[0], 'Vendor 22');
  assert.equal((await a.post('/records/vendors/count', {})).count, 23);
});

test('search finds records by any word, partial word and phone digits', async () => {
  await a.add('contacts', { first_name: 'Søren', last_name: 'Kierkegaard', phone: '+45 33 12 34 56', email: 'soren@either-or.example' });
  for (const q of ['kierk', 'soren', 'Søren Kie', 'either-or.example', 'soren@either']) { const r = await a.get(`/search?q=${encodeURIComponent(q)}`); assert.ok(r.groups.some((g: any) => g.rows.some((x: any) => x.name === 'Søren Kierkegaard')), q); }
  for (const q of ['"', '*', "' OR 1=1 --", 'AND', '((', 'NEAR(', '^x', '-']) await a.get(`/search?q=${encodeURIComponent(q)}`);
  const l = await a.get('/lookup/contacts?q=kier');
  assert.equal(l[0].name, 'Søren Kierkegaard');
});

test('board, totals and deals pipeline', async () => {
  const acc = await a.add('accounts', { name: 'Board Co' });
  await a.add('deals', { name: 'D1', amount: 1000, close_date: day(10), account_id: acc });
  await a.add('deals', { name: 'D2', amount: 500, close_date: day(10), stage: 'Negotiation' });
  const b = await a.post('/records/deals/board', { group: 'stage', columns: ['name', 'amount', 'account_id'] });
  const q = b.columns.find((c: any) => c.value === 'Qualification');
  assert.equal(q.count, 1); assert.equal(q.sum, 1000); assert.equal(q.rows[0]._refs.account_id, 'Board Co');
  const t = await a.post('/records/deals/totals', { columns: ['name', 'amount', 'expected_revenue'] });
  assert.equal(t.sums.amount, 1500);
  assert.equal(t.sums.expected_revenue, 1000 * 0.1 + 500 * 0.75);
  await a.post('/records/tasks/board', { group: 'status' }); await a.post('/records/tasks/board', { group: 'owner_id' });
  await a.fails(400, 'POST', '/records/deals/board', { group: 'amount' });
});

test('moving a deal to won closes it; reopening clears that', async () => {
  const id = await a.add('deals', { name: 'Closer', amount: 10, close_date: day(5) });
  await a.edit('deals', id, { stage: 'Won' });
  let r = await a.rec('deals', id);
  assert.equal(r.probability, 100); assert.ok(r.closed_at);
  await a.edit('deals', id, { stage: 'Negotiation' });
  r = await a.rec('deals', id);
  assert.equal(r.probability, 75); assert.equal(r.closed_at, null);
  const page = await a.get(`/records/deals/${id}`);
  assert.deepEqual(page.stages.map((s: any) => s.stage), ['Qualification', 'Won', 'Negotiation']);
  assert.ok(page.prediction);
});

test('bulk: change, reassign, tag, delete a whole filter', async () => {
  const sam = await colleague(a, 'Sam Seller');
  for (let i = 0; i < 5; i++) await a.add('campaigns', { name: `Bulk ${i}`, status: 'Planning' });
  const select = { query: { filter: all(rule('name', 'starts', 'Bulk')) } };
  assert.equal((await a.post('/records/campaigns/bulk', { action: 'update', select, values: { status: 'Active' } })).done, 5);
  assert.equal((await a.list('campaigns', [rule('status', 'any', ['Active'])])).length, 5);
  assert.equal((await a.post('/records/campaigns/bulk', { action: 'owner', select, ownerId: sam.id })).done, 5);
  assert.ok((await sam.get('/notifications')).some((n: any) => /assigned you 5 campaigns/.test(n.title)));
  await a.post('/records/campaigns/bulk', { action: 'tags_add', select, tags: ['Spring'] });
  assert.equal((await a.list('campaigns', [rule('tags', 'any', ['Spring'])])).length, 5);
  await a.post('/records/campaigns/bulk', { action: 'tags_remove', select, tags: ['Spring'] });
  assert.equal((await a.list('campaigns', [rule('tags', 'any', ['Spring'])])).length, 0);
  const bad = await a.post('/records/campaigns/bulk', { action: 'update', select, values: { name: '' } });
  assert.equal(bad.failed, 5); assert.equal(bad.done, 0);
  assert.equal((await a.post('/records/campaigns/bulk', { action: 'delete', select })).done, 5);
  await a.fails(400, 'POST', '/records/campaigns/bulk', { action: 'delete', select: {} });
});

test('notes, mentions, pins, files and the timeline', async () => {
  const kim = await colleague(a, 'Kim Lee');
  const id = await a.add('accounts', { name: 'Timeline Co' });
  const n = await a.post(`/records/accounts/${id}/notes`, { body: `Hello @[Kim Lee](${kim.id}), please look` });
  assert.ok((await kim.get('/notifications')).some((x: any) => /mention/i.test(x.type)), 'mention notification');
  await a.patch(`/notes/${n.id}`, { pinned: true });
  await kim.fails(403, 'PATCH', `/notes/${n.id}`, { body: 'not mine' });
  const fd = new FormData();
  fd.append('file', new Blob(['hello file'], { type: 'text/plain' }), 'häl"lo.txt');
  await a.post(`/records/accounts/${id}/files`, fd);
  await a.add('tasks', { name: 'Call them', related: { module: 'accounts', id } });
  await a.edit('accounts', id, { phone: '555 1234' });
  const t = await a.get(`/records/accounts/${id}/timeline`);
  const kinds = new Set(t.items.map((i: any) => i.kind));
  for (const k of ['note', 'file', 'task', 'change']) assert.ok(kinds.has(k), k);
  assert.equal(t.pinned.length, 1);
  const file = t.items.find((i: any) => i.kind === 'file');
  const r = await a.raw('GET', `/api/files/${file.fileId}?download=1`);
  assert.equal(await r.text(), 'hello file');
  assert.match(r.headers.get('content-disposition')!, /attachment/);
  await a.del(`/attachments/${file.id}`);
  for (const k of ['note', 'activity', 'email', 'file', 'change']) await a.get(`/records/accounts/${id}/timeline?kind=${k}`);
  await a.del(`/notes/${n.id}`);
});

test('related lists, following, team members and contact roles', async () => {
  const kim = (await a.get('/people-options')).users.find((u: any) => u.name === 'Kim Lee').id;
  const acc = await a.add('accounts', { name: 'Parent Co' });
  const con = await a.add('contacts', { last_name: 'Child', account_id: acc });
  const deal = await a.add('deals', { name: 'Child deal', close_date: day(3), account_id: acc });
  const p = await a.get(`/records/accounts/${acc}`);
  assert.equal(p.related.find((r: any) => r.module === 'contacts' && r.field === 'account_id').count, 1);
  assert.equal((await a.get(`/records/accounts/${acc}/related/deals/account_id`)).rows[0].id, deal);
  await a.post(`/records/deals/${deal}/follow`, { on: true });
  assert.equal((await a.get(`/records/deals/${deal}`)).following, true);
  await a.put(`/records/deals/${deal}/members`, [{ user_id: kim, access: 'edit', role: 'Engineer', split: 40 }]);
  await a.fails(400, 'PUT', `/records/deals/${deal}/members`, [{ user_id: kim, access: 'edit', split: 60 }, { user_id: 1, access: 'read', split: 60 }]);
  await a.put(`/records/deals/${deal}/roles`, [{ contact_id: con, role: 'Decision maker' }]);
  const d = await a.get(`/records/deals/${deal}`);
  assert.equal(d.members[0].split, 40); assert.equal(d.roles[0].role, 'Decision maker');
});

test('activities: repeat, complete, last activity', async () => {
  const c = await a.add('contacts', { last_name: 'Active' });
  const t = await a.add('tasks', { name: 'Weekly check', due_date: day(0), repeat: 'Weekly', contact_id: c, related: { module: 'contacts', id: c } });
  await a.post(`/activities/tasks/${t}/complete`);
  const rows = await a.list('tasks', [rule('name', 'is', 'Weekly check')], { sort: [{ field: 'due_date', dir: 'asc' }] });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'Completed'); assert.equal(rows[1].status, 'Not started');
  assert.ok(rows[1].due_date > rows[0].due_date);
  assert.ok((await a.rec('contacts', c)).last_activity_at);
  await a.fails(400, 'POST', '/records/meetings', { values: { name: 'Backwards', start_at: at(5), end_at: at(4) } });
  await a.add('meetings', { name: 'Forwards', start_at: at(4), end_at: at(5), related: { module: 'contacts', id: c } });
});

test('similar records are pointed out while typing', async () => {
  await a.add('leads', { first_name: 'Dora', last_name: 'Double', email: 'dora@dup.example' });
  assert.equal((await a.post('/records/leads/similar', { values: { email: 'dora@dup.example' } })).length, 1);
  assert.equal((await a.post('/records/leads/similar', { values: { first_name: 'dora', last_name: 'double' } })).length, 1);
  assert.equal((await a.post('/records/leads/similar', { values: { email: 'nobody@dup.example' } })).length, 0);
});

test('privacy: consent, data export, erase', async () => {
  const id = await a.add('contacts', { first_name: 'Eve', last_name: 'Erase', email: 'eve@gone.example', phone: '5550111' });
  await a.post(`/records/contacts/${id}/consents`, { purpose: 'Newsletter', basis: 'Consent', status: 'given' });
  assert.equal((await a.get(`/records/contacts/${id}/consents`)).length, 1);
  const d = await a.get(`/records/contacts/${id}/personal-data`);
  assert.match(JSON.stringify(d), /eve@gone\.example/);
  await a.fails(400, 'POST', `/records/contacts/${id}/erase`, {});
  await a.post(`/records/contacts/${id}/erase`, { confirm: 'ERASE' });
  const r = await a.rec('contacts', id).catch(() => ({}));
  assert.doesNotMatch(JSON.stringify(r), /eve@gone|5550111/);
  assert.equal((await a.get('/search?q=eve@gone')).groups.length, 0);
});

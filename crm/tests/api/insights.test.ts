/** Reports, dashboards, forecast, home, feed, calendar and everything that can be customised. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { all, at, Client, colleague, day, finish, rule, setup } from '../helper.ts';

let a: Client, kim: Client & { id: number };
before(async () => {
  a = await setup({ sample: true }); kim = await colleague(a, 'Kim Lee');
});
after(finish);

test('every ready-made report and dashboard component gives an answer', async () => {
  const reports = await a.get('/reports'); assert.ok(reports.length >= 10);
  for (const r of reports) { const x = await a.get(`/reports/${r.id}`); const out = await a.post('/reports/run', { module: x.module, def: x.def }); assert.ok(Array.isArray(out.rows), r.name); for (const format of ['csv', 'xlsx']) assert.equal((await a.raw('POST', '/api/reports/export', { name: x.name, module: x.module, def: x.def, format })).status, 200, r.name); }
  const boards = await a.get('/dashboards'); assert.ok(boards.length >= 2);
  for (const b of boards) for (const w of b.widgets) await a.post('/widget', w).catch((e) => { throw new Error(`${b.name} / ${w.title}: ${e.message}`); });
  for (const type of ['funnel', 'cohort', 'trend', 'quadrant', 'top_products', 'activity', 'forecast', 'stage_time', 'leaderboard'] as const) await a.post('/widget', { id: 'x', title: type, size: 'm', type, module: 'deals', metric: { fn: 'sum', field: 'amount' }, dateField: 'close_date', period: 'this_year' });
  const k = await a.post('/widget', { id: 'k', title: 'k', size: 's', type: 'kpi', module: 'deals', metric: { fn: 'count' }, dateField: 'created_at', period: 'this_month', compare: true }); assert.ok(k.value >= 0); assert.equal(k.spark.length, 12);
});

test('report totals are right: groups, periods, pivots, related records', async () => {
  for (const [n, amount, stage, d] of [['R1', 100, 'Won', '2031-01-10'], ['R2', 300, 'Won', '2031-01-20'], ['R3', 50, 'Negotiation', '2031-03-01']] as const) await a.add('deals', { name: `Rep ${n}`, amount, stage, close_date: d });
  const f = all(rule('name', 'starts', 'Rep ')), run = (def: any, module = 'deals') => a.post('/reports/run', { module, def: { filter: f, ...def } });
  let r = await run({ type: 'summary', groups: [{ field: 'stage' }], metrics: [{ fn: 'count' }, { fn: 'sum', field: 'amount' }, { fn: 'avg', field: 'amount' }, { fn: 'max', field: 'amount' }] });
  assert.deepEqual(r.rows.find((x: any) => x.labels[0] === 'Won').values, [2, 400, 200, 300]); assert.deepEqual(r.totals.slice(0, 2), [3, 450]);
  r = await run({ type: 'summary', groups: [{ field: 'close_date', by: 'month' }], metrics: [{ fn: 'sum', field: 'amount' }] }); assert.deepEqual(r.rows.map((x: any) => [x.keys[0], x.values[0]]), [['2031-01', 400], ['2031-03', 50]]);
  r = await run({ type: 'summary', groups: [{ field: 'close_date', by: 'quarter' }], pivot: { field: 'stage' }, metrics: [{ fn: 'count' }] }); assert.equal(r.rows.length, 1); assert.equal(r.pivots.length, 2);
  r = await run({ type: 'list', columns: ['name', 'amount', 'account_id.industry'], sort: [{ field: 'amount', dir: 'desc' }] }); assert.deepEqual(r.rows.map((x: any) => x.amount), [300, 100, 50]); assert.equal(r.sums.amount, 450);
  const acc = await a.add('accounts', { name: 'Rep With' }); await a.add('accounts', { name: 'Rep Without' }); await a.add('deals', { name: 'x', close_date: day(1), account_id: acc });
  r = await run({ type: 'list', columns: ['name'], related: { module: 'deals', field: 'account_id', has: false } }, 'accounts'); assert.deepEqual(r.rows.map((x: any) => x.name), ['Rep Without']);
});

test('reports are saved, shared, copied and protected', async () => {
  const def = { type: 'summary', groups: [{ field: 'stage' }], metrics: [{ fn: 'count' }] };
  const p = await a.post('/reports', { name: 'Private', module: 'deals', def, shared: false }); await kim.fails(404, 'GET', `/reports/${p.id}`);
  const s = await a.post('/reports', { name: 'Shared', module: 'deals', def, shared: true }); await kim.get(`/reports/${s.id}`); await kim.fails(403, 'PUT', `/reports/${s.id}`, { name: 'Mine now', module: 'deals', def }); await kim.fails(403, 'DELETE', `/reports/${s.id}`);
  await a.fails(400, 'POST', '/reports', { name: 'Broken', module: 'deals', def: { type: 'summary', groups: [{ field: 'nope' }] } });
  await a.fails(400, 'POST', '/reports', { name: 'Broken', module: 'deals', def: { type: 'summary', metrics: [{ fn: 'sum', field: 'name' }] } });
  await a.del(`/reports/${s.id}`);
  const d = await kim.post('/dashboards', { name: 'My board', widgets: [{ id: '1', title: 'Deals', size: 's', type: 'kpi', module: 'deals' }] }); await kim.fails(403, 'POST', '/dashboards', { name: 'x', shared: true, widgets: [] });
  assert.ok(!(await a.get('/dashboards')).some((x: any) => x.id === d.id)); await kim.put(`/dashboards/${d.id}`, { name: 'Renamed', widgets: [] }); await kim.del(`/dashboards/${d.id}`);
});

test('forecast adds up by person against targets', async () => {
  await a.put('/forecast/targets', { period: 'm', targets: [{ userId: 1, amount: 5000 }] });
  const f = await a.get('/forecast?period=m'); assert.ok(JSON.stringify(f).includes('5000'));
  for (const p of ['m', 'q', 'y', 'm+1', 'q-1']) await a.get(`/forecast?period=${encodeURIComponent(p)}`);
  await kim.fails(403, 'PUT', '/forecast/targets', { period: 'm', targets: [{ userId: 1, amount: 1 }] });
});

test('home, feed and calendar', async () => {
  await a.add('tasks', { name: 'Due today', due_date: day(0) }); await a.add('meetings', { name: 'Weekly', start_at: at(2), end_at: at(3), repeat: 'Weekly' });
  const h = await a.get('/home'); assert.ok(h.tasks.some((t: any) => t.name === 'Due today')); assert.ok(h.agenda.some((e: any) => e.title === 'Weekly')); assert.ok(h.steps);
  assert.ok((await a.get('/feed')).rows.length);
  const c = await a.get(`/calendar?from=${day(0)}&to=${day(21)}`); assert.ok(c.filter((e: any) => e.title === 'Weekly').length >= 3); assert.ok(c.some((e: any) => e.title === 'Due today'));
  assert.ok(!(await a.get(`/calendar?from=${day(0)}&to=${day(21)}&kinds=tasks`)).some((e: any) => e.module !== 'tasks'));
  await a.fails(400, 'GET', '/calendar?from=2026-01-01&to=2029-01-01'); await a.fails(400, 'GET', '/calendar');
});

test('views: filters, columns, sharing', async () => {
  const v = await a.post('/views/deals', { name: 'Big ones', shared: true, filter: all(rule('amount', 'gt', 100)), columns: ['name', 'amount', 'account_id.industry'], sort: [{ field: 'amount', dir: 'desc' }] });
  assert.ok((await kim.get('/views/deals')).some((x: any) => x.id === v.id)); await kim.fails(403, 'PUT', `/views/deals/${v.id}`, { name: 'x', columns: ['name'] });
  await kim.fails(403, 'POST', '/views/deals', { name: 'x', shared: true, columns: ['name'] }); await a.fails(400, 'POST', '/views/deals', { name: 'x', columns: ['nope'] });
  await a.del(`/views/deals/${v.id}`);
});

test('fields of every type can be added, filled, filtered and removed', async () => {
  const add = async (label: string, type: string, x: any = {}) => (await a.post('/setup/modules/accounts/fields', { label, type, ...x })).key;
  const id = await a.add('accounts', { name: 'Typed', annual_revenue: 200, employees: 4 });
  const o = [{ value: 'Red', color: 'red' }, { value: 'Blue' }], k: Record<string, string> = {};
  const values: Record<string, [string, any, any?]> = { text: ['text', 'hello'], textarea: ['textarea', 'long\ntext'], number: ['number', 5], decimal: ['decimal', 1.25], percent: ['percent', 12.5], currency: ['currency', 9.99], date: ['date', '2030-01-02'], datetime: ['datetime', '2030-01-02T10:00:00.000Z'], boolean: ['boolean', true], email: ['email', 'x@y.example'], phone: ['phone', '+49 30 123'], url: ['url', 'https://a.example'], picklist: ['picklist', 'Red', { options: { options: o } }], multipicklist: ['multipicklist', ['Red', 'Blue'], { options: { options: o } }], lookup: ['lookup', null, { options: { module: 'contacts' } }], user: ['user', kim.id] };
  for (const [n, [type, , x]] of Object.entries(values)) k[n] = await add(`My ${n}`, type, x);
  k.formula = await add('Per head', 'formula', { options: { formula: '{annual_revenue} / {employees}', result: 'number' } }); k.auto = await add('Code', 'autonumber', { options: { prefix: 'A-', digits: 4, next: 7 } });
  k.rollup = await add('Open value', 'rollup', { options: { rollup: { module: 'deals', lookup: 'account_id', fn: 'sum', field: 'amount' } } });
  await a.edit('accounts', id, Object.fromEntries(Object.entries(values).filter(([, v]) => v[1] !== null).map(([n, v]) => [k[n], v[1]])));
  await a.add('deals', { name: 'Roll', close_date: day(1), amount: 77, account_id: id });
  const r = await a.rec('accounts', id); for (const [n, v] of Object.entries(values)) if (v[1] !== null) assert.deepEqual(r[k[n]], v[1], n);
  assert.equal(r[k.formula], 50); assert.match(r[k.auto], /^A-\d{4}$/); assert.equal(r[k.rollup], 77);
  await a.edit('accounts', id, { employees: 8 }); assert.equal((await a.rec('accounts', id))[k.formula], 25);
  assert.deepEqual(await a.names('accounts', [rule(k.multipicklist, 'any', ['Blue'])]), ['Typed']); assert.deepEqual(await a.names('accounts', [rule(k.formula, 'eq', 25)]), ['Typed']);
  await a.fails(400, 'PATCH', `/records/accounts/${id}`, { values: { [k.picklist]: 'Green' } });
  await a.fails(400, 'POST', '/setup/modules/accounts/fields', { label: 'My text', type: 'text' }); await a.fails(400, 'POST', '/setup/modules/accounts/fields', { label: 'Loop', type: 'formula', options: { formula: 'nope +' } });
  for (const key of Object.values(k)) { await a.get(`/setup/modules/accounts/fields/${key}/usage`); await a.del(`/setup/modules/accounts/fields/${key}`); }
  assert.equal((await a.rec('accounts', id)).name, 'Typed'); await a.fails(400, 'DELETE', '/setup/modules/accounts/fields/name');
});

test('secret fields are encrypted on disk; unique fields stay unique', async () => {
  const s = (await a.post('/setup/modules/contacts/fields', { label: 'Passport', type: 'text', encrypted: true })).key, u = (await a.post('/setup/modules/contacts/fields', { label: 'Member no', type: 'text', unique: true })).key;
  const id = await a.add('contacts', { last_name: 'Secret', [s]: 'P1234567', [u]: 'M1' }); assert.equal((await a.rec('contacts', id))[s], 'P1234567');
  const { db } = await import('../helper.ts'); assert.match(String(db.value(`SELECT ${s} FROM m_contacts WHERE id = ?`, [id])), /^enc1:/); assert.equal((await a.get('/search?q=P1234567')).groups.length, 0);
  assert.ok((await a.fails(400, 'POST', '/records/contacts', { values: { last_name: 'Two', [u]: 'm1' } })).fields[u]);
});

test('layout rules, validation and locks are enforced on the server', async () => {
  const lr = await a.post('/setup/modules/leads/layout-rules', { name: 'Lost needs reason', when: all(rule('status', 'any', ['Contacted'])), then: { require: ['phone'] } });
  await a.fails(400, 'POST', '/records/leads', { values: { last_name: 'x', status: 'Contacted' } }); await a.add('leads', { last_name: 'x', status: 'Contacted', phone: '0301234' });
  const v = await a.post('/setup/modules/leads/validation', { name: 'No tiny', cond: all(rule('employees', 'lt', 2)), message: 'Too small for us', field: 'employees' });
  assert.equal((await a.fails(400, 'POST', '/records/leads', { values: { last_name: 'x', employees: 1 } })).fields.employees, 'Too small for us');
  await a.post('/setup/modules/leads/locks', { name: 'Frozen', cond: all(rule('rating', 'any', ['Cold'])) }); const id = await a.add('leads', { last_name: 'Ice', rating: 'Cold' });
  await kim.fails(403, 'PATCH', `/records/leads/${id}`, { values: { phone: '030999' } });
  await a.del(`/setup/modules/leads/layout-rules/${lr.id}`); await a.del(`/setup/modules/leads/validation/${v.id}`);
});

test('a new module behaves like the built-in ones', async () => {
  const { key } = await a.post('/setup/modules', { label: 'Property', plural: 'Properties', icon: 'home', emails: true, currency: true }); assert.match(key, /^c_/);
  await a.post(`/setup/modules/${key}/fields`, { label: 'Owner contact', type: 'lookup', options: { module: 'contacts' } });
  const fk = (await a.get(`/setup/modules/${key}`)).module.fields.find((f: any) => f.label === 'Owner contact').key, c = await a.add('contacts', { last_name: 'Landlord' }), id = await a.add(key, { name: 'Villa', [fk]: c });
  assert.equal((await a.get(`/records/contacts/${c}`)).related.find((r: any) => r.module === key).count, 1); assert.ok((await a.get('/search?q=Villa')).groups.length); await a.post(`/records/${key}/${id}/notes`, { body: 'Nice' }); await a.get(`/records/${key}/${id}/timeline`);
  await a.post('/automation/workflows', { name: 'P', module: key, trigger: { on: 'create' }, branches: [{ when: 'all', actions: [{ type: 'add_tags', tags: ['Home'] }] }] }); assert.equal((await a.rec(key, await a.add(key, { name: 'Hut' }))).tags.length, 1);
  await a.post('/reports/run', { module: key, def: { type: 'summary', groups: [{ field: 'owner_id' }], metrics: [{ fn: 'count' }] } }); await a.patch(`/setup/modules/${key}`, { plural: 'Homes' });
  await a.fails(400, 'DELETE', `/setup/modules/${key}`); await a.del(`/setup/modules/${key}?confirm=Homes`); await a.fails(404, 'GET', `/records/${key}/${id}`); await a.get(`/records/contacts/${c}`); await a.fails(400, 'DELETE', '/setup/modules/leads');
});

test('pipelines: rename, reorder and remove stages without losing deals', async () => {
  const [p] = await a.get('/setup/pipelines'), id = await a.add('deals', { name: 'Stage test', close_date: day(1), stage: 'Proposal sent' });
  const stages = p.stages.map((s: any) => ({ ...s, was: s.name })); stages[2].name = 'Offer out';
  await a.put(`/setup/pipelines/${p.id}`, { name: p.name, isDefault: true, stages }); assert.equal((await a.rec('deals', id)).stage, 'Offer out');
  const less = stages.filter((s: any) => s.name !== 'Offer out').map((s: any) => ({ ...s, was: s.name })); await a.fails(400, 'PUT', `/setup/pipelines/${p.id}`, { name: p.name, isDefault: true, stages: less });
  await a.put(`/setup/pipelines/${p.id}`, { name: p.name, isDefault: true, stages: less, move: { 'Offer out': 'Negotiation' } }); assert.equal((await a.rec('deals', id)).stage, 'Negotiation');
  const two = await a.post('/setup/pipelines', { name: 'Renewals', stages: [{ name: 'Due', probability: 50, kind: 'open', forecast: 'pipeline', color: 'blue' }, { name: 'Won', probability: 100, kind: 'won', forecast: 'closed', color: 'green' }, { name: 'Lost', probability: 0, kind: 'lost', forecast: 'omitted', color: 'red' }] });
  const d = await a.add('deals', { name: 'Renew', close_date: day(1), pipeline: 'Renewals', stage: 'Due' }); assert.equal((await a.rec('deals', d)).probability, 50); await a.fails(400, 'PATCH', `/records/deals/${d}`, { values: { stage: 'Negotiation' } });
  await a.edit('deals', d, { pipeline: p.name, stage: 'Negotiation' }); await a.del(`/setup/pipelines/${two.id}`); await a.fails(400, 'POST', '/setup/pipelines', { name: 'x', stages: [{ name: 'a', probability: 1, kind: 'open', forecast: 'pipeline', color: 'blue' }, { name: 'b', probability: 1, kind: 'open', forecast: 'pipeline', color: 'blue' }] });
});

test('shared lists, layouts per team and web tabs', async () => {
  const l = await a.post('/setup/picklists', { name: 'Regions', options: [{ value: 'North' }, { value: 'South' }] }), k = (await a.post('/setup/modules/leads/fields', { label: 'Region', type: 'picklist', options: { setId: l.id } })).key;
  const id = await a.add('leads', { last_name: 'Reg', [k]: 'North' }); await a.put(`/setup/picklists/${l.id}`, { name: 'Regions', options: [{ value: 'Far north', was: 'North' }, { value: 'South' }] }); assert.equal((await a.rec('leads', id))[k], 'Far north'); await a.fails(400, 'DELETE', `/setup/picklists/${l.id}`);
  const m = await a.get('/setup/modules/leads'), std = (await a.get('/admin/profiles')).find((p: any) => p.name === 'Standard').id; await a.post('/setup/modules/leads/layouts', { name: 'Short', profileIds: [std], sections: [{ id: 'a', title: 'Basics', columns: 1, fields: m.module.fields.filter((f: any) => ['last_name', 'email', 'owner_id'].includes(f.key) || f.required).map((f: any) => ({ key: f.key })) }] });
  await a.post('/setup/web-tabs', { name: 'Docs', url: 'https://docs.example' }); await a.fails(400, 'POST', '/setup/web-tabs', { name: 'Bad', url: 'javascript:alert(1)' }); assert.ok((await a.get('/boot')).webTabs?.length ?? true);
});

test('home queue: one thing at a time, with the person, the money and the last words', async () => {
  const who = await kim.add('contacts', { first_name: 'Marta', last_name: 'Lind', phone: '+31 20 555 0101', email: 'marta@willow.example', title: 'Director' });
  const deal = await kim.add('deals', { name: 'Willow training', amount: 15700, close_date: day(1), contact_id: who });
  const mine = (await kim.get('/home')).queue, before = mine.total, done = mine.done;
  const late = await kim.add('tasks', { name: 'Send the paper', due_date: day(-2) }), call = await kim.add('tasks', { name: 'Call Marta', due_date: day(0), priority: 'High', related: { module: 'deals', id: deal } });
  await kim.post(`/records/deals/${deal}/notes`, { body: 'She decides on her own.' });
  let q = (await kim.get('/home')).queue;
  assert.equal(q.total, before + 2);
  const at = (id: number) => q.items.findIndex((x: any) => x.kind === 'task' && x.id === id), one = q.items[at(call)];
  assert.ok(at(call) < at(late), 'an important task comes before a late one');
  assert.equal(one.person.phone, '+31 20 555 0101'); assert.equal(one.person.email, 'marta@willow.example'); assert.equal(one.about.name, 'Willow training'); assert.equal(one.amount, 15700); assert.equal(one.closes, day(1)); assert.equal(one.last.text, 'She decides on her own.');
  assert.ok(!JSON.stringify((await a.get('/home')).queue).includes('Send the paper'), 'only your own work');
  await kim.post(`/activities/tasks/${call}/complete`, { done: true });
  await kim.add('calls', { name: 'Call with Marta', status: 'Completed', outcome: 'Interested', start_at: new Date().toISOString(), related: { module: 'deals', id: deal } });
  q = (await kim.get('/home')).queue; assert.equal(at(call), -1); assert.equal(q.done, done + 1, 'a call about a finished task counts once');
  await kim.patch(`/records/tasks/${late}`, { values: { due_date: day(3) } }); assert.equal((await kim.get('/home')).queue.total, before);
});
test('home queue: a late deal shows until it is planned or worked on', async () => {
  const d = await kim.add('deals', { name: 'Slipped away', amount: 900, close_date: day(-4) }), e = await kim.add('deals', { name: 'Slipped too', amount: 800, close_date: day(-3) });
  const has = async (id: number) => (await kim.get('/home')).queue.items.some((x: any) => x.kind === 'deal' && x.id === id);
  assert.ok(await has(d)); assert.ok(await has(e));
  await kim.add('tasks', { name: 'Ask again', due_date: day(3), related: { module: 'deals', id: d } }); assert.ok(!(await has(d)));
  await kim.add('calls', { name: 'Called', status: 'Completed', start_at: new Date().toISOString(), related: { module: 'deals', id: e } }); assert.ok(!(await has(e)));
});

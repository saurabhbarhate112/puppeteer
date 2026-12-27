import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { all, at, colleague, day, db, drainJobs, finish, rule, scheduler, setup, type Client } from '../helper.ts';

let a: Client, sam: Client & { id: number }, kim: Client & { id: number };
const hooks: { url: string; body: any; headers: any }[] = [];
const server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { hooks.push({ url: req.url!, body: b, headers: req.headers }); res.statusCode = req.url === '/fail' ? 500 : 200; res.end('ok'); }); });
let hook = '';
before(async () => {
  a = await setup(); sam = await colleague(a, 'Sam Seller'); kim = await colleague(a, 'Kim Lee');
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); hook = `http://127.0.0.1:${(server.address() as any).port}`;
});
after(async () => { server.close(); await finish(); });
const wf = (x: any) => a.post('/automation/workflows', { name: 'W', active: true, ...x });
const act = (...actions: any[]) => [{ when: 'all', actions }];
/** Make every waiting job due now, then run them. */
const later = async () => { db.run("UPDATE jobs SET run_at = '2000-01-01T00:00:00.000Z' WHERE status = 'pending'"); await drainJobs(); };

test('on create: first matching branch runs, with fields, tasks, tags and notes', async () => {
  const w = await wf({ module: 'leads', name: 'Welcome', trigger: { on: 'create' }, branches: [
    { when: 'match', filter: all(rule('annual_revenue', 'gt', 1000)), actions: [{ type: 'update_field', field: 'rating', value: 'Hot' }, { type: 'create_task', subject: 'Call {{first_name}} at {{company}}', dueInDays: 2, priority: 'High' }, { type: 'add_tags', tags: ['Big'] }] },
    { when: 'else', actions: [{ type: 'update_field', field: 'rating', value: 'Cold' }, { type: 'add_note', body: 'Small lead' }] }] });
  const big = await a.add('leads', { first_name: 'Ann', last_name: 'Big', company: 'BigCo', annual_revenue: 5000 }), small = await a.add('leads', { last_name: 'Small' });
  const r = await a.get(`/records/leads/${big}`);
  assert.equal(r.record.rating, 'Hot'); assert.deepEqual(r.record.tags.map((t: any) => t.name), ['Big']);
  assert.equal((await a.rec('leads', small)).rating, 'Cold');
  const task = (await a.list('tasks', [rule('name', 'is', 'Call Ann at BigCo')]))[0];
  assert.equal(task.due_date, day(2)); assert.equal(task.priority, 'High');
  assert.equal((await a.get(`/automation/workflows/${w.id}/runs`)).length, 2);
  await a.patch(`/automation/workflows/${w.id}`, { active: false });
  assert.equal((await a.rec('leads', await a.add('leads', { last_name: 'Quiet' }))).rating, null);
  const t = await a.post(`/automation/workflows/${w.id}/try`, { recordId: small });
  assert.ok(t.done.length);
});

test('on field change: only when it changes to the chosen value; updates run once unless repeated', async () => {
  await wf({ module: 'deals', name: 'Won', trigger: { on: 'field', fields: ['stage'], to: 'Won' }, branches: act({ type: 'add_note', body: 'Party' }) });
  const once = await wf({ module: 'deals', name: 'Once', trigger: { on: 'update' }, branches: [{ when: 'match', filter: all(rule('amount', 'gt', 100)), actions: [{ type: 'add_note', body: 'Large now' }] }] });
  const id = await a.add('deals', { name: 'D', close_date: day(5), amount: 5 });
  const notes = async () => (await a.get(`/records/deals/${id}/timeline?kind=note`)).items.map((n: any) => n.body);
  await a.edit('deals', id, { stage: 'Negotiation' }); assert.deepEqual(await notes(), []);
  await a.edit('deals', id, { stage: 'Won' }); assert.deepEqual(await notes(), ['Party']);
  await a.edit('deals', id, { amount: 500 }); await a.edit('deals', id, { amount: 600 });
  assert.deepEqual((await notes()).filter((n: string) => n === 'Large now').length, 1);
  await a.del(`/automation/workflows/${once.id}`);
});

test('delayed actions wait, check the record again and are dropped when it is deleted', async () => {
  await wf({ module: 'cases', name: 'Later', trigger: { on: 'create' }, branches: [{ when: 'all', actions: [], delayed: [{ amount: 2, unit: 'days', actions: [{ type: 'update_field', field: 'priority', value: 'High' }] }] }] });
  const x = await a.add('cases', { name: 'Case X' }), y = await a.add('cases', { name: 'Case Y' });
  await drainJobs();
  assert.equal((await a.rec('cases', x)).priority, 'Normal');
  await a.del(`/records/cases/${y}`);
  await later();
  assert.equal((await a.rec('cases', x)).priority, 'High');
  assert.equal(db.value("SELECT COUNT(*) FROM jobs WHERE type = 'workflow.delayed' AND status = 'cancelled'"), 1);
});

test('date rules run for the right records only, once', async () => {
  await wf({ module: 'contacts', name: 'Birthday', trigger: { on: 'date', field: 'birthday', offset: 0, unit: 'days', when: 'on', time: '00:00', every: 'year' }, branches: act({ type: 'create_task', subject: 'Congratulate {{name}}' }) });
  const md = day(0).slice(4);
  await a.add('contacts', { last_name: 'Today', birthday: '1990' + md }); await a.add('contacts', { last_name: 'Other', birthday: '1990-' + (md === '-06-15' ? '07-01' : '06-15') });
  await scheduler.tick(); await scheduler.tick();
  assert.deepEqual(await a.names('tasks', [rule('name', 'starts', 'Congratulate')]), ['Congratulate Today']);
});

test('webhooks are signed, retried after a failure and listed when they keep failing', async () => {
  await wf({ module: 'vendors', name: 'Hook', trigger: { on: 'create' }, branches: act({ type: 'webhook', url: hook + '/in' }) });
  const id = await a.add('vendors', { name: 'Hooked' });
  await drainJobs();
  const h = hooks.find((x) => x.url === '/in')!;
  assert.match(h.body, /"Hooked"/); assert.ok(Object.keys(h.headers).some((k) => /signature/.test(k)), JSON.stringify(h.headers)); assert.ok(id);
  await wf({ module: 'vendors', name: 'Bad hook', trigger: { on: 'create' }, branches: act({ type: 'webhook', url: hook + '/fail' }) });
  await a.add('vendors', { name: 'Fails' });
  for (let i = 0; i < 7; i++) await later();
  const s = await a.get('/automation/activity');
  assert.ok(s.problems.some((p: any) => p.type === 'webhook'), JSON.stringify(s.queue));
  await a.post(`/automation/jobs/${s.problems[0].id}/retry`);
});

test('workflows that trigger each other stop instead of looping for ever', async () => {
  await wf({ module: 'campaigns', name: 'Ping', trigger: { on: 'field', fields: ['budget'], repeat: true }, branches: act({ type: 'update_field', field: 'actual_cost', value: '{{budget}}' }) });
  await wf({ module: 'campaigns', name: 'Pong', trigger: { on: 'field', fields: ['actual_cost'], repeat: true }, branches: act({ type: 'create_record', module: 'campaigns', values: { name: 'Child', budget: 1 } }, { type: 'update_field', field: 'budget', value: 7 }) });
  const id = await a.add('campaigns', { name: 'Loop' });
  await a.edit('campaigns', id, { budget: 3 });
  assert.ok((await a.list('campaigns')).length < 20);
});

test('broken workflows are refused when saving', async () => {
  for (const x of [
    { module: 'leads', trigger: { on: 'create' }, branches: [{ when: 'all', actions: [] }] }, { module: 'leads', trigger: { on: 'field', fields: ['nope'] }, branches: act({ type: 'add_note', body: 'x' }) }, { module: 'leads', trigger: { on: 'create' }, branches: act({ type: 'update_field', field: 'nope', value: 1 }) },
    { module: 'leads', trigger: { on: 'create' }, branches: [{ when: 'match', filter: all(rule('nope', 'is', 1)), actions: [{ type: 'add_note', body: 'x' }] }] }, { module: 'leads', trigger: { on: 'date', field: 'company', offset: 1, unit: 'days', when: 'after' }, branches: act({ type: 'add_note', body: 'x' }) },
    { module: 'leads', trigger: { on: 'create' }, branches: act({ type: 'webhook', url: 'file:///etc/passwd' }) }, { module: 'leads', trigger: { on: 'create' }, branches: act({ type: 'format_disk' }) },
  ]) await a.fails(400, 'POST', '/automation/workflows', { name: 'Bad', ...x });
});

test('a process only allows its steps, asks for what it needs and tracks time limits', async () => {
  const b = await a.post('/automation/blueprints', { module: 'cases', name: 'Case flow', field: 'status', transitions: [
    { id: 't1', name: 'Start work', from: ['New'], to: 'In progress', required: ['type'], checklist: ['Read the description'], actions: [{ type: 'add_note', body: 'Started' }] },
    { id: 't2', name: 'Close', from: ['In progress'], to: 'Closed', required: ['resolution'], needNote: true, who: [{ type: 'user', id: sam.id }] },
  ], slas: [{ state: 'New', hours: 1, notify: ['owner'], actions: [{ type: 'update_field', field: 'priority', value: 'High' }] }] });
  const id = await a.add('cases', { name: 'Flow', owner_id: sam.id });
  const p = await a.get(`/records/cases/${id}`);
  assert.deepEqual(p.process.transitions.map((t: any) => t.name), ['Start work']);
  await a.fails(400, 'PATCH', `/records/cases/${id}`, { values: { status: 'Closed' } });
  await a.fails(400, 'POST', `/records/cases/${id}/transition`, { transition: 't1' });
  await a.fails(400, 'POST', `/records/cases/${id}/transition`, { transition: 't1', values: { type: 'Problem' } });
  await a.post(`/records/cases/${id}/transition`, { transition: 't1', values: { type: 'Problem' }, checked: ['Read the description'] });
  assert.equal((await a.rec('cases', id)).status, 'In progress');
  const denied = await kim.raw('POST', `/api/records/cases/${id}/transition`, { transition: 't2', values: { resolution: 'x' }, note: 'n' }); assert.ok(denied.status >= 400);
  await sam.fails(400, 'POST', `/records/cases/${id}/transition`, { transition: 't2', values: { resolution: 'Fixed' } });
  await sam.post(`/records/cases/${id}/transition`, { transition: 't2', values: { resolution: 'Fixed' }, note: 'All good' });
  assert.ok((await a.rec('cases', id)).closed_at);
  const late = await a.add('cases', { name: 'Late' });
  db.run("UPDATE sla_timers SET due_at = '2020-01-01T00:00:00.000Z' WHERE record_id = ?", [late]);
  await scheduler.tick();
  assert.equal((await a.rec('cases', late)).priority, 'High');
  await a.del(`/automation/blueprints/${b.id}`);
});

test('approvals: steps, locking, delegate, reject, recall', async () => {
  await a.post('/automation/approvals', { module: 'quotes', name: 'Big quotes', runOn: 'create_edit', cond: all(rule('total', 'gt', 1000)), steps: [{ who: [{ type: 'user', id: sam.id }], mode: 'any' }, { who: [{ type: 'user', id: kim.id }, { type: 'user', id: sam.id }], mode: 'all' }], onApprove: [{ type: 'add_tags', tags: ['Approved'] }], onReject: [{ type: 'add_note', body: 'Rejected' }] });
  const mk = (n: string, q = 20) => a.add('quotes', { name: n }, { lineItems: [{ product_name: 'Thing', quantity: q, unit_price: 100 }] });
  const small = await mk('Small', 1); assert.equal((await a.get(`/records/quotes/${small}`)).approval, null);
  const id = await mk('Large');
  assert.equal((await a.get(`/records/quotes/${id}`)).approval.steps, 2);
  await sam.fails(403, 'PATCH', `/records/quotes/${id}`, { values: { name: 'Sneaky' } }).catch(() => sam.fails(400, 'PATCH', `/records/quotes/${id}`, { values: { name: 'Sneaky' } }));
  const mine = (await sam.get('/approvals')).find((x: any) => x.recordId === id);
  await kim.fails(403, 'POST', `/approvals/${mine.id}`, { decision: 'approve' });
  await sam.post(`/approvals/${mine.id}`, { decision: 'approve', comment: 'ok' });
  await kim.post(`/approvals/${mine.id}`, { decision: 'approve' });
  assert.ok((await a.get(`/records/quotes/${id}`)).approval, 'everyone in the step must approve');
  await sam.post(`/approvals/${mine.id}`, { decision: 'approve' });
  const p = await a.get(`/records/quotes/${id}`);
  assert.equal(p.approval, null); assert.ok(p.record.tags.some((t: any) => t.name === 'Approved')); assert.ok(!p.record.locked);
  const no = await mk('Refused'), n1 = (await sam.get('/approvals')).find((x: any) => x.recordId === no);
  await sam.post(`/approvals/${n1.id}`, { decision: 'delegate', delegateTo: kim.id });
  assert.ok(!(await sam.get('/approvals')).some((x: any) => x.recordId === no));
  await kim.post(`/approvals/${n1.id}`, { decision: 'reject', comment: 'Too cheap' });
  assert.equal((await a.get('/approvals?box=sent')).find((x: any) => x.recordId === no).status, 'rejected');
  assert.ok((await kim.get('/approvals?box=done')).length);
  const back = await mk('Recalled'), r1 = (await sam.get('/approvals')).find((x: any) => x.recordId === back);
  await a.post(`/approvals/${r1.id}`, { decision: 'recall' });
  assert.ok(!(await a.rec('quotes', back)).locked);
});

test('assignment: conditions, round robin, least busy, away people skipped', async () => {
  const r = await a.post('/automation/assignment', { module: 'leads', name: 'Leads', entries: [{ filter: all(rule('industry', 'any', ['Energy'])), mode: 'person', people: [{ type: 'user', id: kim.id }] }, { mode: 'round_robin', people: [{ type: 'user', id: sam.id }, { type: 'user', id: kim.id }], onlyAvailable: true, task: { subject: 'First call', dueInDays: 1 } }] });
  const key = await a.post('/me/keys', { name: 'site', password: 'correct horse battery' });
  const { Client } = await import('../helper.ts'); const site = new Client(); site.key = key.key;
  const owner = async (v: any = {}) => (await a.rec('leads', await site.add('leads', { last_name: 'Auto', ...v }))).owner_id;
  assert.equal(await owner({ industry: 'Energy' }), kim.id);
  const got = [await owner(), await owner(), await owner(), await owner()];
  assert.equal(got.filter((x) => x === sam.id).length, 2); assert.equal(got.filter((x) => x === kim.id).length, 2);
  assert.ok((await a.list('tasks', [rule('name', 'is', 'First call')])).length >= 4);
  await kim.patch('/me', { available: false });
  assert.equal(await owner(), sam.id); assert.equal(await owner(), sam.id);
  await kim.patch('/me', { available: true });
  await a.put(`/automation/assignment/${r.id}`, { module: 'leads', name: 'Leads', entries: [{ mode: 'least_busy', people: [{ type: 'user', id: sam.id }, { type: 'user', id: kim.id }] }] });
  const lb = await owner(); assert.ok([sam.id, kim.id].includes(lb));
  await a.del(`/automation/assignment/${r.id}`);
});

test('scores follow rules and what people do', async () => {
  const s = (await a.get('/automation/scoring')).rules[0];
  await a.put(`/automation/scoring/${s.id}`, { ...s, rules: [{ filter: all(rule('industry', 'any', ['Energy'])), points: 30 }], signals: { call_completed: 7 } });
  const id = await a.add('leads', { last_name: 'Scored', industry: 'Energy' });
  assert.equal((await a.rec('leads', id)).score, 30);
  const c = await a.add('calls', { name: 'Hi', start_at: at(0), related: { module: 'leads', id } });
  await a.post(`/activities/calls/${c}/complete`);
  assert.equal((await a.rec('leads', id)).score, 37);
  await a.edit('leads', id, { industry: 'Retail' });
  assert.equal((await a.rec('leads', id)).score, 7);
});

test('cadences walk through their steps and stop on conversion', async () => {
  const c = await a.post('/cadences', { module: 'leads', name: 'Outreach', steps: [{ waitDays: 0, type: 'task', subject: 'Research {{name}}' }, { waitDays: 3, type: 'call', subject: 'Call {{name}}' }], exitOn: ['replied', 'converted'] });
  const id = await a.add('leads', { last_name: 'Cadence', company: 'CC' });
  await a.post(`/records/leads/${id}/cadence`, { cadenceId: c.id }); await a.fails(400, 'POST', `/records/leads/${id}/cadence`, { cadenceId: c.id });
  db.run("UPDATE cadence_enrollments SET next_at = '2000-01-01T00:00:00.000Z'"); await scheduler.tick();
  assert.equal((await a.list('tasks', [rule('name', 'is', 'Research Cadence')])).length, 1);
  assert.equal((await a.list('calls', [rule('name', 'is', 'Call Cadence')])).length, 0);
  assert.equal((await a.get(`/records/leads/${id}`)).cadences[0].step, 1);
  await a.post(`/leads/${id}/convert`, {});
  assert.equal((await a.get(`/cadences/${c.id}/people`))[0].status, 'stopped');
  const two = await a.add('leads', { last_name: 'Second' });
  await a.post('/records/leads/bulk', { action: 'enrol', select: { ids: [two] }, targetId: c.id });
  for (let i = 0; i < 3; i++) { db.run("UPDATE cadence_enrollments SET next_at = '2000-01-01T00:00:00.000Z' WHERE status = 'active'"); await scheduler.tick(); }
  assert.equal((await a.get(`/cadences/${c.id}/people`)).find((p: any) => p.recordId === two).status, 'finished');
});

test('buttons: people can make their own, but not with powers they lack', async () => {
  const m = await sam.post('/macros', { module: 'leads', name: 'Nurture', actions: [{ type: 'update_field', field: 'status', value: 'Nurturing' }, { type: 'create_task', subject: 'Check in', dueInDays: 30 }] });
  const id = await sam.add('leads', { last_name: 'Button' }), other = await kim.add('leads', { last_name: 'Kim’s' });
  assert.equal((await sam.post(`/records/leads/${id}/macro/${m.id}`)).done.length, 2);
  assert.equal((await sam.rec('leads', id)).status, 'Nurturing');
  await kim.fails(404, 'POST', `/records/leads/${other}/macro/${m.id}`);
  await sam.fails(403, 'POST', '/macros', { module: 'leads', name: 'x', actions: [{ type: 'webhook', url: 'http://example.com' }] });
  await sam.fails(403, 'POST', '/macros', { module: 'leads', name: 'x', shared: true, actions: [{ type: 'add_note', body: 'x' }] });
  await sam.fails(400, 'POST', '/macros', { module: 'leads', name: 'x', kind: 'link', url: 'javascript:alert(1)' });
  const s = await a.post('/macros', { module: 'leads', name: 'Shared', shared: true, actions: [{ type: 'assign', to: `user:${kim.id}` }] });
  await sam.post(`/records/leads/${id}/macro/${s.id}`); assert.equal((await a.rec('leads', id)).owner_id, kim.id);
});

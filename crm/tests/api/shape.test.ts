/** Changing the CRM while it is in use: names of choices and stages, required fields, rules, and numbers on documents. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import zlib from 'node:zlib';
import { all, colleague, day, drainJobs, finish, PASSWORD, rule, setup, type Client } from '../helper.ts';

let a: Client;
before(async () => { a = await setup(); });
after(finish);
const field = async (m: string, k: string) => (await a.get('/boot')).modules.find((x: any) => x.key === m).fields.find((f: any) => f.key === k);

test('renaming choices, even swapping two, keeps records and everything that mentions them', async () => {
  const f = await a.post('/setup/modules/accounts/fields', { label: 'Tier', type: 'picklist', options: { options: [{ value: 'A' }, { value: 'B' }, { value: 'C' }] } }), k = f.key ?? 'cf_tier';
  const g = await a.post('/setup/modules/accounts/fields', { label: 'Services', type: 'multipicklist', options: { options: [{ value: 'A' }, { value: 'B' }] } }), gk = g.key ?? 'cf_services';
  const id = await a.add('accounts', { name: 'Alpha', [k]: 'A', [gk]: ['A', 'B'] }), id2 = await a.add('accounts', { name: 'Beta', [k]: 'B' });
  const v = await a.post('/views/accounts', { name: 'Tier A', filter: all(rule(k, 'any', ['A']), rule('name', 'is', 'A')), columns: ['name', k] });
  const over = await a.post('/views/deals', { name: 'Deals of tier A', filter: all(rule(`account_id.${k}`, 'any', ['A'])), columns: ['name'] });
  await a.post('/automation/workflows', { name: 'Tier', active: true, module: 'accounts', trigger: { on: 'create' }, branches: [{ when: 'match', filter: all(rule(k, 'any', ['A'])), actions: [{ type: 'create_task', subject: 'Call', dueInDays: 1 }] }] });
  const opts = [{ value: 'B', was: 'A' }, { value: 'A', was: 'B' }, { value: 'Gold', was: 'C' }];
  await a.patch(`/setup/modules/accounts/fields/${k}`, { options: { options: opts } });
  assert.equal((await a.rec('accounts', id))[k], 'B'); assert.equal((await a.rec('accounts', id2))[k], 'A');
  assert.deepEqual((await a.rec('accounts', id))[gk], ['A', 'B'], 'another field with the same choice stays as it is');
  assert.deepEqual((await field('accounts', k)).options.options.map((o: any) => o.value), ['B', 'A', 'Gold']);
  const view = (await a.get('/views/accounts')).find((x: any) => x.id === v.id); assert.deepEqual(view.filter.rules.map((r: any) => r.value), [['B'], 'A']);
  assert.deepEqual((await a.get('/views/deals')).find((x: any) => x.id === over.id).filter.rules[0].value, ['B']);
  const n = await a.add('accounts', { name: 'Gamma', [k]: 'B' }); await drainJobs();
  assert.equal((await a.list('tasks', [])).filter((t: any) => t.related?.id === n || t.related_id === n).length, 1, 'the workflow follows the new name');
  await a.patch(`/setup/modules/accounts/fields/${gk}`, { options: { options: [{ value: 'Repair', was: 'A' }, { value: 'B' }] } });
  assert.deepEqual((await a.rec('accounts', id))[gk], ['Repair', 'B']);
  await a.fails(400, 'PATCH', `/setup/modules/accounts/fields/${k}`, { options: { options: [{ value: 'X' }, { value: 'x' }] } });
});

test('stages can be renamed, swapped, removed with their deals moved, and never leave a deal nowhere', async () => {
  const p = (await a.get('/setup/pipelines'))[0], id = await a.add('deals', { name: 'D', amount: 100, close_date: '2030-01-01', stage: p.stages[0].name }), id2 = await a.add('deals', { name: 'E', amount: 100, close_date: '2030-01-01', stage: p.stages[1].name });
  const clean = p.stages.map(({ name, probability, kind, color, forecast }: any) => ({ name, probability, kind, color, forecast, was: name }));
  const swapped = clean.map((s: any, i: number) => (i === 0 ? { ...s, name: clean[1].name } : i === 1 ? { ...s, name: clean[0].name } : s));
  await a.put(`/setup/pipelines/${p.id}`, { name: p.name, stages: swapped });
  assert.equal((await a.rec('deals', id)).stage, clean[1].name); assert.equal((await a.rec('deals', id2)).stage, clean[0].name);
  const without = swapped.slice(1).map((s: any) => ({ ...s, was: s.name }));
  const e = await a.fails(400, 'PUT', `/setup/pipelines/${p.id}`, { name: p.name, stages: without }); assert.match(e.error, /1 deals? (is|are) in/);
  await a.put(`/setup/pipelines/${p.id}`, { name: 'New business', stages: without, move: { [swapped[0].name]: without[0].name } });
  const d = await a.rec('deals', id); assert.equal(d.stage, without[0].name); assert.equal(d.pipeline, 'New business'); assert.equal(d.probability, without[0].probability);
  await a.fails(400, 'PUT', `/setup/pipelines/${p.id}`, { name: 'New business', stages: without.filter((s: any) => s.kind !== 'won') });
});

test('rules made in settings hold everywhere: form, import and API', async () => {
  await a.post('/setup/modules/deals/validation', { name: 'No tiny deals', cond: all(rule('amount', 'lt', 10)), message: 'Deals start at 10', field: 'amount' });
  const e = await a.fails(400, 'POST', '/records/deals', { values: { name: 'Tiny', amount: 5, close_date: '2030-01-01' } }); assert.deepEqual(e.fields, { amount: 'Deals start at 10' });
  await a.post('/setup/modules/deals/locks', { name: 'Won is final', cond: all(rule('stage', 'any', ['Won'])) });
  const id = await a.add('deals', { name: 'Fine', amount: 50, close_date: '2030-01-01' }); await a.edit('deals', id, { stage: 'Won' });
  await a.edit('deals', id, { amount: 51 }); // administrators may
  const sam = await colleague(a, 'Sam Seller'), own = await sam.add('deals', { name: 'Mine', amount: 50, close_date: '2030-01-01' }); await sam.edit('deals', own, { stage: 'Won' });
  assert.match((await sam.fails(403, 'PATCH', `/records/deals/${own}`, { values: { amount: 52 } })).error, /locked/i);
  const f = await a.post('/setup/modules/contacts/fields', { label: 'Member number', type: 'text', required: false, unique: true }), k = f.key ?? 'cf_member_number';
  await a.add('contacts', { last_name: 'One', [k]: '17' }); assert.ok((await a.fails(400, 'POST', '/records/contacts', { values: { last_name: 'Two', [k]: '17' } })).fields[k]);
  const x = await a.add('contacts', { last_name: 'Three', [k]: '18' }); await a.del(`/records/contacts/${x}`); await a.add('contacts', { last_name: 'Four', [k]: '18' });
});

test('terms and the way to pay appear on what the customer gets', async () => {
  const org = await a.get('/admin/settings/org'); await a.put('/admin/settings/org', { ...org, terms: 'Goods stay ours until paid.' });
  await a.put('/admin/settings/payments', { url: 'https://pay.example.com/?ref={number}&sum={amount}' });
  for (const url of ['javascript:alert(1)', 'http://pay.example.com', 'https://pay.example.com/{total}']) await a.fails(400, 'PUT', '/admin/settings/payments', { url });
  const c = await a.add('contacts', { last_name: 'Payer', email: 'payer@example.com' }), inv = await a.add('invoices', { name: 'June', contact_id: c, invoice_date: day(), status: 'Sent' }, { lineItems: [{ product_name: 'Bench', quantity: 1, unit_price: 100, discount: 0, discount_type: 'percent', tax_rate: 20 }] });
  const { url } = await a.post(`/records/invoices/${inv}/link`), html = await (await a.raw('GET', new URL(url).pathname)).text();
  assert.match(html, /https:\/\/pay\.example\.com\/\?ref=[^"&]+&amp;sum=120\.00/); assert.match(html, /Goods stay ours until paid/);
});

test('notes written on a lead are found on its deal, contact and company', async () => {
  const id = await a.add('leads', { last_name: 'Reed', company: 'Reed Ltd', email: 'reed@reed.example' }); await a.post(`/records/leads/${id}/notes`, { body: 'Prefers mornings' });
  const r = await a.post(`/leads/${id}/convert`, { createDeal: true, deal: { name: 'Reed deal', amount: 900, close_date: '2030-01-01' } });
  for (const [m, i] of [['deals', r.dealId ?? r.deal_id ?? r.deal?.id], ['contacts', r.contactId ?? r.contact?.id], ['accounts', r.accountId ?? r.account?.id]]) assert.match(JSON.stringify(await a.get(`/records/${m}/${i}/timeline`)), /Prefers mornings/, `on ${m}`);
});

test('own values are filled in everywhere and keep their name when relabelled', async () => {
  await a.put('/admin/settings/values', { list: [{ label: 'Opening hours', value: 'Mon–Fri, 9 to 5' }, { label: 'Übergabe', value: 'x' }] });
  let v = (await a.get('/admin/settings/values')).list; assert.deepEqual(v.map((x: any) => x.key), ['opening_hours', 'ubergabe']);
  await a.put('/admin/settings/values', { list: [{ ...v[0], label: 'Hours', value: 'Always' }, { label: 'opening hours', value: 'new' }] });
  v = (await a.get('/admin/settings/values')).list; assert.deepEqual(v.map((x: any) => x.key), ['opening_hours', 'opening_hours_2']);
  await a.fails(400, 'PUT', '/admin/settings/values', { list: [{ label: 'A', value: '' }, { label: 'a', value: '' }] });
  await a.post('/automation/workflows', { name: 'Hours', active: true, module: 'calls', trigger: { on: 'create' }, branches: [{ when: 'all', actions: [{ type: 'create_task', subject: 'We are open: {{our.opening_hours}}', dueInDays: 1 }] }] });
  await a.add('calls', { name: 'Hello', start_at: new Date().toISOString() }); await drainJobs();
  assert.ok((await a.names('tasks')).includes('We are open: Always')); assert.deepEqual((await a.get('/boot')).ownValues[0], { key: 'opening_hours', label: 'Hours' });
});

test('everything can be taken away as spreadsheets', async () => {
  await a.fails(400, 'POST', '/admin/export-all', { password: 'wrong' });
  const r = await a.raw('POST', '/api/admin/export-all', { password: PASSWORD }); assert.equal(r.status, 200);
  const tar = zlib.gunzipSync(Buffer.from(await r.arrayBuffer())), files: Record<string, string> = {};
  for (let i = 0; i + 512 <= tar.length && tar[i];) { const name = tar.toString('latin1', i, i + 100).replace(/\0.*$/s, ''), size = parseInt(tar.toString('latin1', i + 124, i + 135), 8); files[name] = tar.toString('utf8', i + 512, i + 512 + size); i += 512 + Math.ceil(size / 512) * 512; }
  for (const n of ['Leads.csv', 'Companies.csv', 'Deals.csv', 'Invoices.csv', 'Notes.csv', 'Product lines.csv', 'Emails.csv']) assert.ok(files[n], `${n} in ${Object.keys(files)}`);
  assert.match(files['Notes.csv'], /Prefers mornings/); assert.match(files['Product lines.csv'], /Bench/); assert.match(files['Companies.csv'], /Alpha/);
});

test('emails from a website form fill in the fields', async () => {
  const { fieldsFromText } = await import('../../server/mail/fields.ts'), { systemCtx } = await import('../../server/core/access.ts'), read = (t: string, m = 'leads') => fieldsFromText(systemCtx(), m, t);
  assert.deepEqual(read('New enquiry\n\nName: Jane van Dijk\nE-mail: Jane@Dijk.example\n*Phone:* +31 20 555 0100\nCompany: Dijk BV\nLead status: nonsense\nMessage: Please call me.\nBest after five.\n-- \nSent from the website: www.site.example'),
    { first_name: 'Jane van', last_name: 'Dijk', email: 'jane@dijk.example', phone: '+31 20 555 0100', company: 'Dijk BV', description: 'Please call me.\nBest after five.' });
  assert.equal(read('Dear team,\nI have one question: when do you open?\nKind regards'), null);
  assert.equal(read('Re: your email\nDate: tomorrow'), null);
});

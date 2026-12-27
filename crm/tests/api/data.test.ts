/** Import, export, duplicates, documents, backup and restore. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { all, Client, colleague, dataDir, day, db, drainJobs, finish, PASSWORD, rule, setup } from '../helper.ts';

let a: Client;
before(async () => { a = await setup(); });
after(finish);
const file = (text: string | Buffer, name: string, extra: Record<string, string> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries(extra)) f.append(k, v); f.append('file', new Blob([text as any]), name); return f; };
async function imp(c: Client, module: string, csv: string | Buffer, name: string, o: any = {}): Promise<any> {
  const u = await c.post(`/import/${module}/upload`, file(csv, name));
  const { mapping, ...rest } = o;
  const { id } = await c.post(`/import/${module}/start`, { key: u.key, mapping: mapping ?? u.mapping, mode: 'create', ...rest });
  await drainJobs();
  return { ...(await c.get(`/imports/${id}`)), upload: u };
}

test('CSV import: guesses columns, splits names, creates companies, reports bad rows, can be undone', async () => {
  const csv = '\ufeffFull Name;E-mail;Phone Number;Company;Birthday\r\nAda Lovelace;ada@calc.example;"+44 1";Analytical Engines;10.12.1815\r\n"van Beethoven, Ludwig";ludwig@music.example;+49 228 2;Analytical Engines;17.12.1770\r\nNo Mail;broken-mail;030 333;;\r\n;;;;\r\n';
  const r = await imp(a, 'contacts', csv, 'people.csv', { dateOrder: 'dmy' });
  assert.equal(r.created, 2, JSON.stringify(r)); assert.equal(r.failed, 1); assert.equal(r.errors[0].row, 4);
  const [x] = await a.list('contacts', [rule('email', 'is', 'ada@calc.example')], { columns: ['name', 'birthday', 'account_id', 'first_name'] });
  assert.equal(x.first_name, 'Ada'); assert.equal(x.birthday, '1815-12-10'); assert.equal(x._refs.account_id, 'Analytical Engines');
  assert.equal((await a.list('accounts')).length, 1);
  assert.match(await (await a.raw('GET', `/api/imports/${r.id}/errors.csv`)).text(), /4/);
  await a.post(`/imports/${r.id}/undo`);
  assert.equal((await a.list('contacts')).length, 0);
});

test('import can update, skip or add-and-update existing records', async () => {
  await a.add('accounts', { name: 'Known', phone: '11111' });
  const csv = 'Name,Phone\nKnown,22222\nNew one,33333\n';
  assert.equal((await imp(a, 'accounts', csv, 'a.csv', { mode: 'skip', matchBy: 'name' })).skipped, 1);
  assert.equal((await a.list('accounts', [rule('name', 'is', 'Known')], { columns: ['name', 'phone'] }))[0].phone, '11111');
  assert.equal((await imp(a, 'accounts', csv.replace('New one', 'Newer'), 'a.csv', { mode: 'update', matchBy: 'name' })).updated, 1);
  assert.equal((await a.list('accounts', [rule('name', 'is', 'Newer')])).length, 0);
  const r = await imp(a, 'accounts', csv.replace(',22222', ',99999').replace('New one', 'Newest'), 'a.csv', { mode: 'upsert', matchBy: 'name' });
  assert.equal(r.updated, 1); assert.equal(r.created, 1);
  assert.equal((await a.list('accounts', [rule('name', 'is', 'Known')], { columns: ['name', 'phone'] }))[0].phone, '99999');
});

test('Excel export comes back in through import without loss', async () => {
  for (let i = 0; i < 3; i++) await a.add('deals', { name: `Trip ${i}`, amount: 1234.5 + i, close_date: day(i), stage: 'Negotiation' });
  const x = Buffer.from(await (await a.raw('POST', '/api/export/deals', { format: 'xlsx', columns: ['name', 'amount', 'close_date', 'stage', 'owner_id'] })).arrayBuffer());
  assert.equal(x.subarray(0, 2).toString(), 'PK');
  for (const d of await a.list('deals')) await a.del(`/records/deals/${d.id}`);
  const r = await imp(a, 'deals', x, 'deals.xlsx');
  assert.equal(r.created, 3, JSON.stringify(r.errors));
  const rows = await a.list('deals', [], { sort: [{ field: 'name', dir: 'asc' }], columns: ['name', 'amount', 'close_date', 'stage'] });
  assert.deepEqual(rows.map((d) => [d.name, d.amount, d.close_date, d.stage]), [0, 1, 2].map((i) => [`Trip ${i}`, 1234.5 + i, day(i), 'Negotiation']));
  const csv = await (await a.raw('POST', '/api/export/deals', { format: 'csv', query: { filter: all(rule('name', 'is', 'Trip 1')) } })).text();
  assert.equal(csv.trim().split('\r\n').length, 2);
  assert.equal((await a.raw('GET', '/api/import/deals/template')).status, 200);
});

test('damaged and strange files are refused politely', async () => {
  await a.fails(400, 'POST', '/import/contacts/upload', file('', 'empty.csv'));
  await a.fails(400, 'POST', '/import/contacts/upload', file('PK\u0003\u0004 this is no workbook', 'x.xlsx'));
  await a.fails(404, 'POST', '/import/contacts/start', { key: '../../secret.key', mapping: { 0: 'email' }, mode: 'create' });
  const u = await a.post('/import/contacts/upload', file('Email\na@b.example\n', 'x.csv'));
  await a.fails(400, 'POST', '/import/contacts/start', { key: u.key, mapping: { 0: 'created_by' }, mode: 'create' });
  await a.fails(400, 'POST', '/import/contacts/start', { key: u.key, mapping: {}, mode: 'create' });
  const kim = await colleague(a, 'Kim Lee', { profile: 'Manager' });
  await kim.fails(404, 'POST', '/import/contacts/start', { key: u.key, mapping: { 0: 'email' }, mode: 'create' });
});

test('a 5,000 row import finishes quickly', async () => {
  const csv = 'Last name,Email,Company\n' + Array.from({ length: 5000 }, (_, i) => `Person ${i},p${i}@bulk.example,Bulk ${i % 50}`).join('\n');
  const t = Date.now(), r = await imp(a, 'leads', csv, 'big.csv');
  assert.equal(r.created, 5000); assert.ok(Date.now() - t < 20000, `${Date.now() - t} ms`);
});

test('duplicates are found and merged without losing anything', async () => {
  const acc = await a.add('accounts', { name: 'Merge Co' });
  const x = await a.add('contacts', { first_name: 'Dupe', last_name: 'One', email: 'dupe@x.example' }), y = await a.add('contacts', { first_name: 'Dupe', last_name: 'One', email: 'dupe@x.example', phone: '99999', account_id: acc }, { tags: ['Keep'] });
  await a.post(`/records/contacts/${y}/notes`, { body: 'Important' });
  const deal = await a.add('deals', { name: 'Linked', close_date: day(1), contact_id: y });
  const d = await a.get('/duplicates/contacts?by=email');
  const g = d.groups.find((q: any) => JSON.stringify(q).includes('dupe@x.example')); assert.ok(g, JSON.stringify(d).slice(0, 300));
  await a.post('/duplicates/contacts/merge', { master: x, others: [y], values: { last_name: 'Merged' } });
  const r = await a.rec('contacts', x);
  assert.equal(r.name, 'Dupe Merged'); assert.equal(r.phone, '99999'); assert.equal(r.account_id, acc); assert.deepEqual(r.tags.map((t: any) => t.name), ['Keep']);
  assert.equal((await a.rec('deals', deal)).contact_id, x);
  assert.ok((await a.get(`/records/contacts/${x}/timeline`)).items.some((i: any) => i.body === 'Important'));
  await a.fails(404, 'GET', `/records/contacts/${y}`);
  await a.fails(400, 'POST', '/duplicates/contacts/merge', { master: x, others: [x] });
});

test('shared documents keep their versions', async () => {
  const l = await a.get('/library'), folder = l.folders[0].id;
  const { ids } = await a.post(`/library/upload?folder=${folder}`, file('v1', 'Price list.txt'));
  assert.equal((await a.post(`/library/documents/${ids[0]}/version`, file('v2', 'Price list.txt'))).version, 2);
  assert.equal(await (await a.raw('GET', `/api/library/documents/${ids[0]}/file`)).text(), 'v2');
  assert.equal(await (await a.raw('GET', `/api/library/documents/${ids[0]}/file?version=1`)).text(), 'v1');
  await a.put(`/library/documents/${ids[0]}`, { name: 'Prices.txt', folderId: folder });
  assert.equal((await a.get('/library?q=Prices')).documents.length, 1);
  const priv = await a.post('/library/folders', { name: 'Private', shared: false });
  const k = await colleague(a, 'Lee Reader'); assert.ok(!(await k.get('/library')).folders.some((f: any) => f.id === priv.id)); await k.fails(404, 'GET', `/library?folder=${priv.id}`);
  await k.fails(403, 'DELETE', `/library/documents/${ids[0]}`);
  await a.fails(400, 'DELETE', `/library/folders/${folder}`);
  await a.del(`/library/documents/${ids[0]}`);
});

test('backup, download with passphrase, upload and restore bring everything back', async () => {
  const id = await a.add('accounts', { name: 'Before backup' });
  await a.post(`/records/accounts/${id}/files`, file('precious', 'doc.txt'));
  const secret = 'top-secret-token'; const { setSecret, getSecret } = await import('../../server/core/settings.ts'); setSecret('smtp', { pass: secret } as any);
  const b = await a.post('/admin/backups');
  await a.fails(400, 'POST', `/admin/backups/${b.id}/download`, { password: 'wrong' });
  const enc = Buffer.from(await (await a.raw('POST', `/api/admin/backups/${b.id}/download`, { password: PASSWORD, passphrase: 'open sesame' })).arrayBuffer());
  assert.ok(!enc.includes('SQLite format')); const plain = Buffer.from(await (await a.raw('POST', `/api/admin/backups/${b.id}/download`, { password: PASSWORD })).arrayBuffer()); assert.equal(plain[0], 0x1f);
  await a.edit('accounts', id, { name: 'Changed later' }); await a.add('accounts', { name: 'Added later' });
  for (const f of fs.readdirSync(`${dataDir}/files`)) fs.rmSync(`${dataDir}/files/${f}`, { recursive: true, force: true });
  await a.del(`/admin/backups/${b.id}`);
  await a.fails(400, 'POST', '/admin/backups/upload', file(enc, 'x.hbk', { passphrase: 'wrong' }));
  await a.fails(400, 'POST', '/admin/backups/upload', file('garbage', 'x.tar.gz'));
  const up = await a.post('/admin/backups/upload', file(enc, 'x.hbk', { passphrase: 'open sesame' }));
  await a.fails(400, 'POST', `/admin/backups/${up.id}/restore`, { password: 'nope' });
  const r = await a.post(`/admin/backups/${up.id}/restore`, { password: PASSWORD });
  assert.ok(r.safety, 'a safety copy is made first');
  const c = new Client(); await c.post('/login', { email: 'ada@example.com', password: PASSWORD });
  assert.equal((await c.rec('accounts', id)).name, 'Before backup');
  assert.equal((await c.list('accounts', [rule('name', 'is', 'Added later')])).length, 0);
  const f = (await c.get(`/records/accounts/${id}/timeline?kind=file`)).items[0]; assert.equal(await (await c.raw('GET', `/api/files/${f.fileId}`)).text(), 'precious');
  assert.equal((getSecret('smtp') as any).pass, secret);
  assert.equal(db.value('PRAGMA integrity_check'), 'ok');
  a = c;
});

test('sample data can be added and removed without touching real records', async () => {
  const n = (await a.list('accounts')).length;
  await a.post('/admin/sample'); assert.ok((await a.list('accounts')).length > n);
  await a.del('/admin/sample'); assert.equal((await a.list('accounts')).length, n);
});

test('the API describes itself', async () => {
  const d = await a.get('/openapi.json'); assert.equal(d.openapi, '3.1.0'); assert.ok(d.paths['/records/deals/{id}'].patch); assert.ok(d.components.schemas.deals.properties.amount);
});

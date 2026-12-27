import assert from 'node:assert/strict';
import fs from 'node:fs';
import { colleague, PASSWORD, setup } from '../helper.ts';
import { expected, person, step } from './browser.ts';

const admin = await setup();
await colleague(admin, 'Ben Seller');
const p = await person();
const bytes = (s: string, name = 'people.csv') => ({ name, mimeType: 'text/csv', buffer: Buffer.from(s) });

step('import contacts from a CSV: columns are recognised, one row is refused, the rest is added', async () => {
  await p.visit('/m/contacts/import');
  await p.getByLabel('Spreadsheet').setInputFiles(bytes('First Name,Surname,E-mail,Company,Birthday\nAnna,Berg,anna@berg.example,Berg AG,03/02/1980\nCarl,Dorn,carl@dorn.example,Dorn GmbH,14/05/1975\nEve,,not-an-email,Eco,\nFinn,Gross,finn@gross.example,Berg AG,\n'));
  await p.sees('Check columns'); await p.press('Next');
  await p.sees('How should we bring them in?');
  await p.press(/^(Import|Start|Bring).*/);
  await p.sees(/3 added|added 3|3 new/i);
  await p.sees('Rows with problems'); await p.sees('Email: Enter a valid email address');
  const c = await admin.list('contacts', [], { columns: ['name', 'account_id', 'birthday'] });
  assert.deepEqual(c.map((x: any) => x.name).sort(), ['Anna Berg', 'Carl Dorn', 'Finn Gross']);
  assert.equal((await admin.list('accounts')).length, 2);
});

step('undo the import', async () => {
  await p.press('Undo this import'); await p.save(/^Undo/); await p.sees('Undone');
  assert.equal((await admin.list('contacts')).length, 0);
});

const ids: number[] = [];
step('filter, sort, save the view, and find it again', async () => {
  for (const [n, s, r] of [['Alpha', 'New', 'Hot'], ['Beta', 'Contacted', 'Cold'], ['Gamma', 'New', 'Hot'], ['Delta', 'New', 'Cold']]) ids.push(await admin.add('leads', { last_name: n, status: s, rating: r, company: n + ' Ltd', email: `${n.toLowerCase()}@example.com` }));
  await p.visit('/m/leads');
  await p.press('Filter');
  await p.locator('.toolbar ~ div').getByRole('combobox', { name: /value/i }).or(p.locator('.toolbar ~ div .fake-input')).last().click();
  await p.getByRole('option', { name: 'New', exact: true }).click(); await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.querySelectorAll('.tbl tbody tr').length === 3);
  await p.press('Full name', { nth: 0 });
  await p.settle();
  assert.match(await p.locator('.tbl tbody tr').first().innerText(), /Alpha/);
  await p.press('Save as new'); await p.fill('Name', 'Fresh ones'); await p.save();
  await p.visit('/m/deals'); await p.visit('/m/leads');
  await p.press(/^All leads/); await p.entry('Fresh ones'); await p.settle();
  assert.equal(await p.locator('.tbl tbody tr').count(), 3);
});

step('tick several: change a field, tag, assign, delete, and get them back', async () => {
  const pick = async () => { await p.getByLabel('Select all on this page').click(); };
  await pick();
  await p.press('Change a field'); await p.choose('Field', 'Rating'); await p.choose(/^New value|^Rating/, 'Warm'); await p.save('Change');
  await p.settle(); await p.waitForTimeout(500);
  assert.equal((await admin.list('leads', [{ field: 'rating', op: 'any', value: ['Warm'] }])).length, 3);
  if (!(await p.getByRole('button', { name: 'Assign' }).count())) await pick();
  await p.press('Assign'); await p.choose('New owner', 'Ben Seller'); await p.save(/^(Assign|Change|Save)/);
  await p.settle(); await p.waitForTimeout(500);
  assert.equal((await admin.list('leads', [{ field: 'owner_id', op: 'any', value: [2] }])).length, 3);
  if (!(await p.getByRole('region', { name: 'Selected records' }).count())) await pick();
  await p.getByRole('region', { name: 'Selected records' }).getByRole('button', { name: 'More' }).click();
  await p.press('Delete'); await p.save(/^(Delete|Move).*/);
  await p.settle(); await p.waitForTimeout(500);
  assert.equal((await admin.list('leads')).length, 1);
  await p.visit('/settings/bin');
  await p.sees(/Alpha/);
  await p.press('Restore', { nth: 0 }); await p.settle(); await p.waitForTimeout(300);
  assert.equal((await admin.list('leads')).length, 2);
});

step('export to Excel and CSV', async () => {
  await p.visit('/m/leads');
  for (const [entry, sign] of [['Export to Excel', 'PK'], ['Export everything to CSV', 'Full name']] as const) {
    await p.locator('.page-head').getByRole('button', { name: 'More', exact: true }).click();
    const [d] = await Promise.all([p.waitForEvent('download'), p.press(entry)]);
    const text = fs.readFileSync(await d.path()).toString('latin1');
    assert.ok(text.slice(0, 400).includes(sign), `${entry} gives ${d.suggestedFilename()}`);
  }
});

step('find and merge duplicates', async () => {
  const a = await admin.add('contacts', { first_name: 'Kim', last_name: 'Lee', email: 'kim@lee.example', phone: '111' }), b = await admin.add('contacts', { first_name: 'Kimberly', last_name: 'Lee', email: 'kim@lee.example', title: 'Buyer' }, { force: true, allowDuplicate: true });
  await p.visit('/m/contacts/duplicates');
  await p.sees('kim@lee.example');
  await p.press(/^(Merge|Compare|Look).*/); await p.save(/^Merge.*/);
  await p.settle();
  const left = await admin.list('contacts', [], { columns: ['name', 'phone', 'title'] });
  assert.equal(left.length, 1); assert.equal(left[0].phone, '111'); assert.equal(left[0].title, 'Buyer');
  assert.ok([a, b].includes(left[0].id));
});

expected.push(/401 /);
step('back up, change something, restore: the change is gone', async () => {
  await p.visit('/settings/backups');
  await p.press(/^Back up now|^Make a backup.*/); await p.settle();
  await p.sees(/just now|today|\d{1,2}:\d{2}/i);
  await admin.add('leads', { last_name: 'After the backup' });
  await p.press(/Restore/, { nth: 0 });
  const d = p.locator('dialog[open]');
  if (await d.getByLabel(/password|type/i).count()) await d.getByLabel(/password|type/i).first().fill(PASSWORD);
  await p.press(/^Restore.*/);
  await p.getByRole('heading', { name: 'Sign in', exact: true }).waitFor();
  await p.fill('Email', 'ada@example.com'); await p.fill('Password', PASSWORD); await p.press('Sign in');
  await p.sees(/^Good /);
  await p.visit('/m/leads');
  const names = await p.locator('.tbl tbody tr td.first').allInnerTexts();
  assert.ok(!names.includes('After the backup')); assert.ok(names.length);
});

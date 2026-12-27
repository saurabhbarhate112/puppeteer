import assert from 'node:assert/strict';
import { setup } from '../helper.ts';
import { person, step } from './browser.ts';

const admin = await setup();
const p = await person();
const rec = async (module: string, name: string) => (await admin.list(module, [{ field: 'name', op: 'is', value: name }]))[0];

step('add a lead: what is missing is marked, then it is saved', async () => {
  await p.visit('/m/leads');
  await p.press('Add your first lead');
  await p.press('Save');
  await p.sees(/Last name.*needed/); await p.settle();
  await p.fill('First name', 'Mara'); await p.fill('Last name', 'Lindt'); await p.fill('Company', 'Lindt Bakery'); await p.fill('Email', 'mara@lindt.example'); await p.fill('Phone', '+49 30 1234567');
  await p.choose('Source', 'Referral'); await p.choose('Rating', 'Hot');
  await p.save();
  await p.sees('Mara Lindt');
  assert.equal(await p.value('Status'), 'New');
  assert.equal(await p.value('Company'), 'Lindt Bakery');
});

step('change one field in place, add a note, a task and a call', async () => {
  await p.locator('.kv').filter({ hasText: 'Status' }).first().hover();
  await p.press('Change Status');
  await p.getByRole('option', { name: 'Contacted', exact: true }).click();
  await p.settle();
  assert.equal((await rec('leads', 'Mara Lindt')).status, 'Contacted');
  await p.getByLabel('Note', { exact: true }).fill('Wants to move three shops to one system.');
  await p.press(/^(Add note|Save note|Save)$/);
  await p.sees('Wants to move three shops to one system.');
  await p.press('Task'); await p.fill('What needs to be done', 'Send price list'); await p.press('Add task');
  await p.sees('Send price list');
  await p.press('Log call'); await p.fill('What was said', 'Asked for a demo next week'); await p.press(/^(Save|Save call|Log call|Add call)$/, { nth: 1 }).catch(() => p.press(/^(Save|Save call|Add call)$/));
  await p.sees('Asked for a demo next week');
  await p.getByLabel(/^Mark as done/).first().click();
  await p.settle();
  assert.equal((await rec('tasks', 'Send price list')).status, 'Completed');
});

step('convert the lead: contact, company and deal are linked', async () => {
  await p.press('Convert');
  await p.fill('Deal name', 'Lindt, three shops'); await p.fill('Amount', '12000');
  await p.press('Convert'); await p.toast('Lead converted');
  await p.waitForURL(/\/m\/deals\/\d+/); await p.settle();
  assert.equal(await p.value('Company'), 'Lindt Bakery');
  assert.equal(await p.value('Main contact'), 'Mara Lindt');
  assert.match(await p.value('Amount'), /12,000/);
  await p.sees('Wants to move three shops to one system.');
});

step('move the deal along, by button and by dragging a card', async () => {
  await p.press('Needs analysis'); await p.toast('Moved to Needs analysis');
  await p.visit('/m/deals');
  await p.getByRole('radio', { name: 'Board' }).or(p.getByRole('button', { name: 'Board' })).first().click();
  const lanes = p.locator('.lane');
  await lanes.filter({ hasText: 'Needs analysis' }).getByText('Lindt, three shops').dragTo(lanes.filter({ hasText: 'Proposal sent' }).first());
  await lanes.filter({ hasText: 'Proposal sent' }).getByText('Lindt, three shops').waitFor();
  await p.settle();
  assert.equal((await rec('deals', 'Lindt, three shops')).stage, 'Proposal sent');
});

let quote = 0;
step('make a quote with two rows; totals are right', async () => {
  await admin.add('products', { name: 'Till system', unit_price: 900, tax_rate: 19, active: true });
  const d = await rec('deals', 'Lindt, three shops');
  await p.visit(`/m/deals/${d.id}`);
  await p.press('More actions'); await p.press('Create quote');
  await p.waitForURL(/\/m\/quotes\/\d+/); await p.settle();
  quote = Number(new URL(p.url()).pathname.split('/').pop());
  await p.press('Edit', { nth: 0 });
  if (!(await p.locator('dialog[open]').getByLabel('Product', { exact: true }).count())) await p.press('Add row');
  await p.choose('Product', 'Till system');
  await p.fill('Quantity', '3'); await p.fill('Discount', '10');
  await p.press('Add row');
  const row = p.locator('dialog[open]');
  await row.getByLabel('Product', { exact: true }).nth(1).click(); await p.getByRole('searchbox').last().fill('Training day'); await p.getByRole('option', { name: /Training day/ }).click();
  await row.getByLabel('Unit price').nth(1).fill('500'); await row.getByLabel('Tax', { exact: true }).nth(1).fill('19');
  await row.getByLabel('Tax', { exact: true }).nth(1).blur();
  // 3 × 900 − 10 % = 2430; + 500 = 2930; + 19 % = 3486.70
  await p.sees('€3,486.70');
  await p.save();
  assert.equal(Number((await admin.rec('quotes', quote)).total), 3486.7);
  await p.sees('€3,486.70');
});

step('the customer opens the link, looks at it and accepts; the CRM knows', async () => {
  await p.press('More actions'); await p.press('Link for the customer');
  const url = await p.locator('dialog[open] input').first().inputValue();
  await p.press('Done'); await p.closed();
  const c = await person({ signedIn: false });
  await c.goto(url);
  await c.sees('Till system'); await c.sees(/3,486\.70/);
  await c.getByLabel(/name/i).first().fill('Mara Lindt');
  await c.getByRole('button', { name: /^Accept/ }).click();
  await c.sees(/thank you|accepted/i);
  await p.reload(); await p.settle();
  assert.equal(await p.value('Status'), 'Accepted');
  await p.sees(/Accepted by Mara Lindt/);
});

step('invoice, part payment, rest, and the PDF opens', async () => {
  await p.press('Make invoice');
  await p.waitForURL(/\/m\/invoices\/\d+/); await p.settle();
  const id = Number(new URL(p.url()).pathname.split('/').pop());
  assert.equal(await p.value('Status'), 'Draft');
  await p.press('More actions'); await p.press('Mark as sent'); await p.settle();
  await p.press('Record payment'); await p.fill('Amount', '1000'); await p.save('Record');
  assert.equal(await p.value('Status'), 'Part paid');
  await p.press('Record payment');
  assert.equal(await p.locator('dialog[open]').getByLabel('Amount').inputValue(), '2486.7');
  await p.save('Record');
  assert.equal(await p.value('Status'), 'Paid');
  const pdf = await p.context().request.get(new URL(`/api/records/invoices/${id}/pdf`, p.url()).href);
  assert.equal(pdf.headers()['content-type'], 'application/pdf');
  assert.equal((await pdf.body()).subarray(0, 5).toString(), '%PDF-');
});

step('win the deal; home, forecast and dashboard show it', async () => {
  const d = await rec('deals', 'Lindt, three shops');
  await p.visit(`/m/deals/${d.id}`);
  await p.press('Won'); await p.toast(/^Won\./);
  await p.visit('/home'); await p.sees('€12,000');
  await p.visit('/forecast'); await p.sees('€12,000');
  await p.visit('/dashboards'); await p.sees('€12,000');
});

step('lose a deal with a reason, and undo', async () => {
  const id = await admin.add('deals', { name: 'Side deal', amount: 500, close_date: '2030-01-01', stage: 'Qualification' });
  await p.visit(`/m/deals/${id}`);
  await p.press('Lost');
  await p.choose('Why was it lost?', 'Price'); await p.save(/^(Mark as lost|Save|Lost)$/);
  await p.settle();
  assert.equal((await admin.rec('deals', id)).stage, 'Lost');
  await p.locator('.toasts').getByRole('button', { name: 'Undo' }).click(); await p.settle();
  assert.equal((await admin.rec('deals', id)).stage, 'Qualification');
});

step('calendar: add a meeting by clicking a time, open it, mark it held', async () => {
  await p.visit('/calendar');
  await p.press('New meeting'); await p.fill('Title', 'Shop visit'); await p.save();
  await p.sees(/Shop visit/);
  await p.getByText(/Shop visit/).first().click();
  await p.getByRole('button', { name: /done|held/i }).or(p.getByLabel(/done|held/i)).first().click(); await p.settle();
  assert.equal((await rec('meetings', 'Shop visit')).status, 'Held');
});

step('keyboard: search finds a company, Enter opens it', async () => {
  await p.keyboard.press('Control+k');
  await p.keyboard.type('lindt bak');
  await p.getByRole('option', { name: /Lindt Bakery/ }).first().waitFor();
  await p.keyboard.press('Enter');
  await p.waitForURL(/\/m\/(accounts|contacts|leads)\/\d+/); await p.sees('Lindt Bakery');
});

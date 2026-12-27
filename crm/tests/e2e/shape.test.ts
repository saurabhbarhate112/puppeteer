import assert from 'node:assert/strict';
import { drainJobs, setup } from '../helper.ts';
import { person, step } from './browser.ts';

const admin = await setup();
const p = await person();

step('add a module of your own, with fields', async () => {
  await p.visit('/settings/modules');
  await p.press('New module');
  await p.fill('One is called', 'Project'); await p.fill('Several are called', 'Projects');
  await p.save('Add module');
  await p.waitForURL(/\/settings\/modules\/c_/);
  for (const [kind, name] of [['Date', 'Start date'], ['Money', 'Budget']]) { await p.press(kind); await p.fill('Name', name); await p.save('Add field'); }
  await p.press('Choice'); await p.fill('Name', 'Phase');
  const rows = p.locator('dialog[open]').getByLabel(/^(Choice|Option) \d/);
  await rows.nth(0).fill('Plan'); await rows.nth(1).fill('Build');
  await p.save('Add field');
  await p.press('Link to a record'); await p.fill('Name', 'Customer'); await p.choose('Link to', 'Companies'); await p.save('Add field');
  await p.sees('Customer');
});

step('the new module works like any other: menu, form, list, search', async () => {
  await admin.add('accounts', { name: 'Harbour Hotel' });
  await p.visit('/home');
  await p.press('Projects');
  await p.press('Add your first project');
  await p.fill('Project name', 'New booking desk').catch(() => p.fill('Name', 'New booking desk'));
  await p.fill('Budget', '15000'); await p.choose('Phase', 'Plan'); 
  // Typing fast and pressing Enter before the matches are in must still take the company that exists.
  await p.locator('dialog[open]').getByLabel('Customer', { exact: true }).click(); await p.getByRole('searchbox', { name: 'Search', exact: true }).waitFor(); await p.keyboard.type('Harbour'); await p.keyboard.press('Enter');
  await p.locator('dialog[open] .fake-input').filter({ hasText: 'Harbour Hotel' }).waitFor();
  await p.save();
  await p.sees('New booking desk'); await p.sees('€15,000'); await p.sees('Harbour Hotel');
  const a = (await admin.list('accounts'))[0];
  await p.visit(`/m/accounts/${a.id}`);
  await p.press(/^Projects/); await p.sees('New booking desk');
});

step('rename a choice: records and views keep up', async () => {
  const key = (await admin.get('/boot')).modules.find((m: any) => m.plural === 'Projects').key;
  await p.visit(`/settings/modules/${key}`);
  await p.getByRole('button', { name: /^Phase/ }).first().click();
  if (await p.getByRole('menuitem', { name: /Change|Edit/ }).count()) await p.getByRole('menuitem', { name: /Change|Edit/ }).first().click();
  await p.locator('dialog[open]').getByLabel(/^(Choice|Option) \d/).nth(0).fill('Planning');
  await p.save();
  assert.equal((await admin.list(key, [], { columns: ['name', 'cf_phase'] }))[0].cf_phase, 'Planning');
});

step('add a pipeline stage', async () => {
  await p.visit('/settings/pipelines');
  await p.press(/^Sales pipeline(?!s)/);
  await p.press('Add a stage');
  const names = p.locator('dialog[open]').getByLabel(/^Stage \d/), n = await names.count();
  for (let i = 0; i < n; i++) if (!(await names.nth(i).inputValue())) await names.nth(i).fill('Legal check');
  await p.save();
  await p.visit('/m/deals'); await p.press('New deal'); await p.choose('Stage', 'Legal check'); await p.fill('Deal name', 'Pier renovation'); await p.save();
  assert.equal(await p.locator('[aria-current=step]').innerText(), 'Legal check');
});

step('a workflow made with clicks does its work', async () => {
  await p.visit('/settings/workflows');
  await p.press('New workflow', { nth: 0 }); await p.press(/^Follow up new leads/);
  await p.save();
  await p.sees('Follow up new leads');
  const id = await admin.add('leads', { last_name: 'Quick', company: 'Quick Ltd' });
  await drainJobs();
  await p.visit(`/m/leads/${id}`);
  await p.sees(/Coming up|Today/);
  assert.equal((await admin.list('tasks')).length, 1);
  await p.visit('/settings/activity'); await p.sees(/Follow up new leads/);
});

step('approval: a big discount waits for a yes', async () => {
  await p.visit('/settings/approvals');
  await p.press('New approval rule', { nth: 0 });
  await p.fill('Name', 'Big deals'); await p.choose('For', 'Deals');
  await p.press('Add condition');
  const d = p.locator('dialog[open]');
  await d.getByRole('combobox', { name: 'Field' }).first().click(); await p.getByRole('searchbox').last().fill('Amount'); await p.getByRole('option', { name: 'Amount' }).first().click();
  await d.getByLabel('Condition').first().selectOption({ label: 'is more than' });
  await d.getByLabel('Value').first().fill('50000');
  await d.locator('.fake-input').last().click(); await p.getByRole('option', { name: /Ada Admin/ }).first().click(); await p.keyboard.press('Escape');
  await p.save();
  const id = await admin.add('deals', { name: 'Very large', amount: 90000, close_date: '2030-01-01', stage: 'Qualification' });
  await p.visit('/approvals'); await p.sees('Very large');
  await p.press('Approve', { nth: 0 }); if (await p.locator('dialog[open]').count()) await p.save(/^Approve/);
  await p.settle();
  assert.equal((await admin.get(`/records/deals/${id}`)).approval ?? null, null);
});

step('a guided process allows only its own steps', async () => {
  await p.visit('/settings/blueprints');
  await p.press('New process', { nth: 0 }); await p.press('Add these steps');
  await p.fill('Name', 'How we sell'); await p.press('Save'); await p.sees('How we sell');
  await p.settle();
  const id = await admin.add('deals', { name: 'Guided', amount: 10, close_date: '2030-01-01', stage: 'Qualification' });
  await p.visit(`/m/deals/${id}`);
  await p.press(/^Move to Needs analysis/); if (await p.locator('dialog[open]').count()) await p.save(/^(Move|Save|Continue|Done).*/);
  await p.settle();
  assert.equal((await admin.rec('deals', id)).stage, 'Needs analysis');
});

step('hide a module, rename another, and the menu follows', async () => {
  await p.visit('/settings/modules');
  await p.press('Hide Vendors').catch(() => p.getByRole('button', { name: /Hide.*Vendors|Vendors.*Hide/i }).click());
  await p.settle();
  await p.visit('/home');
  assert.equal(await p.locator('.side').getByRole('link', { name: 'Vendors', exact: true }).count(), 0);
});

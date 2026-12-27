import assert from 'node:assert/strict';
import { setup } from '../helper.ts';
import { person, step } from './browser.ts';

const admin = await setup({ sample: true });
const p = await person();

step('build a report: group, number, chart, save, export', async () => {
  await p.visit('/reports');
  await p.press('New report'); 
  if (await p.locator('dialog[open]').count()) { await p.press(/^Deals/); } else await p.entry('Deals');
  await p.waitForURL(/\/reports\/new/); await p.settle();
  if (!(await p.getByText('Group by').count())) await p.press('Change');
  await p.press(/Add a group/); await p.locator('aside .fake-input').first().click();
  await p.getByRole('searchbox').last().fill('Stage'); await p.getByRole('option', { name: 'Stage' }).first().click();
  await p.settle();
  await p.sees('Negotiation');
  await p.press(/Add a number/); await p.locator('aside .fake-input').last().click(); await p.getByRole('searchbox').last().fill('Amount'); await p.getByRole('option', { name: 'Amount' }).first().click();
  await p.settle();
  await p.press('Save'); await p.fill('Name', 'Deals per stage'); await p.save();
  await p.waitForURL(/\/reports\/\d+/); await p.sees('Deals per stage');
  await p.getByRole('button', { name: 'Export' }).click();
  const [d] = await Promise.all([p.waitForEvent('download'), p.entry('Excel file')]);
  assert.match(d.suggestedFilename(), /\.xlsx$/);
  await p.visit('/reports'); await p.sees('Deals per stage');
});

step('every ready-made report opens and shows something sensible', async () => {
  const list = await admin.get('/reports');
  assert.ok(list.length > 20);
  for (const r of list) { await p.visit(`/reports/${r.id}`); await p.locator('main h1').filter({ hasText: r.name }).first().waitFor(); assert.equal(await p.getByText('This report cannot be shown').count(), 0, r.name); }
});

step('make a dashboard, add widgets, save, and see it full of numbers', async () => {
  await p.visit('/dashboards');
  await p.press('Choose another dashboard'); await p.entry('New dashboard');
  await p.fill('Name', 'My numbers'); await p.save(/^(Add|Save|Create|Make).*/);
  await p.settle();
  await p.press(/^Add( something)?$/, { nth: 0 });
  await p.locator('dialog[open]').getByRole('button').filter({ hasText: /Won/ }).first().click();
  await p.settle();
  if (await p.locator('dialog[open]').count()) await p.save(/^(Add|Done|Save|Close).*/);
  await p.press('Save'); await p.settle();
  await p.reload(); await p.settle();
  await p.sees('My numbers');
  assert.ok(await p.locator('main .card').count());
});

step('every dashboard and every period works', async () => {
  for (const d of await admin.get('/dashboards')) { await p.visit(`/dashboards/${d.id}`); assert.equal(await p.getByText(/cannot be shown|could not/i).count(), 0, d.name); }
  await p.getByLabel('Period', { exact: true }).first().selectOption({ index: 3 }); await p.settle();
});

step('forecast: set a target and see the progress', async () => {
  await p.visit('/forecast');
  await p.press('Set targets');
  const box = p.locator('dialog[open] input[inputmode=decimal]').first();
  await box.fill('200000'); await box.blur(); await p.save();
  await p.sees(/200,000|€200K/);
  await p.press('Quarter'); await p.settle();
});

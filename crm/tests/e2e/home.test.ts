/** The home page: one thing at a time, and what each button really does. */
import assert from 'node:assert/strict';
import { day, setup } from '../helper.ts';
import { person, step } from './browser.ts';

const admin = await setup();
const p = await person();
const all = (m: string) => admin.list(m, []), card = p.getByRole('region', { name: 'Next up' });
const task = async (name: string) => (await all('tasks')).find((t: any) => t.name === name);
let deal = 0;

step('an empty day says so and offers a task', async () => {
  await p.visit('/home');
  await card.getByText('Nothing waiting for you').waitFor();
  await card.getByRole('button', { name: 'Add a task' }).click(); await p.fill('Task', 'Water the plants'); await p.save(); await p.shot('home-first');
  await card.getByRole('heading', { name: 'Water the plants' }).waitFor(); await card.getByRole('button', { name: 'Mark as done' }).click(); await card.getByText('All done for today').waitFor();
});

step('the most pressing thing comes first, with what you need to know', async () => {
  const firm = await admin.add('accounts', { name: 'Willow Insurance' }), who = await admin.add('contacts', { first_name: 'Marta', last_name: 'Lindqvist', title: 'Director', account_id: firm, phone: '+31 20 555 0101', email: 'marta@willow.example' });
  deal = await admin.add('deals', { name: 'Willow training', amount: 15700, close_date: day(1), account_id: firm, contact_id: who });
  await admin.post(`/records/deals/${deal}/notes`, { body: 'She decides on her own.' });
  const related = { module: 'deals', id: deal };
  await admin.add('tasks', { name: 'Call Marta about the training', due_date: day(0), priority: 'High', related });
  await admin.add('tasks', { name: 'Send the price list', due_date: day(-2), related }); await admin.add('tasks', { name: 'Call Marta once more', due_date: day(0), related });
  await p.visit('/home');
  await card.getByRole('heading', { name: 'Call Marta about the training' }).waitFor();
  for (const t of ['Director at Willow Insurance', 'Tomorrow', '€15,700', 'She decides on her own.', 'Call Marta', 'Write instead']) await card.getByText(t).first().waitFor();
  await p.sees('1 of 4 done today'); await p.sees(/2 days late, Willow Insurance/); await p.shot('home');
});

step('"it went well" saves the call and finishes the task', async () => {
  await card.getByRole('button', { name: 'It went well' }).click(); await p.toast('Good. The call is saved.');
  await card.getByRole('heading', { name: 'Send the price list' }).waitFor(); await p.sees('2 of 4 done today');
  const c = (await all('calls'))[0]; assert.equal(c.name, 'Call with Marta Lindqvist'); assert.equal(c.outcome, 'Interested'); assert.equal(c.status, 'Completed'); assert.equal(c.related.id, deal);
  assert.equal((await task('Call Marta about the training')).status, 'Completed');
});

step('pick another one, "no answer" brings it back tomorrow', async () => {
  await p.getByRole('button', { name: /^Call Marta once more/ }).click(); await card.getByRole('heading', { name: 'Call Marta once more' }).waitFor();
  await card.getByRole('button', { name: 'No answer' }).click(); await p.toast('Saved. Try again tomorrow.');
  await card.getByRole('heading', { name: 'Send the price list' }).waitFor();
  const t = await task('Call Marta once more'); assert.equal(t.due_date, day(1)); assert.notEqual(t.status, 'Completed');
});

step('later, undo, and done', async () => {
  await card.getByRole('button', { name: 'Later' }).click(); await p.entry('Next week'); await p.toast(/^Moved to/);
  assert.equal((await task('Send the price list')).due_date, day(7));
  await p.locator('.toasts').getByRole('button', { name: 'Undo' }).last().click(); await card.getByRole('heading', { name: 'Send the price list' }).waitFor();
  assert.equal((await task('Send the price list')).due_date, day(-2));
  await card.getByRole('button', { name: 'Mark as done' }).click(); await card.getByText('All done for today').waitFor();
  assert.equal((await task('Send the price list')).status, 'Completed');
});

step('a deal past its date: write to the person, or plan it for later', async () => {
  await admin.add('deals', { name: 'Slipped away', amount: 900, close_date: day(-4), contact_id: (await all('contacts'))[0].id });
  await p.visit('/home'); await card.getByRole('heading', { name: 'Ask Marta for a new date' }).waitFor(); await card.getByText('4 days late').waitFor();
  await card.getByRole('button', { name: 'Write instead' }).click(); await p.sees('Connect your email first'); await p.keyboard.press('Escape'); await p.closed();
  await card.getByRole('button', { name: 'Later' }).click(); await p.entry('In 3 days'); await p.toast(/^Moved to/); await card.getByText('All done for today').waitFor();
  const t = await task('Ask Marta for a new date'); assert.equal(t.due_date, day(3)); assert.equal(t.related.id, (await all('deals')).find((d: any) => d.name === 'Slipped away').id);
});

step('the menu opens the group you are in and remembers what you open', async () => {
  const side = p.locator('.side'); assert.equal(await side.getByRole('link', { name: 'Tasks', exact: true }).count(), 0);
  await side.getByRole('button', { name: 'Activities' }).click(); await side.getByRole('link', { name: 'Tasks', exact: true }).click(); await p.getByRole('heading', { name: 'Tasks', exact: true }).waitFor();
  await p.visit('/invoices'.replace('/', '/m/')); await side.getByRole('link', { name: 'Invoices', exact: true }).waitFor(); assert.equal(await side.getByRole('link', { name: 'Quotes', exact: true }).count(), 0);
  await p.visit('/home'); await side.getByRole('link', { name: 'Tasks', exact: true }).waitFor();
});

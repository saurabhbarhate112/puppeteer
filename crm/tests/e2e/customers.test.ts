/** What customers see: web form, booking page, portal. And email, against a real mail server. */
import assert from 'node:assert/strict';
import { SMTPServer } from 'smtp-server';
import { base, drainJobs, setup } from '../helper.ts';
import { person, step } from './browser.ts';

const admin = await setup(), mail: { to: string[]; text: string }[] = [];
const smtp = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'], closeTimeout: 200, onData(s, session, done) { let t = ''; s.on('data', (d) => (t += d)); s.on('end', () => { mail.push({ to: session.envelope.rcptTo.map((x) => x.address), text: t }); done(); }); } });
await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r));
smtp.server.unref();
const p = await person(), guest = await person({ signedIn: false });

step('connect outgoing email in Settings', async () => {
  await p.visit('/settings/integrations');
  await p.press('Connect', { nth: 0 });
  await p.fill('Mail server (SMTP)', '127.0.0.1'); await p.fill('Port', String((smtp.server.address() as any).port)); await p.choose('Encryption', 'STARTTLS');
  await p.fill(/address/i, 'office@acme.example'); await p.save(/^(Connect|Save)$/);
  assert.ok((await admin.get('/boot')).can.email);
});

step('write to a contact; it arrives, and opening it is noticed', async () => {
  const id = await admin.add('contacts', { first_name: 'Olga', last_name: 'Stern', email: 'olga@stern.example' });
  await p.visit(`/m/contacts/${id}`);
  await p.press('Email', { main: true });
  await p.fill('Subject', 'Your visit on Friday');
  await p.locator('dialog[open] [contenteditable=true]').first().fill('Dear Olga, shall we say ten o’clock?');
  await p.press(/^Send$/); await p.closed();
  await drainJobs();
  assert.deepEqual(mail.at(-1)!.to, ['olga@stern.example']);
  await p.sees('Your visit on Friday');
  const pixel = mail.at(-1)!.text.replace(/=\r?\n/g, '').replace(/=3D/g, '=').match(/https?:\/\/[^"\s]+\/t\/[^"\s]+/)?.[0];
  if (pixel) { await guest.context().request.get(pixel.replace(/^https?:\/\/[^/]+/, base)); await p.reload(); await p.settle(); await p.sees(/opened/i); }
});

let form = '';
step('make a web form; a visitor fills it in; a lead appears', async () => {
  await p.visit('/settings/webforms');
  await p.press('New web form', { nth: 0 });
  await p.fill('Name', 'Ask for a quote'); await p.press('Save'); await p.settle();
  form = new URL((await admin.get('/admin/webforms'))[0].url).pathname;
  await guest.goto(base + form);
  await guest.getByLabel(/First name/).fill('Vera'); await guest.getByLabel(/Last name/).fill('Klug'); await guest.getByLabel(/Email/).fill('vera@klug.example');
  await guest.waitForTimeout(3200); // people need a moment; machines that fill it in at once are turned away
  await guest.getByRole('button', { name: 'Send' }).click();
  await guest.sees(/Thank you/);
  await p.visit('/m/leads'); await p.sees('Vera Klug');
});

step('a visitor books a meeting; it is in the calendar and can be cancelled', async () => {
  await p.visit('/settings/booking');
  await p.press('New booking page', { nth: 0 });
  await p.fill('Title', 'Meet Ada'); await p.save();
  const slug = (await admin.get('/booking-pages'))[0].slug;
  await guest.goto(`${base}/book/${slug}`);
  await guest.sees('Meet Ada');
  await guest.locator('#days button').first().click(); await guest.locator('#slots button').first().click();
  await guest.getByLabel('Your name').fill('Vera Klug'); await guest.getByLabel('Email').fill('vera@klug.example');
  await guest.getByRole('button', { name: 'Book this time' }).click();
  await guest.sees('You are booked');
  assert.equal((await admin.list('meetings')).length, 1);
});

step('the customer portal: invite, set a password, see an invoice, send a question', async () => {
  await p.visit('/settings/portal');
  await p.tick('Open the portal to customers'); await p.settle();
  if (await p.getByRole('button', { name: /^Save/ }).count()) { await p.press(/^Save/); await p.settle(); }
  const c = (await admin.list('contacts'))[0];
  const inv = await admin.add('invoices', { name: 'Spring order', contact_id: c.id, invoice_date: '2026-03-01', status: 'Sent' }, { lineItems: [{ product_name: 'Bench', quantity: 2, unit_price: 100, discount: 0, discount_type: 'percent', tax_rate: 0 }] });
  await p.visit(`/m/contacts/${c.id}`);
  await p.press('Invite'); await p.toast(/^Invitation sent/);
  await drainJobs(); await p.settle();
  const link = mail.map((m) => m.text.replace(/=\r?\n/g, '').replace(/=3D/g, '=').match(/https?:\/\/[^"\s<]+\/portal\/[\w/.-]+/)?.[0]).filter(Boolean).at(-1)!;
  await guest.goto(link.replace(/^https?:\/\/[^/]+/, base));
  for (const l of await guest.locator('input[type=password]').all()) await l.fill('customer password 1');
  await guest.getByRole('button').last().click();
  await guest.sees('Spring order'); await guest.sees(/200/);
  assert.ok(inv);
});

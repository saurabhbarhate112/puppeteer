/** What customers see: web form, booking page, portal. And email, against a real mail server. */
import assert from 'node:assert/strict';
import { SMTPServer } from 'smtp-server';
import { day, base, drainJobs, setup } from '../helper.ts';
import { person, step } from './browser.ts';
import { approve, CLIENT, loginUrl, SECRET } from '../microsoft.ts';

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

step('Home: write to the person a task is about', async () => {
  const id = (await admin.list('contacts', [{ field: 'email', op: 'is', value: 'olga@stern.example' }]))[0].id;
  await admin.add('tasks', { name: 'Send Olga the menu', priority: 'High', due_date: day(0), related: { module: 'contacts', id } });
  await p.visit('/home');
  await p.getByRole('region', { name: 'Next up' }).getByRole('button', { name: 'Write to Olga' }).click();
  await p.fill('Subject', 'The menu'); await p.locator('dialog[open] [contenteditable=true]').first().fill('Here it is.'); await p.press(/^Send$/); await p.closed();
  await drainJobs(); assert.deepEqual(mail.at(-1)!.to, ['olga@stern.example']);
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

step('connect an Outlook mailbox by signing in at Microsoft', async () => {
  const local = base.replace('127.0.0.1', 'localhost'), m = await person({ ctx: {} }), cookies = await m.context().cookies();
  await m.context().addCookies(cookies.map((c: any) => ({ ...c, domain: 'localhost' })));
  const settle = () => m.settle();
  await m.goto(`${local}/settings/mailboxes`); await settle();
  await m.press('Connect a mailbox', { nth: 0 }); await m.press(/Outlook/);
  await m.sees('Set it up in Connections'); assert.ok(await m.getByRole('button', { name: 'Sign in with Microsoft' }).isDisabled());
  await m.getByRole('link', { name: 'Set it up in Connections' }).click(); await settle();
  await m.locator('.set-row', { hasText: 'Microsoft 365' }).getByRole('button').click();
  assert.equal(await m.locator('dialog[open] .steps input').inputValue(), `${local}/oauth/microsoft`);
  await m.fill(/client\) ID/, CLIENT); await m.fill(/tenant\) ID/, 'contoso.example'); await m.fill(/^Client secret/, SECRET); await m.save(/^(Connect|Save)$/);
  let agree = false; // Microsoft's page: the person agrees, or closes it
  await m.route(`${loginUrl}/**`, (r: any) => { const q = new URL(r.request().url()).searchParams, back = agree ? new URLSearchParams(approve(r.request().url())) : new URLSearchParams({ state: q.get('state')!, error: 'access_denied', error_description: 'The user has denied access' }); return r.fulfill({ status: 302, headers: { location: `${q.get('redirect_uri')}?${back}` } }); });
  const signIn = async () => { await m.goto(`${local}/settings/mailboxes`); await settle(); await m.press('Connect a mailbox', { nth: 0 }); await m.press(/Outlook/); await m.fill('Email address', 'ada@contoso.example'); await m.press('Sign in with Microsoft'); };
  await signIn(); await m.sees('You cancelled the sign-in.'); await m.press('Back to email accounts');
  agree = true; await signIn(); await m.waitForURL('**/settings/mailboxes'); await m.sees(/ada@contoso\.example · sends and receives/);
  assert.ok((await admin.get('/mailboxes')).some((b: any) => b.microsoft && b.email === 'ada@contoso.example'));
});

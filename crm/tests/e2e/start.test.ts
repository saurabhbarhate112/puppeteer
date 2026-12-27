import assert from 'node:assert/strict';
import { afterEach } from 'node:test';
import { clearLimits, PASSWORD, totpAt } from '../helper.ts';
import { expected, person, step } from './browser.ts';

afterEach(clearLimits);
const p = await person({ signedIn: false });

step('first start: three steps, then a CRM with sample data', async () => {
  await p.visit('/');
  await p.press('Continue');
  await p.sees('Enter your company name');
  await p.fill('Company name', 'Northwind Traders');
  await p.choose('Main currency', 'Euro (EUR)');
  await p.press('Continue');
  await p.fill('Your name', 'Ada Admin'); await p.fill('Email', 'not an address'); await p.fill('Password', 'short');
  await p.press('Continue');
  await p.sees('Enter a valid email address'); await p.sees('Use at least 10 characters');
  await p.fill('Email', 'ada@example.com'); await p.fill('Password', PASSWORD);
  await p.press('Continue');
  await p.sees('What do you need?');
  await p.press('Start using Hearth');
  await p.sees(/^Good (morning|afternoon|evening), Ada$/);
  await p.sees('Northwind Traders');
  await p.sees('After this'); await p.sees(/of \d+ done today/);
});

step('sign out and in again; a wrong password says so', async () => {
  expected.push(/401 POST \/api\/login/, /401 GET/);
  await p.press('Your account');
  await p.press('Sign out');
  await p.fill('Email', 'ada@example.com'); await p.fill('Password', 'wrong password');
  await p.press('Sign in');
  await p.sees(/not right|incorrect|do not match|wrong/i);
  await p.fill('Password', PASSWORD);
  await p.press('Sign in');
  await p.sees(/^Good (morning|afternoon|evening), Ada$/);
});

const now30 = () => Math.floor(Date.now() / 30_000);
step('two-step sign-in: switch on, sign in with a code, sign in with a recovery code, switch off', async () => {
  expected.push(/400 POST \/api\/me\/2fa\/confirm/);
  await p.visit('/settings/security');
  await p.press('Set up'); await p.press('Start');
  const secret = (await p.locator('dialog[open] code').innerText()).replace(/\s/g, '');
  await p.fill('Six-digit code shown in the app', '000000'); await p.press('Turn on');
  await p.sees(/code is not right|not correct|does not match/i);
  await p.fill('Six-digit code shown in the app', totpAt(secret, now30())); await p.press('Turn on');
  await p.sees('Keep these recovery codes somewhere safe.');
  const spare = await p.locator('dialog[open] code').first().innerText();
  await p.press('I have saved them'); await p.closed();
  for (const code of [totpAt(secret, now30() + 1), spare]) {
    await p.press('Your account'); await p.press('Sign out');
    await p.fill('Email', 'ada@example.com'); await p.fill('Password', PASSWORD); await p.press('Sign in');
    await p.sees('Enter your code');
    await p.fill('Six-digit code from your phone app', code); await p.press('Continue');
    await p.sees(/^Good (morning|afternoon|evening), Ada$/);
  }
  await p.visit('/settings/security');
  await p.press('Switch off'); await p.fill(/password/i, PASSWORD); await p.press('Switch off'); await p.closed();
  await p.press('Set up'); await p.press('Close'); await p.closed();
});

step('add a colleague, who chooses a password and sees only what is allowed', async () => {
  await p.visit('/settings/people');
  await p.press('Add a person');
  await p.fill('Name', 'Ben Seller'); await p.fill('Email', 'ben@example.com');
  await p.press('Add');
  await p.sees('It is shown only now.');
  const first = await p.locator('dialog[open] input').first().inputValue();
  await p.press('Done'); await p.closed();
  const b = await person({ signedIn: false });
  await b.visit('/m/leads');
  await b.fill('Email', 'ben@example.com'); await b.fill('Password', first); await b.press('Sign in');
  await b.sees('Welcome, Ben');
  await b.fill('Current password', first); await b.fill('New password', 'a better password 9'); await b.fill('Repeat it', 'something else'); await b.press('Save and continue');
  await b.sees('The two passwords are not the same');
  await b.fill('Repeat it', 'a better password 9'); await b.press('Save and continue');
  await b.press('New lead'); await b.fill('Last name', 'Kaur'); await b.save();
  await b.visit('/settings');
  await b.sees('Password and sign-in');
  await b.misses('Workflows');
  await b.visit('/settings/people');
  await b.misses('Add a person');
});

step('change your password, colours and dark mode; the change stays', async () => {
  await p.visit('/settings/security');
  await p.press('Change password');
  await p.fill('Current password', PASSWORD); await p.fill('New password', 'another good password'); await p.fill('Repeat it', 'another good password');
  await p.save(/^(Change|Save) password$/); await p.toast(/password/i);
  await p.press('Your account'); await p.entry('Dark');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await p.reload(); await p.settle();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.theme), 'dark');
});

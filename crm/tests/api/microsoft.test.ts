/** Mailboxes at Microsoft 365: signing in, token renewal, sending and receiving, against stand-ins that check every value the way Microsoft documents it. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { app, Client, clearLimits, colleague, db, decrypt, drainJobs, finish, setup } from '../helper.ts';
import { approve, asked, box, CLIENT, close, good, inbox, loggedIn, SECRET, state } from '../microsoft.ts';

let a: Client, sam: Client & { id: number };
const origin = 'http://localhost:4600';

before(async () => {
  a = await setup(); sam = await colleague(a, 'Sam Seller');
});
after(async () => { await close(); await finish(); });

/** Ask for Microsoft's sign-in page the way a browser does. */
const at = async (c: Client, body: any, from = origin) => { const r = await app.inject({ method: 'POST', url: '/api/mailboxes/microsoft/start', payload: body, headers: { origin: from, host: new URL(from).host, 'x-crm': '1', cookie: c.cookie } }); return { status: r.statusCode, ...r.json() }; };
const later = () => db.run("UPDATE jobs SET run_at = '2000-01-01T00:00:00.000Z' WHERE status = 'pending'");
const age = (id: number, x: any) => { const t = JSON.parse(decrypt(db.value<string>('SELECT oauth FROM email_accounts WHERE id = ?', [id]))); db.run('UPDATE email_accounts SET oauth = ? WHERE id = ?', [JSON.stringify({ ...t, ...x }), id]); };
let mb = 0;

test('an administrator registers the CRM once; mistakes are explained', async () => {
  assert.match((await at(a, { name: 'Ada', email: 'ada@contoso.example' })).error, /administrator first/i);
  await sam.fails(403, 'PUT', '/admin/integrations/microsoft', { clientId: CLIENT, secret: SECRET, tenant: '' });
  assert.match((await a.fails(400, 'PUT', '/admin/integrations/microsoft', { clientId: 'CRM', secret: SECRET, tenant: '' })).fields.clientId, /looks like/);
  assert.match((await a.fails(400, 'PUT', '/admin/integrations/microsoft', { clientId: CLIENT, secret: CLIENT, tenant: '' })).fields.secret, /Value/);
  await a.fails(400, 'PUT', '/admin/integrations/microsoft', { clientId: CLIENT, secret: SECRET, tenant: '../evil' });
  await a.put('/admin/integrations/microsoft', { clientId: CLIENT, secret: SECRET, tenant: 'contoso.example' });
  const i = await a.get('/admin/integrations'); assert.equal(i.microsoft.clientId, CLIENT); assert.doesNotMatch(JSON.stringify(i), /Zx8Q/);
  await a.put('/admin/integrations/microsoft', { ...i.microsoft }); // saving again without typing the secret keeps it
  assert.equal((await sam.get('/boot')).can.microsoft, true);
});

test('signing in asks for exactly what is needed, and only the same person can finish it', async () => {
  const bad = await at(a, { name: 'Ada', email: 'ada@contoso.example' }, 'http://192.168.1.5:4600'); assert.equal(bad.status, 400); assert.match(bad.error, /https/);
  const { url } = await at(a, { name: 'Ada', email: 'ada@contoso.example' }), u = new URL(url), q = u.searchParams;
  assert.equal(u.pathname, '/contoso.example/oauth2/v2.0/authorize'); assert.equal(q.get('redirect_uri'), `${origin}/oauth/microsoft`); assert.equal(q.get('code_challenge_method'), 'S256'); assert.equal(q.get('login_hint'), 'ada@contoso.example');
  assert.deepEqual(q.get('scope')!.split(' ').sort(), ['https://outlook.office.com/IMAP.AccessAsUser.All', 'https://outlook.office.com/SMTP.Send', 'offline_access']); assert.doesNotMatch(url, /Zx8Q/);
  const back = approve(url);
  assert.match((await sam.fails(400, 'POST', '/mailboxes/microsoft/finish', back)).error, /start again/);
  await a.fails(400, 'POST', '/mailboxes/microsoft/finish', { ...back, state: 'made-up' });
  mb = (await a.post('/mailboxes/microsoft/finish', back)).id;
  await a.fails(400, 'POST', '/mailboxes/microsoft/finish', back); // once only
  assert.equal(loggedIn.at(-1), 'ada@contoso.example');
  const list = await a.get('/mailboxes'); assert.equal(list[0].microsoft, true); assert.doesNotMatch(JSON.stringify(list), /access-|refresh-/);
  assert.doesNotMatch(JSON.stringify(db.get('SELECT * FROM email_accounts WHERE id = ?', [mb])), /access-|refresh-/, 'stored encrypted');
});

test('mail goes out and comes in with the token, which is renewed in time and only once', async () => {
  const id = await a.add('contacts', { first_name: 'Olga', last_name: 'Open', email: 'olga@x.example' });
  await a.post('/emails', { module: 'contacts', recordId: id, to: ['olga@x.example'], subject: 'Hello', body: '<p>Hi</p>' }); later(); await drainJobs();
  assert.equal(box.at(-1)!.user, 'ada@contoso.example'); assert.match(box.at(-1)!.raw, /^From: .*<ada@contoso\.example>/m);
  inbox.push(`From: Olga <olga@x.example>\r\nTo: ada@contoso.example\r\nSubject: Question\r\nMessage-ID: <q1@x.example>\r\nDate: ${new Date().toUTCString()}\r\n\r\nWhen?`);
  assert.equal((await a.post(`/mailboxes/${mb}/sync`)).stored, 1);
  age(mb, { until: 0 }); good.clear(); asked.length = 0;
  for (const s of ['One', 'Two', 'Three']) await a.post('/emails', { module: 'contacts', recordId: id, to: ['olga@x.example'], subject: s, body: '<p>Hi</p>' });
  later(); await Promise.all([drainJobs(), a.post(`/mailboxes/${mb}/sync`)]);
  assert.deepEqual(asked, ['refresh_token']); assert.equal(box.length, 4);
  // Microsoft drops a token early (new password, for example): the next try fetches a new one.
  good.clear(); age(mb, { at: Date.now() - 6e5 });
  await a.post('/emails', { module: 'contacts', recordId: id, to: ['olga@x.example'], subject: 'Four', body: '<p>Hi</p>' }); later(); await drainJobs(); later(); await drainJobs();
  assert.equal(box.length, 5); assert.match(box.at(-1)!.raw, /Subject: Four/);
});

test('Microsoft unreachable: nothing is lost. Access withdrawn: the owner is told, and can sign in again', async () => {
  const id = await a.add('contacts', { last_name: 'Waits', email: 'waits@x.example' });
  state.down = true; age(mb, { until: 0 });
  const m = await a.post('/emails', { module: 'contacts', recordId: id, to: ['waits@x.example'], subject: 'Later', body: '<p>Hi</p>' }); later(); await drainJobs();
  const mail = async () => (await a.get(`/emails/${m.id ?? m.ids?.[0]}`)).status; assert.equal(await mail(), 'queued');
  state.down = false; later(); await drainJobs(); assert.equal(await mail(), 'sent');
  state.revoked = true; age(mb, { until: 0 }); const before = box.length;
  assert.match((await a.fails(400, 'POST', `/mailboxes/${mb}/sync`)).error, /sign in again/); await a.fails(400, 'POST', `/mailboxes/${mb}/sync`);
  assert.match((await a.get('/mailboxes'))[0].error, /sign in again/);
  assert.equal((await a.get('/notifications')).filter((x: any) => /no longer connected/.test(x.title)).length, 1, 'told once, not every five minutes');
  state.revoked = false; const { url } = await at(a, { id: mb, name: 'Ada', email: 'someone@else.example' });
  assert.equal(new URL(url).searchParams.get('login_hint'), 'ada@contoso.example'); assert.equal((await a.post('/mailboxes/microsoft/finish', approve(url))).id, mb);
  assert.equal((await a.get('/mailboxes'))[0].error, null); assert.equal((await a.get('/mailboxes')).length, 1); assert.equal(box.length, before);
});

test('a token never goes to another server, and settings can change without signing in', async () => {
  const [b] = await a.get('/mailboxes'), put = (x: any) => ({ name: b.name, email: b.email, shared: b.shared, inbound: b.inbound, active: true, smtp: b.smtp, imap: b.imap, ...x });
  await a.put(`/mailboxes/${mb}`, put({ name: 'Ada at Contoso', smtp: { ...b.smtp, host: 'evil.example', port: 25 }, imap: { ...b.imap, host: 'evil.example' } }));
  const row = db.get('SELECT smtp, imap FROM email_accounts WHERE id = ?', [mb])!; assert.doesNotMatch(decrypt(row.smtp) + decrypt(row.imap), /evil/); assert.match(decrypt(row.smtp), /Ada at Contoso/);
  await a.fails(400, 'PUT', `/mailboxes/${mb}`, put({ email: 'other@contoso.example' }));
  await a.put(`/mailboxes/${mb}`, put({ imap: null })); assert.equal((await a.get('/mailboxes'))[0].imap, null);
  state.smtpOff = true; const { url } = await at(sam, { name: 'Sam', email: 'sam@contoso.example', receive: false });
  assert.match((await sam.fails(400, 'POST', '/mailboxes/microsoft/finish', approve(url))).error, /Authenticated SMTP/); state.smtpOff = false;
  assert.equal((await at(sam, { name: 'Info', email: 'info@contoso.example', shared: true })).status, 403);
});

test('a shared mailbox also sends alerts and invitations when there is no company mail server', async () => {
  clearLimits(); assert.equal((await a.get('/admin/integrations')).sender, null);
  const { url } = await at(a, { name: 'Contoso', email: 'info@contoso.example', shared: true, inbound: 'lead' }); assert.equal(new URL(url).searchParams.get('login_hint'), null);
  await a.post('/mailboxes/microsoft/finish', approve(url));
  assert.equal(loggedIn.at(-1), 'info@contoso.example', 'opens the shared mailbox, not the person’s own'); assert.equal((await a.get('/admin/integrations')).sender, 'info@contoso.example');
  await sam.raw('POST', '/api/forgot', { email: (await sam.get('/boot')).user.email }); later(); await drainJobs();
  assert.equal(box.at(-1)!.user, 'info@contoso.example'); assert.match(box.at(-1)!.raw, /Subject: .*password/i);
  await a.del('/admin/integrations/microsoft'); age(mb, { until: 0 }); db.run("UPDATE email_accounts SET last_error = NULL");
  assert.ok((await a.get('/mailboxes')).length === 2);
});


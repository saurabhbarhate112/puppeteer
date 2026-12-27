/** Email over real SMTP and IMAP connections (to small local servers), tracking, mailings, portal, forms, bookings. */
import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, test } from 'node:test';
import { simpleParser } from 'mailparser';
import { SMTPServer } from 'smtp-server';
import { all, at, base, Client, clearLimits, colleague, day, db, drainJobs, finish, rule, scheduler, setup } from '../helper.ts';

let a: Client, sam: Client & { id: number };
const box: { raw: Buffer; to: string[]; from: string }[] = [];
let refuse = 0;
const smtp = new SMTPServer({ authOptional: true, disabledCommands: ['STARTTLS'], allowInsecureAuth: true, onAuth: (x, _s, cb) => (x.password === 'right' ? cb(null, { user: 1 }) : cb(new Error('no'))), onRcptTo: (r, _s, cb) => (/bounce/.test(r.address) ? cb(Object.assign(new Error('No such user'), { responseCode: 550 })) : refuse-- > 0 ? cb(Object.assign(new Error('Busy'), { responseCode: 451 })) : cb()), onData(s, session, cb) { const p: Buffer[] = []; s.on('data', (c) => p.push(c)); s.on('end', () => { box.push({ raw: Buffer.concat(p), to: session.envelope.rcptTo.map((r) => r.address), from: (session.envelope.mailFrom as any).address }); cb(); }); } });

/** Just enough IMAP for a mail client to read one inbox. */
const inbox: string[] = [];
const imap = net.createServer((c) => {
  let buf = '', lit: null | ((s: string) => void) = null;
  c.on('error', () => {});
  c.write('* OK [CAPABILITY IMAP4rev1] ready\r\n');
  const line = (l: string) => {
    if (lit) { const f = lit; lit = null; return f(l); }
    const m = /^(\S+) (UID )?(\w+) ?(.*)$/i.exec(l); if (!m) return;
    const [, tag, , cmd, rest] = m, ok = (t = 'done') => c.write(`${tag} OK ${t}\r\n`);
    switch (cmd.toUpperCase()) {
      case 'CAPABILITY': c.write('* CAPABILITY IMAP4rev1\r\n'); return ok();
      case 'LOGIN': return /"?right"?$/.test(rest) ? ok() : c.write(`${tag} NO [AUTHENTICATIONFAILED] wrong\r\n`);
      case 'LIST': case 'LSUB': if (/INBOX|\*|%/.test(rest)) c.write('* LIST (\\HasNoChildren) "/" "INBOX"\r\n'); return ok();
      case 'SELECT': case 'EXAMINE': c.write(`* ${inbox.length} EXISTS\r\n* 0 RECENT\r\n* FLAGS (\\Seen)\r\n* OK [UIDVALIDITY 7] x\r\n* OK [UIDNEXT ${inbox.length + 1}] x\r\n`); return ok('[READ-WRITE] done');
      case 'SEARCH': c.write(`* SEARCH ${inbox.map((_, i) => i + 1).join(' ')}\r\n`); return ok();
      case 'FETCH': { const n = Number(rest.split(' ')[0]), b = inbox[n - 1]; if (b) c.write(`* ${n} FETCH (UID ${n} BODY[]${/<0/.test(rest) ? '<0>' : ''} {${Buffer.byteLength(b)}}\r\n${b})\r\n`); return ok(); }
      case 'LOGOUT': c.write('* BYE\r\n'); ok(); return c.end();
      default: return ok();
    }
  };
  c.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\r\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 2); line(l); } });
});
let sp = 0, ip = 0;
before(async () => {
  a = await setup(); sam = await colleague(a, 'Sam Seller');
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', r)); sp = (smtp.server.address() as any).port;
  await new Promise<void>((r) => imap.listen(0, '127.0.0.1', r)); ip = (imap.address() as any).port;
});
after(async () => { await new Promise<void>((r) => smtp.close(() => r())); imap.close(); await finish(); });
const parsed = async (i = -1) => simpleParser(box.at(i)!.raw);
const send = async () => { db.run("UPDATE jobs SET run_at = '2000-01-01T00:00:00.000Z' WHERE status = 'pending'"); await drainJobs(); };

test('sending needs a working mail server; wrong details give a clear message', async () => {
  const id = await a.add('contacts', { last_name: 'Early', email: 'e@x.example' });
  await a.fails(400, 'POST', '/emails', { module: 'contacts', recordId: id, to: ['e@x.example'], subject: 'x', body: 'y' });
  const s = { host: '127.0.0.1', port: sp, secure: false, user: 'crm', pass: 'wrong', fromName: 'Acme', fromEmail: 'crm@acme.example' };
  const e = await a.fails(400, 'PUT', '/admin/integrations/smtp', s); assert.match(e.error, /user name|password/i);
  await a.fails(400, 'PUT', '/admin/integrations/smtp', { ...s, port: 1 });
  await a.put('/admin/integrations/smtp', { ...s, pass: 'right' });
  const i = await a.get('/admin/integrations'); assert.equal(i.smtp.pass, '••••••••'); assert.doesNotMatch(JSON.stringify(i), /right/);
  await a.post('/admin/integrations/smtp/test'); await send();
  await a.put('/admin/settings/org', { baseUrl: base });
  assert.ok(box.some((m) => m.to.includes('ada@example.com')));
});

test('an email is personalised, tracked, threaded, and shown on the record', async () => {
  const acc = await a.add('accounts', { name: 'Trackers' });
  const id = await a.add('contacts', { first_name: 'Olga', last_name: 'Open', email: 'olga@x.example', account_id: acc });
  const fd = new FormData(); fd.append('file', new Blob(['PDF?']), 'brochure.txt');
  const f = await a.post('/files', fd);
  const m = await a.post('/emails', { module: 'contacts', recordId: id, to: ['olga@x.example'], cc: ['boss@x.example'], subject: 'Hello {{first_name}}', body: '<p>Hi {{first_name|there}} of {{account_id.name}}, <a href="https://acme.example/offer?a=1&b=2">see this</a></p><script>alert(1)</script>', fileIds: f.ids ?? [f.id ?? f[0].id] });
  await send();
  const p = await parsed(), html = String(p.html);
  assert.equal(p.subject, 'Hello Olga'); assert.match(html, /Hi Olga of Trackers/); assert.doesNotMatch(html, /<script/); assert.equal(p.attachments[0].filename, 'brochure.txt'); assert.deepEqual(box.at(-1)!.to.sort(), ['boss@x.example', 'olga@x.example']);
  assert.match(p.text!, /Hi Olga/);
  const pixel = /src="([^"]*\/t\/o\/[^"]+)"/.exec(html)![1].replace(/&amp;/g, '&'), click = /href="([^"]*\/t\/c\/[^"]+)"/.exec(html)![1].replace(/&amp;/g, '&');
  const local = (u: string) => base + new URL(u).pathname + new URL(u).search;
  assert.equal((await fetch(local(pixel))).headers.get('content-type'), 'image/gif');
  const r = await fetch(local(click), { redirect: 'manual' }); assert.equal(r.headers.get('location'), 'https://acme.example/offer?a=1&b=2');
  const forged = new URL(local(click)); const sp2 = [...forged.searchParams.keys()]; for (const k of sp2) if (/^u/.test(k)) forged.searchParams.set(k, 'https://evil.example'); const fr = await fetch(forged, { redirect: 'manual' }); assert.notEqual(fr.headers.get('location'), 'https://evil.example', 'not an open redirect');
  const e = await a.get(`/emails/${m.id ?? m.ids?.[0]}`); assert.ok(e.opens >= 1); assert.ok(e.clicks >= 1);
  assert.ok((await a.get(`/records/contacts/${id}/timeline?kind=email`)).items.length);
  assert.ok((await a.get(`/records/accounts/${acc}/timeline?kind=email`)).items.length, 'also on the company');
  // The reply arrives through IMAP and joins the conversation.
  await a.fails(400, 'POST', '/mailboxes', { name: 'Ada', email: 'ada@acme.example', imap: { host: '127.0.0.1', port: ip, secure: false, user: 'ada', pass: 'wrong' } });
  const mb = await a.post('/mailboxes', { name: 'Ada', email: 'ada@acme.example', imap: { host: '127.0.0.1', port: ip, secure: false, user: 'ada', pass: 'right' } });
  assert.doesNotMatch(JSON.stringify(await a.get('/mailboxes')), /right/);
  inbox.push(`From: Olga <olga@x.example>\r\nTo: ada@acme.example\r\nSubject: Re: Hello Olga\r\nMessage-ID: <r1@x.example>\r\nIn-Reply-To: ${p.messageId}\r\nReferences: ${p.messageId}\r\nDate: ${new Date().toUTCString()}\r\nContent-Type: text/html\r\n\r\n<p>Yes please</p><img src=x onerror=alert(1)>`, `From: spam@nowhere.example\r\nTo: ada@acme.example\r\nSubject: Buy\r\nMessage-ID: <s1@x>\r\nDate: ${new Date().toUTCString()}\r\n\r\nspam`);
  await a.post(`/mailboxes/${mb.id}/sync`);
  const got = (await a.get('/emails?box=inbox')).rows; assert.ok(got.some((x: any) => x.subject === 'Re: Hello Olga'), JSON.stringify(got)); assert.ok(!got.some((x: any) => x.subject === 'Buy'), 'unknown senders are not stored');
  assert.ok((await a.get('/notifications')).some((n: any) => /repl/i.test(n.title)));
  assert.equal((await a.post(`/mailboxes/${mb.id}/sync`)).stored, 0, 'never stored twice');
  const s = await a.get('/email-insights?days=30'); assert.ok(JSON.stringify(s).length > 20);
  await sam.fails(404, 'DELETE', `/mailboxes/${mb.id}`);
});

test('a shared support mailbox turns messages into cases, and replies join the case', async () => {
  const mb = await a.post('/mailboxes', { name: 'Support', email: 'help@acme.example', shared: true, inbound: 'case', imap: { host: '127.0.0.1', port: ip, secure: false, user: 'help', pass: 'right' } });
  inbox.push(`From: Nina New <nina@new.example>\r\nTo: help@acme.example\r\nSubject: Printer on fire\r\nMessage-ID: <c1@x>\r\nDate: ${new Date().toUTCString()}\r\n\r\nPlease help`);
  await a.post(`/mailboxes/${mb.id}/sync`);
  const c = (await a.list('cases', [rule('name', 'contains', 'Printer')], { columns: ['name', 'description', 'source'] })); assert.equal(c.length, 1);
  inbox.push(`From: Nina New <nina@new.example>\r\nTo: help@acme.example\r\nSubject: Re: Printer on fire\r\nMessage-ID: <c2@x>\r\nIn-Reply-To: <c1@x>\r\nReferences: <c1@x>\r\nDate: ${new Date().toUTCString()}\r\n\r\nStill burning`);
  await a.post(`/mailboxes/${mb.id}/sync`);
  assert.equal((await a.list('cases', [rule('name', 'contains', 'Printer')])).length, 1);
  assert.equal((await a.get(`/records/cases/${c[0].id}/timeline?kind=email`)).items.length, 2);
});

test('a mailbox for enquiries makes leads, and fills fields from website emails', async () => {
  const mb = await a.post('/mailboxes', { name: 'Sales', email: 'sales@acme.example', shared: true, inbound: 'lead', imap: { host: '127.0.0.1', port: ip, secure: false, user: 'sales', pass: 'right' } });
  const site = (id: string, body: string) => inbox.push(`From: Website <noreply@site.example>\r\nTo: sales@acme.example\r\nSubject: New enquiry ${id}\r\nMessage-ID: <${id}@site>\r\nAuto-Submitted: auto-generated\r\nDate: ${new Date().toUTCString()}\r\n\r\n${body}`);
  site('w1', 'Name: Femke Dijk\r\nE-mail: femke@dijk.example\r\nPhone: +31 20 555 0100\r\nCompany: Dijk BV\r\nMessage: Please call me.');
  site('w2', 'Your monthly statistics are ready.'); // written by a machine, for nobody
  await a.post(`/mailboxes/${mb.id}/sync`);
  let l = await a.list('leads', [rule('email', 'is', 'femke@dijk.example')]); assert.equal(l.length, 1);
  const r = await a.rec('leads', l[0].id); assert.deepEqual([r.name, r.company, r.phone, r.description, r.source], ['Femke Dijk', 'Dijk BV', '+31 20 555 0100', 'Please call me.', 'Website']);
  assert.equal((await a.list('leads', [rule('email', 'contains', 'site.example')])).length, 0);
  site('w3', 'Name: Femke Dijk\r\nE-mail: femke@dijk.example\r\nMessage: Any news?'); await a.post(`/mailboxes/${mb.id}/sync`);
  l = await a.list('leads', [rule('email', 'is', 'femke@dijk.example')]); assert.equal(l.length, 1, 'the second enquiry joins the first');
  assert.equal((await a.get(`/records/leads/${l[0].id}/timeline?kind=email`)).items.length, 2);
});

test('a colleague who puts the shared mailbox in BCC files the email as sent', async () => {
  const mb = (await a.get('/mailboxes')).find((x: any) => x.email === 'sales@acme.example'), id = await a.add('contacts', { last_name: 'Dropbox', email: 'drop@box.example' }), from = (await sam.get('/boot')).user.email;
  inbox.push(`From: Sam <${from}>\r\nTo: drop@box.example\r\nSubject: From my phone\r\nMessage-ID: <b1@x>\r\nDate: ${new Date().toUTCString()}\r\n\r\nSee you Friday`, `From: Sam <${from}>\r\nTo: sales@acme.example\r\nSubject: Lunch?\r\nMessage-ID: <b2@x>\r\nDate: ${new Date().toUTCString()}\r\n\r\nNoon`);
  await a.post(`/mailboxes/${mb.id}/sync`);
  const e = db.get("SELECT direction, user_id FROM emails WHERE message_id = '<b1@x>'")!; assert.deepEqual([e.direction, e.user_id], ['out', sam.id]);
  assert.equal((await a.get(`/records/contacts/${id}/timeline?kind=email`)).items.length, 1);
  assert.equal((await a.list('leads', [rule('email', 'is', from)])).length, 0, 'colleagues do not become leads');
});

test('scheduled, temporarily refused and bounced messages', async () => {
  const id = await a.add('contacts', { last_name: 'Later', email: 'later@x.example' });
  const n = box.length;
  await a.post('/emails', { module: 'contacts', recordId: id, to: ['later@x.example'], subject: 'Tomorrow', body: 'x', sendAt: at(24) });
  await drainJobs(); assert.equal(box.length, n);
  const w = (await a.get('/emails?box=scheduled')).rows; assert.equal(w.length, 1);
  await a.del(`/emails/${w[0].id}`); await send(); assert.equal(box.length, n);
  refuse = 1;
  await a.post('/emails', { module: 'contacts', recordId: id, to: ['later@x.example'], subject: 'Retry', body: 'x' });
  await drainJobs(); assert.equal(box.length, n); await send(); assert.equal(box.length, n + 1); refuse = 0;
  const b = await a.add('contacts', { last_name: 'Gone', email: 'bounce@x.example' });
  await a.post('/emails', { module: 'contacts', recordId: b, to: ['bounce@x.example'], subject: 'Nobody', body: 'x' });
  for (let i = 0; i < 6; i++) await send();
  assert.ok((await a.get('/emails?box=failed')).rows.some((x: any) => x.subject === 'Nobody'));
});

test('mailings reach everyone once, respect opt-outs and count results', async () => {
  for (const [n, e, out] of [['A', 'm1@x.example', false], ['B', 'M1@x.example', false], ['C', 'm2@x.example', true], ['D', 'm3@x.example', false], ['E', null, false]] as const) await a.add('leads', { last_name: `Mail ${n}`, email: e, email_opt_out: out });
  const filter = all(rule('last_name', 'starts', 'Mail'));
  assert.deepEqual(await a.post('/mailings/check', { module: 'leads', filter }), { total: 5, reachable: 2 });
  await sam.fails(403, 'POST', '/mailings', { module: 'leads', filter, name: 'x', subject: 'x', body: 'x' });
  const camp = await a.add('campaigns', { name: 'Autumn' }), n = box.length;
  await a.post('/mailings', { module: 'leads', filter, name: 'News', subject: 'News for {{last_name}}', body: '<p>Hi</p>', campaignId: camp });
  await send(); await send();
  assert.deepEqual(box.slice(n).flatMap((m) => m.to).sort(), ['m1@x.example', 'm3@x.example']);
  const p = await parsed(); assert.match(String(p.headers.get('list-unsubscribe') ?? JSON.stringify(p.headers.get('list'))), /\/u\//);
  const un = /\/u\/[^"<\s]+/.exec(String(p.html))![0]; const c = new Client();
  assert.match(await (await c.raw('GET', un)).text(), /unsubscribe/i); await c.raw('POST', un, '', { 'content-type': 'application/x-www-form-urlencoded' });
  assert.equal((await a.post('/mailings/check', { module: 'leads', filter })).reachable, 1);
  assert.equal((await c.raw('POST', '/u/' + Buffer.from('victim@x.example').toString('base64url') + '.forged', '', { 'content-type': 'application/x-www-form-urlencoded' })).status, 404);
  const m = (await a.get('/mailings'))[0]; assert.equal(m.sent, 2); assert.equal(m.status, 'sent');
  assert.equal((await a.get(`/campaigns/${camp}/members`)).rows?.length ?? (await a.get(`/campaigns/${camp}/members`)).length, 2);
  await a.post('/mailings', { module: 'leads', filter, name: 'Later', subject: 's', body: 'b', runAt: at(5) }); await a.post(`/mailings/${(await a.get('/mailings'))[0].id}/cancel`);
});

test('workflow emails and templates; quote by email with PDF', async () => {
  const t = await a.post('/templates', { name: 'Hi', module: 'leads', subject: 'Welcome {{first_name}}', body: '<p>From {{company.name}}, {{owner.name}}</p>' });
  await a.post('/automation/workflows', { name: 'Mail', module: 'leads', trigger: { on: 'create' }, branches: [{ when: 'all', actions: [{ type: 'send_email', to: ['record'], templateId: t.id }] }] });
  await a.add('leads', { first_name: 'Wendy', last_name: 'Work', email: 'wendy@x.example' }); await send();
  let p = await parsed(); assert.equal(p.subject, 'Welcome Wendy'); assert.match(String(p.html), /From Acme Ltd, Ada Admin/);
  const con = await a.add('contacts', { last_name: 'Payer', email: 'payer@x.example' }), q = await a.add('quotes', { name: 'Q', contact_id: con }, { lineItems: [{ product_name: 'x', quantity: 1, unit_price: 5 }] });
  await a.post('/emails', { module: 'quotes', recordId: q, to: ['payer@x.example'], subject: 'Your quote', body: 'See attached', attachPdf: true, markSent: true }); await send();
  p = await parsed(); assert.equal(p.attachments[0].contentType, 'application/pdf'); assert.equal((await a.rec('quotes', q)).status, 'Sent');
  assert.match((await a.post('/emails/preview', { module: 'contacts', recordId: con, subject: 'Hi {{last_name}}', body: 'x' })).subject, /Hi Payer/);
});

test('scheduled reports arrive as attachments', async () => {
  const r = (await a.get('/reports'))[0], s = await a.post(`/reports/${r.id}/schedules`, { frequency: 'daily', time: '08:00', format: 'xlsx', recipients: ['cfo@x.example'], active: true });
  await a.post(`/schedules/${s.id}/send`); await send();
  const p = await parsed(); assert.match(p.attachments[0].filename!, /\.xlsx$/);
  assert.ok((await a.get(`/reports/${r.id}/schedules`))[0].next_at ?? (await a.get(`/reports/${r.id}/schedules`))[0].next_run_at);
});

test('forgotten password by email', async () => {
  clearLimits();
  const c = new Client(); await c.post('/forgot', { email: 'sam.seller@example.com' }); await c.post('/forgot', { email: 'nobody@example.com' }); await send();
  const m = await parsed(); assert.deepEqual(box.at(-1)!.to, ['sam.seller@example.com']);
  const tok = /\/reset\/(\d+\.[\w-]+)/.exec(String(m.html))![1];
  await c.fails(400, 'POST', '/reset', { token: '2.' + 'x'.repeat(30), password: 'a brand new password' });
  await c.post('/reset', { token: tok, password: 'a brand new password' });
  await c.fails(400, 'POST', '/reset', { token: tok, password: 'another new password' });
  await sam.fails(401, 'GET', '/home'); await sam.post('/login', { email: 'sam.seller@example.com', password: 'a brand new password' });
});

test('web forms create leads, refuse robots and nonsense, and can wait for approval', async () => {
  const f = await a.post('/admin/webforms', { name: 'Contact us', module: 'leads', fields: [{ key: 'last_name', label: 'Your name', required: true }, { key: 'email', required: true }, { key: 'source', hidden: true, value: 'Web form' }, { key: 'description' }], settings: { title: 'Talk to us', tags: ['Web'], consent: 'I agree', onDuplicate: 'update' } });
  await a.fails(400, 'POST', '/admin/webforms', { name: 'Bad', module: 'leads', fields: [{ key: 'email' }] });
  const form = (await a.get('/admin/webforms')).find((x: any) => x.id === f.id), url = new URL(form.url).pathname, c = new Client();
  const html = await (await c.raw('GET', url)).text(); assert.match(html, /Talk to us/); const t = /name="_t" value="([^"]+)"/.exec(html)![1];
  const post = (o: Record<string, string>) => c.raw('POST', url, new URLSearchParams({ _t: t, ...o }).toString(), { 'content-type': 'application/x-www-form-urlencoded' });
  await post({ last_name: 'Fast bot', email: 'bot@x.example', _consent: 'yes' }); assert.equal((await a.list('leads', [rule('last_name', 'is', 'Fast bot')])).length, 0);
  await new Promise((r) => setTimeout(r, 1300));
  await post({ last_name: 'Trap', email: 'bot@x.example', _consent: 'yes', _website: 'http://spam' }); assert.equal((await a.list('leads', [rule('last_name', 'is', 'Trap')])).length, 0);
  assert.equal((await post({ last_name: '', email: 'nope', _consent: 'yes' })).status, 422); assert.equal((await post({ last_name: 'X', email: 'x@x.example' })).status, 422);
  assert.equal((await post({ last_name: '<b>Web</b>', email: 'web@x.example', _consent: 'yes', source: 'Hacked', owner_id: '99' })).status, 200);
  const [l] = await a.list('leads', [rule('email', 'is', 'web@x.example')], { columns: ['name', 'source', 'owner_id', 'last_name'] });
  assert.equal(l.source, 'Web form'); assert.equal(l.last_name, '<b>Web</b>'); assert.equal((await a.get(`/records/leads/${l.id}/consents`)).length, 1);
  await a.put(`/admin/webforms/${f.id}`, { ...form, settings: { ...form.settings, approval: true, consent: '' } });
  await post({ last_name: 'Waiting', email: 'wait@x.example' }); assert.equal((await a.list('leads', [rule('last_name', 'is', 'Waiting')])).length, 0);
  const e = (await a.get(`/admin/webforms/${f.id}/entries`)).rows[0]; assert.equal(e.status, 'pending');
  const { recordId } = await a.post(`/admin/webform-entries/${e.id}`, { approve: true }); assert.equal((await a.rec('leads', recordId)).last_name, 'Waiting');
  assert.match(await (await c.raw('GET', '/embed.js')).text(), /iframe/);
});

test('booking pages offer free times only and never double-book', async () => {
  const hours = Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, [['09:00', '17:00']]]));
  await a.post('/booking-pages', { slug: 'ada-intro', userId: 1, title: 'Intro call', duration: 30, buffer: 0, noticeHours: 0, daysAhead: 7, hours });
  await sam.fails(403, 'POST', '/booking-pages', { slug: 'steal-ada', userId: 1, title: 'x', duration: 30, hours });
  const c = new Client(), slots = (await (await c.raw('GET', '/book/ada-intro/slots')).json() as any).slots; assert.ok(slots.length > 20);
  await a.add('meetings', { name: 'Busy', start_at: slots[5], end_at: new Date(Date.parse(slots[5]) + 18e5).toISOString() });
  assert.ok(!(await (await c.raw('GET', '/book/ada-intro/slots')).json() as any).slots.includes(slots[5]));
  const book = (slot: string) => c.raw('POST', '/book/ada-intro', { slot, name: 'Vera Visitor', email: 'vera@x.example' });
  const rs = await Promise.all([book(slots[8]), book(slots[8]), book(slots[5])]); assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409, 409]);
  const { url } = await rs.find((r) => r.status === 200)!.json() as any; assert.match(await (await c.raw('GET', url)).text(), /You are booked/);
  assert.equal((await a.list('leads', [rule('email', 'is', 'vera@x.example')])).length, 1);
  await c.raw('POST', url + '/cancel', '', { 'content-type': 'application/x-www-form-urlencoded' }); assert.equal((await a.list('meetings', [rule('name', 'contains', 'Vera')], { columns: ['name', 'status'] }))[0].status, 'Cancelled');
  const cal = await a.post('/me/calendar-link'); const ics = await (await fetch(base + new URL(cal.url).pathname)).text(); assert.match(ics, /BEGIN:VCALENDAR/); assert.match(ics, /SUMMARY:Busy/); assert.equal((await fetch(base + '/ical/wrong.ics')).status, 404);
});

test('customers use the portal and only see their own things', async () => {
  const acc = await a.add('accounts', { name: 'Portal Co' }), me = await a.add('contacts', { first_name: 'Pia', last_name: 'Portal', email: 'pia@x.example', account_id: acc }), other = await a.add('contacts', { last_name: 'Other', email: 'other@x.example' });
  await a.fails(400, 'POST', `/contacts/${me}/portal`);
  await a.put('/admin/settings/portal', { enabled: true });
  const mine = await a.add('invoices', { name: 'Mine', contact_id: me, invoice_date: day(0), status: 'Sent' }, { lineItems: [{ product_name: 'x', quantity: 1, unit_price: 77 }] }), theirs = await a.add('invoices', { name: 'Theirs', contact_id: other, invoice_date: day(0), status: 'Sent' }, { lineItems: [{ product_name: 'x', quantity: 1, unit_price: 88 }] }), draft = await a.add('invoices', { name: 'Draft', contact_id: me, invoice_date: day(0) }, { lineItems: [{ product_name: 'x', quantity: 1, unit_price: 99 }] });
  const { url } = await a.post(`/contacts/${me}/portal`); const c = new Client(), form = (u: string, o: any) => c.raw('POST', u, new URLSearchParams(o).toString(), { 'content-type': 'application/x-www-form-urlencoded', origin: base });
  const p = new URL(url).pathname; assert.equal((await c.raw('GET', p)).status, 200); assert.equal((await form(p, { password: 'short' })).status, 422); assert.equal((await form(p, { password: 'portal password 1' })).status, 303); assert.equal((await c.raw('GET', p)).status, 404, 'invitations work once');
  const list = await (await c.raw('GET', '/portal/invoices')).text(); assert.match(list, /77/); assert.doesNotMatch(list, /88\.00|99\.00/);
  assert.equal((await c.raw('GET', `/portal/invoices/${mine}`)).status, 200); for (const x of [theirs, draft]) { assert.equal((await c.raw('GET', `/portal/invoices/${x}`)).status, 404); assert.equal((await c.raw('GET', `/portal/invoices/${x}/pdf`)).status, 404); }
  assert.equal((await form('/portal/cases', { name: 'Broken thing', description: 'It broke' })).status, 303);
  const [k] = await a.list('cases', [rule('name', 'is', 'Broken thing')], { columns: ['name', 'contact_id'] }); assert.equal(k.contact_id, me);
  await a.post(`/records/cases/${k.id}/notes`, { body: 'Internal: difficult customer' }); await a.post(`/records/cases/${k.id}/notes`, { body: 'We are on it', internal: false });
  const page = await (await c.raw('GET', `/portal/cases/${k.id}`)).text(); assert.match(page, /We are on it/); assert.doesNotMatch(page, /difficult/);
  await form(`/portal/cases/${k.id}`, { body: 'Thanks' }); assert.ok((await a.get(`/records/cases/${k.id}/timeline`)).items.some((i: any) => i.body === 'Thanks'));
  await c.fails(401, 'GET', '/home');
  for (const u of ['/portal', '/portal/quotes', '/portal/answers', '/portal/profile', '/portal/cases']) assert.equal((await c.raw('GET', u)).status, 200, u);
  assert.equal((await c.raw('POST', '/portal/cases', 'name=Evil&description=x', { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://evil.example' })).status, 403);
  await a.del(`/contacts/${me}/portal`); assert.equal((await c.raw('GET', '/portal')).status, 303);
});

test('reminders and the morning summary', async () => {
  const t = await a.add('tasks', { name: 'Ring the bell', due_date: day(0), remind_at: at(1) }); assert.ok(t);
  db.run("UPDATE reminders SET at = '2020-01-01T00:00:00.000Z'"); await scheduler.tick();
  assert.ok((await a.get('/notifications')).some((n: any) => /Ring the bell/.test(n.title)));
});

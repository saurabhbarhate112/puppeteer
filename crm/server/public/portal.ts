/** Customer portal: people you invite see their own company's quotes, invoices and cases, and published answers. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { db, like, now } from '../db/index.ts';
import { getModule, hasModule } from '../meta/service.ts';
import { needRecord, requireAdmin, systemCtx, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { AppError, bad } from '../core/errors.ts';
import { createRecord, load, updateRecord } from '../core/records.ts';
import { baseUrl, getSetting, org } from '../core/settings.ts';
import { addNote } from '../features/events.ts';
import { notify } from '../core/notify.ts';
import { systemEmail } from '../mail/send.ts';
import { burnPassword, hashPassword, passwordProblem, sha256, token, verifyPassword } from '../security/crypto.ts';
import { limited } from '../security/limits.ts';
import { canDecide, decideQuote, decisionForm, documentView, sendPdf } from './documents.ts';
import { cash, day, h, lines, message, moment, page, type Safe } from './page.ts';
import { escapeHtml } from '../core/merge.ts';

export interface PortalSettings { enabled: boolean; welcome: string; cases: boolean; quotes: boolean; invoices: boolean; solutions: boolean; companyWide: boolean }
export const portalSettings = (): PortalSettings => ({ enabled: false, welcome: '', cases: true, quotes: true, invoices: true, solutions: true, companyWide: true, ...getSetting('portal', {}) });

/** Invite (or re-invite) a contact. Returns the link so it can also be shared by hand. */
export function invitePortal(ctx: Ctx, contactId: number): string {
  requireAdmin(ctx, 'users');
  needRecord(ctx, 'contacts', contactId);
  if (!portalSettings().enabled) throw bad('Turn on the customer portal first, in Settings → Customer portal');
  const c = load('contacts', contactId)!;
  if (!c.email) throw bad('This contact needs an email address first');
  if (db.get('SELECT 1 FROM portal_users WHERE email = ? AND contact_id <> ?', [c.email, contactId])) throw bad('Another contact already uses that email in the portal');
  const t = token(24);
  const v = { email: c.email, invite_hash: sha256(t), invite_expires: new Date(Date.now() + 7 * 864e5).toISOString(), active: 1 };
  const old = db.get('SELECT id FROM portal_users WHERE contact_id = ?', [contactId]);
  if (old) db.update('portal_users', old.id, v); else db.insert('portal_users', { contact_id: contactId, ...v, created_at: now() });
  const url = `${baseUrl()}/portal/welcome/${t}`;
  systemEmail(c.email, `Your ${org().company} customer portal`, `<p>Hello ${escapeHtml(c.first_name || c.name)},</p><p>${escapeHtml(org().company)} has given you access to its customer portal, where you can see your quotes and invoices and ask for help.</p><p><a href="${url}">Set your password</a></p><p style="color:#777">This link works for 7 days.</p>`);
  audit(ctx, 'portal.invite', { module: 'contacts', recordId: contactId, name: c.name });
  return url;
}

const COOKIE = 'hearth_portal';
interface Me { id: number; contact: any; s: PortalSettings }

export default async function portal(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (req) => {
    const from = req.headers.origin;
    if (req.method === 'POST' && from && (from === 'null' || new URL(from).host !== req.host)) throw new AppError(403, 'This request came from another website');
  });
  const who = (req: FastifyRequest): Me | null => {
    const sid = (req as any).cookies?.[COOKIE];
    const r = sid ? db.get('SELECT p.* FROM portal_sessions s JOIN portal_users p ON p.id = s.portal_user_id AND p.active = 1 WHERE s.id = ? AND s.expires_at > ?', [sha256(sid), now()]) : null;
    const contact = r && load('contacts', r.contact_id);
    const s = portalSettings();
    return r && contact && s.enabled ? { id: r.id, contact, s } : null;
  };
  const signIn = (req: FastifyRequest, reply: FastifyReply, id: number) => {
    const sid = token(32);
    db.insert('portal_sessions', { id: sha256(sid), portal_user_id: id, expires_at: new Date(Date.now() + 14 * 864e5).toISOString() });
    db.run('UPDATE portal_users SET last_login_at = ?, failed = 0, locked_until = NULL WHERE id = ?', [now(), id]);
    (reply as any).setCookie(COOKIE, sid, { path: '/portal', httpOnly: true, sameSite: 'lax', secure: req.protocol === 'https', maxAge: 14 * 86400 });
  };
  const shell = (req: FastifyRequest, reply: FastifyReply, me: Me, at: string, title: string, body: Safe, status = 200) => page(req, reply, {
    title, wide: true, status,
    brand: h`<div class="brand"><span>${org().company}</span><form method="post" action="/portal/logout"><span class="mute small">${me.contact.name}</span> <button class="alt">Sign out</button></form></div><nav aria-label="Portal"><a href="/portal" class="${at === 'home' ? 'on' : ''}">Home</a>${me.s.cases && h`<a href="/portal/cases" class="${at === 'cases' ? 'on' : ''}">Help requests</a>`}${me.s.quotes && h`<a href="/portal/quotes" class="${at === 'quotes' ? 'on' : ''}">Quotes</a>`}${me.s.invoices && h`<a href="/portal/invoices" class="${at === 'invoices' ? 'on' : ''}">Invoices</a>`}${me.s.solutions && h`<a href="/portal/answers" class="${at === 'answers' ? 'on' : ''}">Answers</a>`}<a href="/portal/profile" class="${at === 'profile' ? 'on' : ''}">My details</a></nav>`,
    body,
  });
  /** Only the person's own records, or their company's when that is allowed. Drafts are never shown. */
  const scope = (me: Me) => (me.s.companyWide && me.contact.account_id ? { sql: '(contact_id = ? OR account_id = ?)', params: [me.contact.id, me.contact.account_id] } : { sql: 'contact_id = ?', params: [me.contact.id] });
  const list = (me: Me, module: string, x = '') => { const s = scope(me); return hasModule(module) ? db.all(`SELECT * FROM m_${module} WHERE deleted_at IS NULL AND ${s.sql} ${x} ORDER BY id DESC LIMIT 200`, s.params) : []; };
  const one = (me: Me, module: string, id: any) => { const s = scope(me); return db.get(`SELECT id FROM m_${module} WHERE id = ? AND deleted_at IS NULL AND ${s.sql} ${module === 'cases' ? '' : "AND status <> 'Draft'"}`, [Number(id) || 0, ...s.params]) ? load(module, Number(id)) : null; };
  const guard = (fn: (req: any, reply: any, me: Me) => any, feature?: keyof PortalSettings) => async (req: any, reply: any) => {
    const me = who(req);
    if (!me) return reply.redirect('/portal/login', 303);
    if (feature && !me.s[feature]) return message(req, reply, 'Not available', 'This part of the portal is switched off.', { status: 404 });
    return fn(req, reply, me);
  };
  const missing = (req: any, reply: any) => message(req, reply, 'Not found', 'It may have been removed, or it is not shared with you.', { status: 404 });

  /* ---------- signing in ---------- */
  const loginPage = (req: any, reply: any, error = '', note = '') => page(req, reply, { title: 'Sign in', status: error ? 401 : 200, body: h`<div class="card"><h1>Sign in</h1>${error && h`<div class="alert" role="alert">${error}</div>`}${note && h`<div class="alert good" role="status">${note}</div>`}<form method="post" action="/portal/login"><div class="f"><label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="username"></div><div class="f"><label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password"></div><button>Sign in</button></form></div><form class="card" method="post" action="/portal/forgot"><h2>Forgot your password?</h2><div class="f"><label for="e2">Email</label><input id="e2" name="email" type="email" required autocomplete="email"></div><button class="alt">Send me a new link</button></form>` });
  app.get('/portal/login', async (req, reply) => (portalSettings().enabled ? loginPage(req, reply) : message(req, reply, 'Portal is switched off', 'Please contact us directly.', { status: 404 })));
  app.post('/portal/login', async (req: any, reply) => {
    if (!portalSettings().enabled) return reply.redirect('/portal/login', 303);
    if (limited(`portal:${req.ip}`, 20, 600)) return loginPage(req, reply, 'Too many attempts. Try again in a few minutes.');
    const u = db.get('SELECT * FROM portal_users WHERE email = ? AND active = 1', [String(req.body?.email ?? '').trim()]);
    const pw = String(req.body?.password ?? '').slice(0, 200);
    if (u?.locked_until && u.locked_until > now()) return loginPage(req, reply, 'Too many attempts. Try again in 15 minutes.');
    if (!u?.password_hash) { await burnPassword(pw); return loginPage(req, reply, 'Wrong email or password.'); }
    if (!(await verifyPassword(pw, u.password_hash))) {
      db.run('UPDATE portal_users SET failed = failed + 1, locked_until = CASE WHEN failed + 1 >= 8 THEN ? ELSE locked_until END WHERE id = ?', [new Date(Date.now() + 9e5).toISOString(), u.id]);
      return loginPage(req, reply, 'Wrong email or password.');
    }
    signIn(req, reply, u.id);
    return reply.redirect('/portal', 303);
  });
  app.post('/portal/forgot', async (req: any, reply) => {
    if (portalSettings().enabled && !limited(`forgot:${req.ip}`, 5, 900)) {
      const u = db.get('SELECT id, email FROM portal_users WHERE email = ? AND active = 1', [String(req.body?.email ?? '').trim()]);
      if (u) {
        const t = token(24);
        db.update('portal_users', u.id, { invite_hash: sha256(t), invite_expires: new Date(Date.now() + 2 * 36e5).toISOString() });
        systemEmail(u.email, 'Set a new portal password', `<p><a href="${baseUrl()}/portal/welcome/${t}">Choose a new password</a></p><p style="color:#777">This link works for 2 hours. If you did not ask for it, ignore this message.</p>`);
      }
    }
    return loginPage(req, reply, '', 'If that address has portal access, a link is on its way.');
  });
  app.post('/portal/logout', async (req: any, reply) => { const sid = req.cookies?.[COOKIE]; if (sid) db.run('DELETE FROM portal_sessions WHERE id = ?', [sha256(sid)]); (reply as any).clearCookie(COOKIE, { path: '/portal' }); return reply.redirect('/portal/login', 303); });
  const invited = (t: string) => db.get('SELECT * FROM portal_users WHERE invite_hash = ? AND invite_expires > ? AND active = 1', [sha256(String(t)), now()]);
  const welcome = (req: any, reply: any, error = '') => page(req, reply, { title: 'Choose a password', status: error ? 422 : 200, body: h`<form class="card" method="post"><h1>Choose a password</h1><p class="mute">You will use it with your email address to sign in.</p>${error && h`<div class="alert" role="alert">${error}</div>`}<div class="f"><label for="p">New password</label><input id="p" name="password" type="password" required minlength="10" autocomplete="new-password"><div class="small mute">At least 10 characters.</div></div><button>Save and continue</button></form>` });
  app.get('/portal/welcome/:token', async (req: any, reply) => (portalSettings().enabled && invited(req.params.token) ? welcome(req, reply) : message(req, reply, 'This link has expired', 'Ask for a new one from the sign-in page.', { status: 404 })));
  app.post('/portal/welcome/:token', async (req: any, reply) => {
    const u = portalSettings().enabled && invited(req.params.token);
    if (!u) return message(req, reply, 'This link has expired', 'Ask for a new one from the sign-in page.', { status: 404 });
    const pw = String(req.body?.password ?? '');
    const problem = passwordProblem(pw, [u.email]);
    if (problem) return welcome(req, reply, problem);
    db.run('UPDATE portal_users SET password_hash = ?, invite_hash = NULL, invite_expires = NULL WHERE id = ?', [await hashPassword(pw), u.id]);
    db.run('DELETE FROM portal_sessions WHERE portal_user_id = ?', [u.id]);
    signIn(req, reply, u.id);
    return reply.redirect('/portal', 303);
  });

  /* ---------- pages ---------- */
  app.get('/portal', guard((req, reply, me) => {
    const open = me.s.cases ? list(me, 'cases', "AND status <> 'Closed'") : [];
    const quotes = me.s.quotes ? list(me, 'quotes', "AND status = 'Sent'") : [];
    const due = me.s.invoices ? list(me, 'invoices', "AND status IN ('Sent', 'Part paid', 'Overdue')") : [];
    return shell(req, reply, me, 'home', 'Customer portal', h`<div class="card"><h1>Hello ${me.contact.first_name || me.contact.name}</h1><p class="mute">${portalSettings().welcome || 'Everything between us, in one place.'}</p></div>
${quotes.length > 0 && h`<div class="card"><h2>Quotes waiting for you</h2>${quotes.map((q) => h`<p><a href="/portal/quotes/${q.id}">${q.number} ${q.name}</a> <span class="mute">${cash(q.total, q.currency)}</span></p>`)}</div>`}
${due.length > 0 && h`<div class="card"><h2>Invoices to pay</h2>${due.map((q) => h`<p><a href="/portal/invoices/${q.id}">${q.number} ${q.name}</a> <span class="mute">${cash(q.balance, q.currency)}${q.due_date && ` · due ${day(q.due_date)}`}</span></p>`)}</div>`}
${me.s.cases && h`<div class="card"><h2>Open help requests</h2>${open.length ? open.map((c) => h`<p><a href="/portal/cases/${c.id}">${c.number} ${c.name}</a> <span class="tag">${c.status}</span></p>`) : h`<p class="mute">Nothing open right now.</p>`}<a class="btn" href="/portal/cases#new">Ask for help</a></div>`}`);
  }));
  for (const [module, feature] of [['quotes', 'quotes'], ['invoices', 'invoices']] as const) {
    app.get(`/portal/${module}`, guard((req, reply, me) => {
      const rows = list(me, module, "AND status <> 'Draft'");
      return shell(req, reply, me, module, getModule(module).plural, h`<div class="card"><h1>${getModule(module).plural}</h1>${rows.length ? h`<div class="scroll"><table><thead><tr><th>Number</th><th>Subject</th><th>Status</th><th class="r">${module === 'invoices' ? 'Balance' : 'Total'}</th></tr></thead><tbody>${rows.map((r) => h`<tr><td><a href="/portal/${module}/${r.id}">${r.number}</a></td><td>${r.name}</td><td><span class="tag">${r.status}</span></td><td class="r">${cash(module === 'invoices' ? r.balance : r.total, r.currency)}</td></tr>`)}</tbody></table></div>` : h`<p class="mute">Nothing here yet.</p>`}</div>`);
    }, feature));
    app.get(`/portal/${module}/:id`, guard((req, reply, me) => {
      const r = one(me, module, req.params.id);
      if (!r) return missing(req, reply);
      return shell(req, reply, me, module, r.number, documentView(module, r, { pdf: `/portal/${module}/${r.id}/pdf`, actions: module === 'quotes' && canDecide(r) ? decisionForm(`/portal/quotes/${r.id}`) : '' }));
    }, feature));
    app.get(`/portal/${module}/:id/pdf`, guard((req, reply, me) => { const r = one(me, module, req.params.id); return r ? sendPdf(reply, module, r.id) : missing(req, reply); }, feature));
  }
  app.post('/portal/quotes/:id', guard((req, reply, me) => {
    const r = one(me, 'quotes', req.params.id);
    if (!r) return missing(req, reply);
    try { decideQuote(r, { decision: req.body?.decision, by: req.body?.by, comment: req.body?.comment, ip: req.ip }); } catch (e: any) { if (!e.status) throw e; return shell(req, reply, me, 'quotes', r.number, documentView('quotes', r, { pdf: `/portal/quotes/${r.id}/pdf`, actions: decisionForm(`/portal/quotes/${r.id}`, e.message) }), 422); }
    return reply.redirect(`/portal/quotes/${r.id}`, 303);
  }, 'quotes'));

  const caseForm = (error = '', v: any = {}) => h`<form class="card" id="new" method="post" action="/portal/cases"><h2>Ask for help</h2>${error && h`<div class="alert" role="alert">${error}</div>`}<div class="f"><label for="name" class="req">In a few words</label><input id="name" name="name" required maxlength="200" value="${v.name}"></div><div class="f"><label for="description" class="req">What happened?</label><textarea id="description" name="description" required maxlength="20000">${v.description}</textarea></div><button>Send</button></form>`;
  app.get('/portal/cases', guard((req, reply, me) => {
    const rows = list(me, 'cases');
    return shell(req, reply, me, 'cases', 'Help requests', h`<div class="card"><h1>Help requests</h1>${rows.length ? h`<div class="scroll"><table><thead><tr><th>Number</th><th>Subject</th><th>Status</th><th>Opened</th></tr></thead><tbody>${rows.map((r) => h`<tr><td><a href="/portal/cases/${r.id}">${r.number}</a></td><td>${r.name}</td><td><span class="tag">${r.status}</span></td><td>${day(r.created_at)}</td></tr>`)}</tbody></table></div>` : h`<p class="mute">You have not asked for help yet.</p>`}</div>${caseForm()}`);
  }, 'cases'));
  app.post('/portal/cases', guard((req, reply, me) => {
    const name = String(req.body?.name ?? '').trim().slice(0, 200), description = String(req.body?.description ?? '').trim().slice(0, 20000);
    if (!name || !description) return shell(req, reply, me, 'cases', 'Help requests', caseForm('Fill in both boxes.', { name, description }), 422);
    if (limited(`case:${me.id}`, 20, 3600)) return shell(req, reply, me, 'cases', 'Help requests', caseForm('You have sent many requests in the last hour. Please try again later.', { name, description }), 429);
    const ctx = systemCtx(me.contact.owner_id, { source: 'portal', ip: req.ip });
    const id = createRecord(ctx, 'cases', { name, description, origin: 'Portal', contact_id: me.contact.id, account_id: me.contact.account_id, email: me.contact.email }, { loose: true });
    notify([load('cases', id)!.owner_id], 'form', `${me.contact.name} asked for help: ${name}`, { module: 'cases', recordId: id });
    return reply.redirect(`/portal/cases/${id}`, 303);
  }, 'cases'));
  app.get('/portal/cases/:id', guard((req, reply, me) => {
    const c = one(me, 'cases', req.params.id);
    if (!c) return missing(req, reply);
    const notes = db.all('SELECT n.*, u.name AS user FROM notes n LEFT JOIN users u ON u.id = n.user_id WHERE record_id = ? AND internal = 0 ORDER BY n.id', [c.id]);
    return shell(req, reply, me, 'cases', c.number, h`<div class="card"><div class="row"><div class="grow"><h1>${c.name}</h1><p class="mute">${c.number} · opened ${day(c.created_at)}</p></div><span class="tag">${c.status}</span></div><p>${lines(c.description ?? '')}</p>${c.status === 'Closed' && c.resolution && h`<h2>Resolution</h2><p>${lines(c.resolution)}</p>`}</div><div class="card"><h2>Conversation</h2>${notes.length ? notes.map((n) => h`<div class="msg ${n.portal_author ? 'me' : ''}"><p class="small mute">${n.portal_author ?? n.user ?? org().company} · ${moment(n.created_at)}</p>${lines(n.body)}</div>`) : h`<p class="mute">No replies yet.</p>`}<form method="post"><div class="f"><label for="body">Your reply</label><textarea id="body" name="body" required maxlength="20000"></textarea></div><button>Send reply</button></form></div>`);
  }, 'cases'));
  app.post('/portal/cases/:id', guard((req, reply, me) => {
    const c = one(me, 'cases', req.params.id);
    if (!c) return missing(req, reply);
    const body = String(req.body?.body ?? '').trim();
    if (body) {
      const ctx = systemCtx(c.owner_id, { source: 'portal', ip: req.ip });
      addNote(ctx, 'cases', c.id, body, { internal: false, portalAuthor: me.contact.name });
      if (['Closed', 'Waiting on customer'].includes(c.status)) updateRecord(ctx, 'cases', c.id, { status: 'In progress' }, { transition: true, loose: true });
      notify([c.owner_id], 'form', `${me.contact.name} replied to ${c.number}`, { body, module: 'cases', recordId: c.id });
    }
    return reply.redirect(`/portal/cases/${c.id}`, 303);
  }, 'cases'));

  app.get('/portal/answers', guard((req, reply, me) => {
    const q = String(req.query.q ?? '').trim().slice(0, 100);
    const rows = db.all(`SELECT id, name, category FROM m_solutions WHERE deleted_at IS NULL AND status = 'Published' ${q ? "AND (name LIKE ? ESCAPE '\\' OR answer LIKE ? ESCAPE '\\')" : ''} ORDER BY category, name LIMIT 200`, q ? [`%${like(q)}%`, `%${like(q)}%`] : []);
    return shell(req, reply, me, 'answers', 'Answers', h`<div class="card"><h1>Answers</h1><form class="row" method="get"><input class="grow" name="q" value="${q}" placeholder="Search for an answer" aria-label="Search"><button>Search</button></form></div><div class="card">${rows.length ? rows.map((r) => h`<p><a href="/portal/answers/${r.id}">${r.name}</a>${r.category && h` <span class="small mute">${r.category}</span>`}</p>`) : h`<p class="mute">${q ? 'Nothing found. Try other words, or ask us directly.' : 'No answers published yet.'}</p>`}</div>`);
  }, 'solutions'));
  app.get('/portal/answers/:id', guard((req, reply, me) => {
    const r = load('solutions', Number(req.params.id) || 0);
    if (!r || r.status !== 'Published') return missing(req, reply);
    return shell(req, reply, me, 'answers', r.name, h`<div class="card"><h1>${r.name}</h1><p>${lines(r.answer ?? '')}</p><p><a href="/portal/answers">All answers</a></p></div>`);
  }, 'solutions'));

  const profile = (req: any, reply: any, me: Me, note = '', error = '') => shell(req, reply, me, 'profile', 'My details', h`${note && h`<div class="alert good" role="status">${note}</div>`}${error && h`<div class="alert" role="alert">${error}</div>`}<form class="card" method="post" action="/portal/profile"><h1>My details</h1>${[['phone', 'Phone', 'tel'], ['mobile', 'Mobile', 'tel'], ['street', 'Street', 'text'], ['city', 'City', 'text'], ['state', 'State', 'text'], ['zip', 'Postcode', 'text'], ['country', 'Country', 'text']].map(([k, l, t]) => h`<div class="f"><label for="${k}">${l}</label><input id="${k}" name="${k}" type="${t}" maxlength="200" value="${me.contact[k]}"></div>`)}<button>Save</button></form><form class="card" method="post" action="/portal/password"><h2>Change password</h2><div class="f"><label for="old">Current password</label><input id="old" name="old" type="password" required autocomplete="current-password"></div><div class="f"><label for="new">New password</label><input id="new" name="password" type="password" required minlength="10" autocomplete="new-password"></div><button class="alt">Change password</button></form>`, error ? 422 : 200);
  app.get('/portal/profile', guard((req, reply, me) => profile(req, reply, me)));
  app.post('/portal/profile', guard((req, reply, me) => {
    const v: any = {};
    for (const k of ['phone', 'mobile', 'street', 'city', 'state', 'zip', 'country']) if (typeof req.body?.[k] === 'string') v[k] = req.body[k].trim().slice(0, 200) || null;
    try { updateRecord(systemCtx(me.contact.owner_id, { source: 'portal', ip: req.ip }), 'contacts', me.contact.id, v); } catch (e: any) { if (!e.status) throw e; return profile(req, reply, me, '', e.message); }
    return profile(req, reply, { ...me, contact: load('contacts', me.contact.id) }, 'Saved.');
  }));
  app.post('/portal/password', guard(async (req, reply, me) => {
    const u = db.get('SELECT * FROM portal_users WHERE id = ?', [me.id])!;
    if (limited(`ppw:${me.id}`, 10, 900) || !(await verifyPassword(String(req.body?.old ?? '').slice(0, 200), u.password_hash))) return profile(req, reply, me, '', 'Your current password is not right.');
    const problem = passwordProblem(String(req.body?.password ?? ''), [u.email]);
    if (problem) return profile(req, reply, me, '', problem);
    db.run('UPDATE portal_users SET password_hash = ? WHERE id = ?', [await hashPassword(String(req.body.password)), me.id]);
    db.run('DELETE FROM portal_sessions WHERE portal_user_id = ?', [me.id]);
    signIn(req, reply, me.id);
    return profile(req, reply, me, 'Password changed.');
  }));
}

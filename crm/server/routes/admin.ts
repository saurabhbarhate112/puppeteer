/** Running the CRM: people, permissions, company settings, integrations, web forms, booking, backups, audit log. */
import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import type { AdminPerms, ProfilePerms } from '../../shared/types.ts';
import { config } from '../config.ts';
import { db, json, now } from '../db/index.ts';
import { getField, getModule, hasModule, invalidateMeta, modules, table } from '../meta/service.ts';
import { CURRENCIES } from '../meta/standard.ts';
import { expandPeople, invalidateAccess, isAdmin, need, needRecord, requireAdmin, systemCtx, userName, usersById, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { ownValues } from '../core/merge.ts';
import { emit } from '../core/bus.ts';
import { AppError, bad, forbidden, notFound } from '../core/errors.ts';
import { getFile, saveStream, toTemp } from '../core/files.ts';
import { compileFilter } from '../core/query.ts';
import { baseUrl, getSecret, getSetting, org, security, setSecret, setSetting } from '../core/settings.ts';
import { invalidateApprovals } from '../automation/approvals.ts';
import { invalidateBlueprints } from '../automation/blueprint.ts';
import { invalidateWorkflows } from '../automation/workflows.ts';
import { ACCENTS, pdfSettings } from '../features/pdf.ts';
import { aiReady, DEFAULT_MODEL, draftEmail, rewrite, summarise, testAi, toFilter, type AiConfig } from '../features/assistant.ts';
import { createBackup, deleteBackup, download, importBackup, listBackups, restoreBackup } from '../features/backup.ts';
import { csvCell, exportEverything } from '../features/exporter.ts';
import { applyTerritories, invalidateTerritories } from '../features/events.ts';
import { postChat, webhookSecret, type ChatConfig, type TwilioConfig } from '../features/integrations.ts';
import type { MicrosoftApp } from '../mail/microsoft.ts';
import { companySender, systemEmail, systemMailReady, testSmtp, type Smtp } from '../mail/send.ts';
import { decideEntry, FORM_DEFAULTS, FORM_TYPES } from '../public/forms.ts';
import { invitePortal, portalSettings } from '../public/portal.ts';
import { addSample, removeSample, sampleCount } from '../seed/sample.ts';
import { checkIpList, confirmPassword, endSessions, setPassword } from '../security/auth.ts';
import { passwordProblem, token } from '../security/crypto.ts';
import { limited } from '../security/limits.ts';
import { checkUrl, request } from '../security/net.ts';
import { email, filter, id, maybeId, name, num, parse, people, text, z } from '../http.ts';
import { mailError, smtpSchema } from './mail.ts';

const ADMIN_KEYS: (keyof AdminPerms)[] = ['setup', 'users', 'customize', 'automation', 'data', 'security', 'massEmail', 'reports', 'viewAll', 'editAll', 'bulk'];
const access = z.enum(['read', 'edit']);
const validTz = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

export default async function admin(api: FastifyInstance): Promise<void> {
  const as = (what: keyof AdminPerms) => (req: any): Ctx => { requireAdmin(req.ctx, what); return req.ctx; };
  const either = (req: any): Ctx => { if (!isAdmin(req.ctx, 'security')) requireAdmin(req.ctx, 'users'); return req.ctx; };
  const users = as('users'), sec = as('security'), setup = as('setup'), data = as('data');
  const permsOfProfile = (pid: number): ProfilePerms => { const p = db.get('SELECT perms FROM profiles WHERE id = ?', [pid]); if (!p) throw bad('Choose a permission profile'); return json(p.perms, { modules: {}, fields: {}, admin: {} } as any); };
  /** Nobody can hand out, or take over, more administration rights than they hold themselves. */
  const POWERFUL: (keyof AdminPerms)[] = ['setup', 'users', 'customize', 'automation', 'data', 'security', 'viewAll', 'editAll'];
  function within(ctx: Ctx, p: ProfilePerms): void { for (const k of POWERFUL) if (p.admin?.[k] && !isAdmin(ctx, k)) throw forbidden('Only a full administrator can do this for someone with administration rights'); }
  const admins = () => db.all('SELECT u.id FROM users u JOIN profiles p ON p.id = u.profile_id WHERE u.active = 1 AND json_extract(p.perms, \'$.admin.setup\') = 1').map((r) => r.id as number);

  /* ---------- people ---------- */
  api.get('/admin/users', async (req: any) => {
    users(req);
    return db.all('SELECT u.id, u.name, u.email, u.title, u.phone, u.timezone, u.role_id AS roleId, u.profile_id AS profileId, u.active, u.available, u.totp_enabled AS twoStep, u.must_change AS invited, u.locked_until AS lockedUntil, u.last_login_at AS lastLogin, u.created_at AS created FROM users u ORDER BY u.active DESC, u.name')
      .map((u) => ({ ...u, active: !!u.active, available: !!u.available, twoStep: !!u.twoStep, invited: !!u.invited, locked: !!u.lockedUntil && u.lockedUntil > now() }));
  });
  const ubody = z.object({ name, email, title: text(120).default(''), phone: text(60).default(''), timezone: z.string().max(60).refine((t) => !t || validTz(t), 'Choose a valid time zone').default(''), roleId: id, profileId: id });
  const tempPassword = () => `${token(6).replace(/[-_]/g, 'x')}-${token(6).replace(/[-_]/g, 'k')}`;
  api.post('/admin/users', async (req: any) => {
    const ctx = users(req), b = parse(ubody.extend({ password: z.string().max(200).optional(), sendEmail: z.boolean().default(false) }), req.body);
    within(ctx, permsOfProfile(b.profileId));
    if (!db.get('SELECT 1 FROM roles WHERE id = ?', [b.roleId])) throw bad('Choose a role', { roleId: 'Missing' });
    if (db.get('SELECT 1 FROM users WHERE email = ?', [b.email])) throw bad('Someone already uses that email address', { email: 'Already used' });
    const pw = b.password || tempPassword(), problem = b.password ? passwordProblem(pw, [b.email.split('@')[0], b.name]) : null;
    if (problem) throw bad(problem, { password: problem });
    const uid = db.insert('users', { email: b.email, name: b.name, title: b.title, phone: b.phone, timezone: b.timezone, role_id: b.roleId, profile_id: b.profileId, password_hash: '!', must_change: 1, created_at: now(), prefs: JSON.stringify({ welcome: true }) });
    await setPassword(uid, pw, true);
    invalidateAccess();
    audit(ctx, 'user.create', { name: b.name, details: { email: b.email } });
    emit({ type: 'meta' });
    if (b.sendEmail && systemMailReady()) systemEmail(b.email, `Your ${org().company} CRM account`, `<p>Hello ${esc(b.name)},</p><p>${esc(ctx.user.name)} has set up a CRM account for you.</p><p>Address: <a href="${baseUrl()}">${baseUrl()}</a><br>Email: ${esc(b.email)}<br>First password: <b>${esc(pw)}</b></p><p>You will choose your own password when you sign in.</p>`);
    return { id: uid, password: pw };
  });
  api.put('/admin/users/:id', async (req: any) => {
    const ctx = users(req), uid = num(req.params.id), u = usersById().get(uid), b = parse(ubody.extend({ available: z.boolean().default(true) }), req.body);
    if (!u) throw notFound();
    within(ctx, permsOfProfile(u.profile_id));
    within(ctx, permsOfProfile(b.profileId));
    if (!db.get('SELECT 1 FROM roles WHERE id = ?', [b.roleId])) throw bad('Choose a role', { roleId: 'Missing' });
    if (db.get('SELECT 1 FROM users WHERE email = ? AND id <> ?', [b.email, uid])) throw bad('Someone already uses that email address', { email: 'Already used' });
    if (!permsOfProfile(b.profileId).admin?.setup && admins().every((x) => x === uid) && u.active) throw bad('This is the only administrator. Make someone else an administrator first.');
    db.update('users', uid, { email: b.email, name: b.name, title: b.title, phone: b.phone, timezone: b.timezone, role_id: b.roleId, profile_id: b.profileId, available: b.available });
    invalidateAccess();
    audit(ctx, 'user.change', { name: b.name, details: { role: b.roleId, profile: b.profileId } });
    emit({ type: 'meta' });
    return { ok: true };
  });
  api.post('/admin/users/:id/reset-password', async (req: any) => {
    const ctx = users(req), uid = num(req.params.id), u = usersById().get(uid);
    if (!u) throw notFound();
    within(ctx, permsOfProfile(u.profile_id));
    if (uid === ctx.user.id) throw bad('Change your own password under My settings');
    const pw = tempPassword();
    await setPassword(uid, pw, true);
    if (req.body?.twoStep) db.run("UPDATE users SET totp_enabled = 0, totp_secret = NULL, recovery = '[]' WHERE id = ?", [uid]);
    endSessions(uid);
    audit(ctx, 'user.reset_password', { name: u.name, details: { twoStepOff: !!req.body?.twoStep } });
    return { password: pw };
  });
  api.post('/admin/users/:id/unlock', async (req: any) => { const ctx = users(req), uid = num(req.params.id); db.run('UPDATE users SET locked_until = NULL, failed = 0 WHERE id = ?', [uid]); audit(ctx, 'user.unlock', { name: userName(uid) }); return { ok: true }; });
  /** Switching someone off signs them out and, if wanted, hands their open work to a colleague. */
  api.post('/admin/users/:id/active', async (req: any) => {
    const ctx = users(req), uid = num(req.params.id), u = usersById().get(uid), b = parse(z.object({ active: z.boolean(), transferTo: maybeId }), req.body);
    if (!u) throw notFound();
    within(ctx, permsOfProfile(u.profile_id));
    if (!b.active && uid === ctx.user.id) throw bad('You cannot switch off your own account');
    if (!b.active && admins().every((x) => x === uid)) throw bad('This is the only administrator');
    if (b.transferTo && (!usersById().get(b.transferTo)?.active || b.transferTo === uid)) throw bad('Choose an active colleague');
    let moved = 0;
    db.tx(() => {
      db.run('UPDATE users SET active = ? WHERE id = ?', [b.active, uid]);
      if (!b.active) {
        endSessions(uid);
        db.run('DELETE FROM api_keys WHERE user_id = ?', [uid]);
        db.run('UPDATE users SET calendar_token = NULL WHERE id = ?', [uid]);
        if (b.transferTo) for (const m of modules()) {
          const open = m.key === 'tasks' ? " AND status NOT IN ('Completed', 'Deferred')" : ['meetings', 'calls'].includes(m.key) ? " AND start_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')" : '';
          moved += db.run(`UPDATE ${table(m.key)} SET owner_id = ?, modified_at = ?, modified_by = ? WHERE owner_id = ? AND deleted_at IS NULL${open}`, [b.transferTo, now(), ctx.user.id, uid]).changes as number;
        }
      }
    });
    invalidateAccess();
    audit(ctx, b.active ? 'user.on' : 'user.off', { name: u.name, details: { moved, to: b.transferTo ? userName(b.transferTo) : undefined } });
    emit({ type: 'meta' });
    return { ok: true, moved };
  });

  /* ---------- roles ---------- */
  api.get('/admin/roles', async (req: any) => { either(req); return db.all('SELECT r.id, r.name, r.parent_id AS parentId, r.share_peers AS sharePeers, r.description, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id AND u.active = 1) AS people FROM roles r ORDER BY r.id').map((r) => ({ ...r, sharePeers: !!r.sharePeers })); });
  const rbody = z.object({ name, parentId: maybeId, sharePeers: z.boolean().default(false), description: text(300).default('') });
  function checkRole(b: z.output<typeof rbody>, self?: number): void {
    if (db.get('SELECT 1 FROM roles WHERE name = ? AND id <> ?', [b.name, self ?? 0])) throw bad('A role with that name already exists', { name: 'Already used' });
    if (b.parentId && !db.get('SELECT 1 FROM roles WHERE id = ?', [b.parentId])) throw bad('Choose who this role reports to');
    for (let p: number | null = b.parentId, i = 0; p && i < 100; i++) { if (p === self) throw bad('A role cannot report to itself or to someone below it'); p = db.value('SELECT parent_id FROM roles WHERE id = ?', [p]) ?? null; }
  }
  const roleRow = (b: z.output<typeof rbody>) => ({ name: b.name, parent_id: b.parentId, share_peers: b.sharePeers, description: b.description });
  api.post('/admin/roles', async (req: any) => { const ctx = sec(req), b = parse(rbody, req.body); checkRole(b); const rid = db.insert('roles', roleRow(b)); invalidateAccess(); audit(ctx, 'role.create', { name: b.name }); return { id: rid }; });
  api.put('/admin/roles/:id', async (req: any) => { const ctx = sec(req), rid = num(req.params.id), b = parse(rbody, req.body); if (!db.get('SELECT 1 FROM roles WHERE id = ?', [rid])) throw notFound(); checkRole(b, rid); db.update('roles', rid, roleRow(b)); invalidateAccess(); audit(ctx, 'role.change', { name: b.name }); return { ok: true }; });
  api.delete('/admin/roles/:id', async (req: any) => {
    const ctx = sec(req), rid = num(req.params.id), r = db.get('SELECT * FROM roles WHERE id = ?', [rid]);
    if (!r) throw notFound();
    if (db.get('SELECT 1 FROM users WHERE role_id = ?', [rid])) throw bad('Move the people in this role to another role first');
    db.tx(() => { db.run('UPDATE roles SET parent_id = ? WHERE parent_id = ?', [r.parent_id, rid]); db.run('DELETE FROM roles WHERE id = ?', [rid]); });
    invalidateAccess(); audit(ctx, 'role.delete', { name: r.name });
    return { ok: true };
  });

  /* ---------- permission profiles ---------- */
  const flags = z.object({ read: z.boolean(), create: z.boolean(), edit: z.boolean(), delete: z.boolean(), import: z.boolean(), export: z.boolean() }).partial();
  const pbody = z.object({ name, description: text(300).default(''), perms: z.object({ modules: z.record(z.string(), flags), fields: z.record(z.string(), z.enum(['hidden', 'readonly'])).default({}), admin: z.partialRecord(z.enum(ADMIN_KEYS as [string]), z.boolean()).default({}) }) });
  function profileRow(ctx: Ctx, raw: any, self?: number): any {
    const b = parse(pbody, raw);
    within(ctx, b.perms as any);
    if (db.get('SELECT 1 FROM profiles WHERE name = ? AND id <> ?', [b.name, self ?? 0])) throw bad('A profile with that name already exists', { name: 'Already used' });
    const p: any = { modules: {}, fields: {}, admin: Object.fromEntries(Object.entries(b.perms.admin).filter(([, v]) => v)) };
    for (const [m, f] of Object.entries(b.perms.modules)) if (m === '*' || hasModule(m)) p.modules[m] = f.read ? f : { read: false };
    for (const [k, v] of Object.entries(b.perms.fields)) { const [m, f] = k.split('.'); if (hasModule(m) && getField(m, f) && f !== 'name') p.fields[k] = v; }
    return { name: b.name, description: b.description, perms: JSON.stringify(p) };
  }
  api.get('/admin/profiles', async (req: any) => { either(req); return db.all('SELECT p.*, (SELECT COUNT(*) FROM users u WHERE u.profile_id = p.id AND u.active = 1) AS people FROM profiles p ORDER BY p.system DESC, p.name').map((p) => ({ id: p.id, name: p.name, description: p.description, system: !!p.system, perms: json(p.perms, {}), people: p.people })); });
  api.post('/admin/profiles', async (req: any) => { const ctx = sec(req), v = profileRow(ctx, req.body), pid = db.insert('profiles', v); invalidateAccess(); audit(ctx, 'profile.create', { name: v.name }); return { id: pid }; });
  api.put('/admin/profiles/:id', async (req: any) => {
    const ctx = sec(req), pid = num(req.params.id), p = db.get('SELECT * FROM profiles WHERE id = ?', [pid]);
    if (!p) throw notFound();
    within(ctx, permsOfProfile(pid));
    const v = profileRow(ctx, req.body, pid);
    if (p.system && (p.name !== v.name || !JSON.parse(v.perms).admin.setup)) throw bad('The Administrator profile keeps its name and full access');
    if (permsOfProfile(pid).admin?.setup && !JSON.parse(v.perms).admin.setup && admins().every((a) => usersById().get(a)?.profile_id === pid)) throw bad('Nobody would be left to administer the CRM');
    db.update('profiles', pid, p.system ? { description: v.description } : v);
    invalidateAccess(); audit(ctx, 'profile.change', { name: v.name }); emit({ type: 'meta' });
    return { ok: true };
  });
  api.delete('/admin/profiles/:id', async (req: any) => {
    const ctx = sec(req), pid = num(req.params.id), p = db.get('SELECT * FROM profiles WHERE id = ?', [pid]);
    if (!p) throw notFound();
    if (p.system) throw bad('The Administrator profile cannot be deleted');
    if (db.get('SELECT 1 FROM users WHERE profile_id = ?', [pid])) throw bad('Move the people with this profile to another one first');
    within(ctx, permsOfProfile(pid));
    db.run('DELETE FROM profiles WHERE id = ?', [pid]);
    invalidateAccess(); audit(ctx, 'profile.delete', { name: p.name });
    return { ok: true };
  });

  /* ---------- groups ---------- */
  api.get('/admin/groups', async (req: any) => { either(req); return db.all('SELECT * FROM user_groups ORDER BY name').map((g) => { const members = json(g.members, []); return { id: g.id, name: g.name, description: g.description, members, people: expandPeople(members).length }; }); });
  const gbody = z.object({ name, description: text(300).default(''), members: people.default([]) });
  const groupRow = (raw: any, self = 0) => { const b = parse(gbody, raw); if (db.get('SELECT 1 FROM user_groups WHERE name = ? AND id <> ?', [b.name, self])) throw bad('A group with that name already exists'); if (b.members.some((m) => m.type === 'group' && m.id === self)) throw bad('A group cannot contain itself'); return { ...b, members: JSON.stringify(b.members) }; };
  api.post('/admin/groups', async (req: any) => { const ctx = users(req), v = groupRow(req.body), gid = db.insert('user_groups', v); invalidateAccess(); audit(ctx, 'group.create', { name: v.name }); return { id: gid }; });
  api.put('/admin/groups/:id', async (req: any) => { const ctx = users(req), gid = num(req.params.id), v = groupRow(req.body, gid); if (!db.update('user_groups', gid, v)) throw notFound(); invalidateAccess(); audit(ctx, 'group.change', { name: v.name }); return { ok: true }; });
  api.delete('/admin/groups/:id', async (req: any) => { const ctx = users(req), gid = num(req.params.id), n = db.value('SELECT name FROM user_groups WHERE id = ?', [gid]); db.run('DELETE FROM user_groups WHERE id = ?', [gid]); invalidateAccess(); audit(ctx, 'group.delete', { name: String(n) }); return { ok: true }; });
  /** Names for the people picker; anyone who can set up sharing or automation needs these. */
  api.get('/people-options', async () => ({ users: [...usersById().values()].filter((u) => u.active).map((u) => ({ id: u.id, name: u.name })), roles: db.all('SELECT id, name FROM roles ORDER BY id'), groups: db.all('SELECT id, name FROM user_groups ORDER BY name'), territories: db.all('SELECT id, name FROM territories ORDER BY name') }));

  /* ---------- sharing ---------- */
  api.get('/admin/sharing', async (req: any) => { sec(req); return { defaults: modules().map((m) => ({ module: m.key, plural: m.plural, sharing: m.sharing })), rules: db.all('SELECT * FROM sharing_rules ORDER BY module, id').map((r) => ({ id: r.id, module: r.module, name: r.name, from: json(r.from_who, null), cond: json(r.cond, null), to: json(r.to_who, []), access: r.access })) }; });
  api.put('/admin/sharing/defaults', async (req: any) => {
    const ctx = sec(req), b = parse(z.record(z.string(), z.enum(['private', 'read', 'edit'])), req.body);
    db.tx(() => { for (const [m, v] of Object.entries(b)) if (hasModule(m)) db.run('UPDATE modules SET sharing = ? WHERE key = ?', [v, m]); });
    invalidateMeta(); invalidateAccess(); audit(ctx, 'sharing.defaults', { details: b }); emit({ type: 'meta' });
    return { ok: true };
  });
  const shbody = z.object({ module: z.string(), name, from: people.nullish(), cond: filter.nullish(), to: people.min(1), access });
  const shareRow = (raw: any) => { const b = parse(shbody, raw); getModule(b.module); if (!b.from?.length && !b.cond?.rules.length) throw bad('Say whose records, or which records, should be shared'); if (b.cond) compileFilter(b.module, b.cond, systemCtx()); return { module: b.module, name: b.name, from_who: b.from?.length ? JSON.stringify(b.from) : null, cond: b.cond?.rules.length ? JSON.stringify(b.cond) : null, to_who: JSON.stringify(b.to), access: b.access }; };
  api.post('/admin/sharing/rules', async (req: any) => { const ctx = sec(req), v = shareRow(req.body), sid = db.insert('sharing_rules', v); invalidateAccess(); audit(ctx, 'sharing.create', { module: v.module, name: v.name }); return { id: sid }; });
  api.put('/admin/sharing/rules/:id', async (req: any) => { const ctx = sec(req), v = shareRow(req.body); if (!db.update('sharing_rules', num(req.params.id), v)) throw notFound(); invalidateAccess(); audit(ctx, 'sharing.change', { module: v.module, name: v.name }); return { ok: true }; });
  api.delete('/admin/sharing/rules/:id', async (req: any) => { const ctx = sec(req), sid = num(req.params.id), r = db.get('SELECT * FROM sharing_rules WHERE id = ?', [sid]); if (!r) throw notFound(); db.run('DELETE FROM sharing_rules WHERE id = ?', [sid]); invalidateAccess(); audit(ctx, 'sharing.delete', { module: r.module, name: r.name }); return { ok: true }; });

  /* ---------- territories ---------- */
  api.get('/admin/territories', async (req: any) => { sec(req); return db.all("SELECT t.*, (SELECT COUNT(*) FROM m_accounts a WHERE a.territory_id = t.id AND a.deleted_at IS NULL) AS accounts, (SELECT COUNT(*) FROM m_deals d WHERE d.territory_id = t.id AND d.deleted_at IS NULL) AS deals FROM territories t ORDER BY t.position, t.id").map((t) => ({ id: t.id, name: t.name, parentId: t.parent_id, managerId: t.manager_id, members: json(t.members, []), rules: json(t.rules, {}), accounts: t.accounts, deals: t.deals })); });
  const tbody = z.object({ name, parentId: maybeId, managerId: maybeId, members: z.array(id).max(500).default([]), rules: z.record(z.string(), filter).default({}) });
  const terrRow = (raw: any, self = 0) => {
    const b = parse(tbody, raw);
    if (db.get('SELECT 1 FROM territories WHERE name = ? AND id <> ?', [b.name, self])) throw bad('A territory with that name already exists');
    for (let p: number | null = b.parentId, i = 0; p && i < 100; i++) { if (p === self) throw bad('A territory cannot sit inside itself'); p = db.value('SELECT parent_id FROM territories WHERE id = ?', [p]) ?? null; }
    for (const [m, f] of Object.entries(b.rules)) { if (!getField(m, 'territory_id')) throw bad('That module does not use territories'); compileFilter(m, f, systemCtx()); }
    return { name: b.name, parent_id: b.parentId, manager_id: b.managerId, members: JSON.stringify(b.members), rules: JSON.stringify(b.rules) };
  };
  const terrChanged = (ctx: Ctx, what: string, label: string) => { invalidateTerritories(); invalidateAccess(); audit(ctx, `territory.${what}`, { name: label }); };
  api.post('/admin/territories', async (req: any) => { const ctx = sec(req), v = terrRow(req.body), tid = db.insert('territories', v); terrChanged(ctx, 'create', v.name); return { id: tid }; });
  api.put('/admin/territories/:id', async (req: any) => { const ctx = sec(req), tid = num(req.params.id), v = terrRow(req.body, tid); if (!db.update('territories', tid, v)) throw notFound(); terrChanged(ctx, 'change', v.name); return { ok: true }; });
  api.delete('/admin/territories/:id', async (req: any) => {
    const ctx = sec(req), tid = num(req.params.id), t = db.get('SELECT * FROM territories WHERE id = ?', [tid]);
    if (!t) throw notFound();
    db.tx(() => { for (const m of modules()) if (getField(m.key, 'territory_id')) db.run(`UPDATE ${table(m.key)} SET territory_id = NULL WHERE territory_id = ?`, [tid]); db.run('UPDATE territories SET parent_id = ? WHERE parent_id = ?', [t.parent_id, tid]); db.run('DELETE FROM territories WHERE id = ?', [tid]); });
    terrChanged(ctx, 'delete', t.name);
    return { ok: true };
  });
  api.post('/admin/territories/apply', async (req: any) => { const ctx = sec(req); let n = 0; for (const m of modules()) if (getField(m.key, 'territory_id')) n += await applyTerritories(systemCtx(), m.key); audit(ctx, 'territory.apply', { details: { changed: n } }); return { changed: n }; });

  /* ---------- company, security and document settings ---------- */
  const HM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
  const orgBody = z.object({
    company: name, tagline: text(200), address: text(1000), email: z.union([z.literal(''), email]), phone: text(60), website: text(300), taxId: text(60), timezone: z.string().refine(validTz, 'Choose a valid time zone'), locale: z.string().regex(/^[A-Za-z0-9-]{2,20}$/), dateFormat: z.enum(['dmy', 'mdy', 'ymd']), weekStart: z.number().int().min(0).max(6), fiscalStart: z.number().int().min(1).max(12),
    businessHours: z.object({ days: z.array(z.number().int().min(0).max(6)).min(1), start: HM, end: HM }).refine((b) => b.end > b.start, 'Closing time must be after opening time'), holidays: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(200),
    baseUrl: z.union([z.literal(''), z.string().trim().max(300).regex(/^https?:\/\/[^\s/]+$/i, 'Enter an address such as https://crm.example.com')]), accent: z.enum(Object.keys(ACCENTS) as [string]), terms: text(5000), footer: text(1000), logoFileId: maybeId,
  }).partial();
  const SETTINGS: Record<string, { who: keyof AdminPerms; schema: z.ZodType; read: () => any; check?: (ctx: Ctx, v: any) => void }> = {
    org: { who: 'setup', schema: orgBody, read: org },
    security: { who: 'security', schema: z.object({ sessionHours: z.number().int().min(1).max(8760), idleMinutes: z.number().int().min(0).max(10080), require2fa: z.boolean(), allowedIps: z.array(z.string().trim().min(1).max(60)).max(200), maxFailed: z.number().int().min(3).max(50), lockMinutes: z.number().int().min(1).max(1440), auditDays: z.number().int().min(0).max(3650), exportAdminsOnly: z.boolean() }).partial(), read: security, check: (ctx, v) => checkIpList(v.allowedIps ?? [], ctx.ip) },
    backup: { who: 'data', schema: z.object({ enabled: z.boolean(), hour: z.number().int().min(0).max(23), keep: z.number().int().min(1).max(365), extraDir: text(500) }).partial(), read: () => getSetting('backup'), check: (_c, v) => { if (v.extraDir) { try { fs.mkdirSync(v.extraDir, { recursive: true }); fs.accessSync(v.extraDir, fs.constants.W_OK); } catch { throw bad('That folder cannot be written to', { extraDir: 'Not writable' }); } } } },
    mail: { who: 'setup', schema: z.object({ syncMinutes: z.number().int().min(1).max(1440), tracking: z.boolean() }).partial(), read: () => ({ syncMinutes: 5, tracking: true, ...getSetting('mail', {}) }) },
    pdf: { who: 'setup', schema: z.object({ titles: z.record(z.string(), text(60)), showCode: z.boolean(), showDiscount: z.boolean(), showTax: z.boolean(), showSignature: z.boolean(), footer: text(500) }).partial(), read: pdfSettings },
    portal: { who: 'setup', schema: z.object({ enabled: z.boolean(), welcome: text(1000), cases: z.boolean(), quotes: z.boolean(), invoices: z.boolean(), solutions: z.boolean(), companyWide: z.boolean() }).partial(), read: portalSettings },
    values: { who: 'setup', schema: z.object({ list: z.array(z.object({ key: z.string().max(60).default(''), label: name, value: text(2000) })).max(100) }), read: () => ({ list: ownValues() }), check: (_c, v) => {
      const used = new Set<string>(v.list.map((x: any) => x.key).filter(Boolean)), labels = new Set<string>();
      for (const x of v.list) {
        if (labels.has(x.label.toLowerCase())) throw bad(`“${x.label}” is there twice`);
        labels.add(x.label.toLowerCase());
        if (/^[a-z0-9_]+$/.test(x.key)) continue; // the name in templates stays when the label changes
        const k = x.label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'value';
        x.key = k; for (let n = 2; used.has(x.key); n++) x.key = `${k}_${n}`;
        used.add(x.key);
      }
    } },
    payments: { who: 'setup', schema: z.object({ url: z.union([z.literal(''), z.string().trim().max(1000).regex(/^https:\/\/[^\s]+$/i, 'The link must start with https://').refine((u) => !/[{}]/.test(u.replace(/\{?\{(number|amount|currency)\}\}?/g, '')), 'Only {number}, {amount} and {currency} can be filled in')]) }), read: () => ({ url: '', ...getSetting('payments', {}) }) },
  };
  const section = (k: string) => { const s = SETTINGS[k]; if (!s) throw notFound(); return s; };
  api.get('/admin/settings/:key', async (req: any) => { const s = section(req.params.key); requireAdmin(req.ctx, s.who); return s.read(); });
  api.put('/admin/settings/:key', async (req: any) => {
    const { key } = req.params, s = section(key), ctx: Ctx = req.ctx;
    requireAdmin(ctx, s.who);
    const before = s.read(), v: any = { ...before, ...(parse(s.schema, req.body) as any) };
    s.check?.(ctx, v);
    if (key === 'org') v.currency = before.currency;
    setSetting(key, v);
    audit(ctx, 'settings.change', { name: key, details: Object.keys(req.body ?? {}).filter((k) => JSON.stringify(before[k]) !== JSON.stringify(v[k])) });
    emit({ type: 'meta' });
    return { ok: true };
  });
  api.post('/admin/logo', async (req: any) => {
    const ctx = setup(req), f = await req.file();
    if (!f) throw bad('Choose a picture');
    const fid = await saveStream(f.file, f.filename, ctx.user.id);
    if (!['image/png', 'image/jpeg'].includes(getFile(fid)!.mime)) throw bad('The logo must be a PNG or JPG picture');
    setSetting('org', { ...org(), logoFileId: fid });
    audit(ctx, 'settings.change', { name: 'logo' }); emit({ type: 'meta' });
    return { id: fid };
  });

  /* ---------- currencies ---------- */
  api.get('/admin/currencies', async (req: any) => { setup(req); return { base: org().currency, list: db.all('SELECT * FROM currencies WHERE active = 1 OR rate <> 1 OR code = ? ORDER BY code = ? DESC, code', [org().currency, org().currency]).map((c) => ({ ...c, active: !!c.active })), all: CURRENCIES.map(([code, n, symbol]) => ({ code, name: n, symbol })) }; });
  api.put('/admin/currencies/:code', async (req: any) => {
    const ctx = setup(req), code = String(req.params.code).toUpperCase(), c = CURRENCIES.find(([x]) => x === code), b = parse(z.object({ rate: z.number().positive().max(1e9), active: z.boolean().default(true) }), req.body);
    if (!c) throw bad('Unknown currency');
    if (code === org().currency && (b.rate !== 1 || !b.active)) throw bad('Your main currency always has a rate of 1');
    db.run('INSERT INTO currencies (code, name, symbol, rate, active) VALUES (?, ?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET rate = excluded.rate, active = excluded.active', [code, c[1], c[2], b.rate, b.active]);
    audit(ctx, 'currency.change', { name: code, details: b }); emit({ type: 'meta' });
    return { ok: true };
  });

  /* ---------- connections ---------- */
  const HIDDEN = '••••••••';
  api.get('/admin/integrations', async (req: any) => {
    setup(req);
    const s = getSecret<Smtp>('smtp'), c = getSecret<ChatConfig>('chat'), t = getSecret<TwilioConfig>('twilio'), a = getSecret<AiConfig>('ai'), ms = getSecret<MicrosoftApp>('microsoft'), sender = s ? null : companySender();
    return {
      microsoft: ms && { ...ms, secret: HIDDEN }, sender: sender && sender.smtp.fromEmail,
      smtp: s && { ...s, pass: s.pass ? HIDDEN : '' }, chat: c && { kind: c.kind, url: c.url.replace(/^(https:\/\/[^/]+\/).*/, '$1…') }, twilio: t && { ...t, token: HIDDEN, hook: `${baseUrl()}/hooks/twilio` },
      ai: a && { ...a, apiKey: a.apiKey ? HIDDEN : '' }, defaultModel: DEFAULT_MODEL, webhookSecret: webhookSecret(), baseUrl: baseUrl(), api: `${baseUrl()}/api`,
    };
  });
  const saveSecret = (ctx: Ctx, k: string, v: any) => { setSecret(k, v); audit(ctx, v ? 'integration.connect' : 'integration.disconnect', { name: k }); emit({ type: 'meta' }); };
  api.put('/admin/integrations/smtp', async (req: any) => {
    const ctx = setup(req), old = getSecret<Smtp>('smtp'), b: any = parse(smtpSchema, req.body);
    if (b.pass === HIDDEN) b.pass = old?.pass ?? '';
    try { await testSmtp(b); } catch (e) { throw bad(mailError(e)); }
    saveSecret(ctx, 'smtp', b);
    return { ok: true };
  });
  api.post('/admin/integrations/smtp/test', async (req: any) => { const ctx = setup(req); if (!systemMailReady()) throw bad('Connect a mail server first'); systemEmail(ctx.user.email, 'Test email from your CRM', '<p>It works. Your CRM can send email.</p>'); return { to: ctx.user.email }; });
  api.put('/admin/integrations/chat', async (req: any) => {
    const ctx = setup(req), b = parse(z.object({ kind: z.enum(['slack', 'teams', 'google']), url: z.string().trim().max(1000) }), req.body), old = getSecret<ChatConfig>('chat');
    const c = { kind: b.kind, url: b.url.endsWith('…') && old ? old.url : b.url };
    checkUrl(c.url);
    try { await postChat(c, `Connected to ${org().company} CRM.`); } catch (e: any) { throw bad(`The chat service did not accept the message: ${e.message}`, { url: 'Did not work' }); }
    saveSecret(ctx, 'chat', c);
    return { ok: true };
  });
  api.put('/admin/integrations/twilio', async (req: any) => {
    const ctx = setup(req), b: any = parse(z.object({ sid: z.string().trim().regex(/^AC[0-9a-f]{32}$/i, 'The Account SID starts with AC and has 34 characters'), token: z.string().trim().min(8).max(100), from: z.string().trim().regex(/^\+[1-9]\d{6,14}$/, 'Enter the number like +14155550123'), whatsappFrom: z.union([z.literal(''), z.string().trim().regex(/^\+[1-9]\d{6,14}$/, 'Enter the number like +14155550123')]).optional() }), req.body), old = getSecret<TwilioConfig>('twilio');
    if (b.token === HIDDEN) b.token = old?.token ?? '';
    const r = await request(`https://api.twilio.com/2010-04-01/Accounts/${b.sid}.json`, { headers: { authorization: `Basic ${Buffer.from(`${b.sid}:${b.token}`).toString('base64')}` } }).catch((e) => { throw bad(`Twilio could not be reached: ${e.message}`); });
    if (r.status !== 200) throw bad('Twilio did not accept those details', { token: 'Not accepted' });
    saveSecret(ctx, 'twilio', b);
    return { ok: true };
  });
  api.put('/admin/integrations/microsoft', async (req: any) => {
    const ctx = setup(req), old = getSecret<MicrosoftApp>('microsoft'), guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    const b = parse(z.object({ clientId: z.string().trim().regex(guid, 'It looks like 1a2b3c4d-0000-0000-0000-000000000000'), secret: z.string().trim().min(8, 'Copy the secret’s “Value”').max(200).refine((s) => !guid.test(s), 'That is the secret’s ID. Copy its “Value” instead'), tenant: z.string().trim().max(120).regex(/^[a-z0-9.-]*$/i, 'Copy the “Directory (tenant) ID”').default('') }), req.body);
    if (b.secret === HIDDEN) b.secret = old?.secret ?? '';
    saveSecret(ctx, 'microsoft', b);
    return { ok: true };
  });
  api.put('/admin/integrations/ai', async (req: any) => {
    const ctx = setup(req), old = getSecret<AiConfig>('ai'), b: any = parse(z.object({ provider: z.enum(['claude', 'ollama']), apiKey: z.string().trim().max(300).optional(), model: z.string().trim().max(120).optional(), url: z.string().trim().max(300).optional(), includePersonal: z.boolean().default(false) }), req.body);
    if (b.apiKey === HIDDEN) b.apiKey = old?.apiKey;
    if (b.provider === 'claude' && !b.apiKey) throw bad('Enter your API key', { apiKey: 'Missing' });
    if (b.provider === 'ollama' && (!/^https?:\/\//.test(b.url ?? '') || !b.model)) throw bad('Enter the address and model of your Ollama server');
    try { await testAi(b); } catch (e: any) { throw bad(`That did not work: ${e.message}`); }
    saveSecret(ctx, 'ai', b);
    return { ok: true };
  });
  api.delete('/admin/integrations/:key', async (req: any) => { const ctx = setup(req); if (!['smtp', 'chat', 'twilio', 'ai', 'microsoft'].includes(req.params.key)) throw notFound(); saveSecret(ctx, req.params.key, null); return { ok: true }; });

  /* ---------- writing assistant ---------- */
  const ai = (ctx: Ctx) => { if (!aiReady()) throw bad('The assistant is not connected. An administrator can do that under Settings → Connections.'); if (limited(`ai:${ctx.user.id}`, 60, 3600)) throw new AppError(429, 'You have used the assistant a lot this hour. Try again later.'); };
  const long = { config: { reads: true } };
  api.post('/assistant/summary', long, async (req: any) => { ai(req.ctx); const b = parse(z.object({ module: z.string(), id }), req.body); return { text: await summarise(req.ctx, b.module, b.id) }; });
  api.post('/assistant/email', long, async (req: any) => { ai(req.ctx); const b = parse(z.object({ module: z.string(), id, goal: text(1000).default('') }), req.body); return draftEmail(req.ctx, b.module, b.id, b.goal); });
  api.post('/assistant/rewrite', long, async (req: any) => { ai(req.ctx); const b = parse(z.object({ text: z.string().min(1).max(20000), how: z.string() }), req.body); return { text: await rewrite(req.ctx, b.text, b.how) }; });
  api.post('/assistant/ask', long, async (req: any) => { ai(req.ctx); const b = parse(z.object({ question: z.string().trim().min(3).max(500) }), req.body); return toFilter(req.ctx, b.question); });

  /* ---------- web forms ---------- */
  const fbody = z.object({
    name, module: z.string(), active: z.boolean().default(true), fields: z.array(z.object({ key: z.string().max(80), label: text(120).optional(), help: text(300).optional(), required: z.boolean().optional(), hidden: z.boolean().optional(), value: z.any().optional() })).min(1).max(60),
    settings: z.object({ title: text(200), intro: text(2000), button: text(60), thanks: text(1000), redirect: z.union([z.literal(''), z.string().trim().max(1000).regex(/^https?:\/\//i, 'Must start with https://')]), accent: text(20), ownerId: maybeId, approval: z.boolean(), replyTemplateId: maybeId, notify: z.array(id).max(50), tags: z.array(z.string().trim().min(1).max(40)).max(10), onDuplicate: z.enum(['create', 'update']), consent: text(500), campaignId: maybeId, allowFile: z.boolean() }).partial().default({}),
  });
  function formRow(raw: any): any {
    const b = parse(fbody, raw), m = getModule(b.module), keys = new Set(b.fields.map((f) => f.key));
    if (keys.size !== b.fields.length) throw bad('A field appears twice');
    for (const f of b.fields) { const fd = getField(b.module, f.key); if (!fd || fd.readonly || fd.encrypted || !FORM_TYPES.has(fd.type)) throw bad(`“${f.label ?? f.key}” cannot be used on a web form`); }
    const missing = m.fields.find((f) => f.required && !f.readonly && f.defaultValue === null && !keys.has(f.key) && f.type !== 'user' && !(b.module === 'deals' && ['stage', 'pipeline'].includes(f.key)));
    if (missing) throw bad(`Add “${missing.label}” to the form: every ${m.label.toLowerCase()} needs it`);
    return { name: b.name, module: b.module, active: b.active, fields: JSON.stringify(b.fields), settings: JSON.stringify({ ...FORM_DEFAULTS, ...b.settings }) };
  }
  api.get('/admin/webforms', async (req: any) => { as('automation')(req); return db.all("SELECT f.*, (SELECT COUNT(*) FROM webform_entries e WHERE e.form_id = f.id AND e.status = 'pending') AS waiting FROM webforms f ORDER BY f.id DESC").map((f) => ({ id: f.id, name: f.name, module: f.module, active: !!f.active, fields: json(f.fields, []), settings: { ...FORM_DEFAULTS, ...json<any>(f.settings, {}) }, visits: f.visits, submissions: f.submissions, waiting: f.waiting, url: `${baseUrl()}/f/${f.token}`, embed: `<script src="${baseUrl()}/embed.js" data-form="${f.token}" data-title="${esc(f.name)}"></script>` })); });
  api.post('/admin/webforms', async (req: any) => { const ctx = as('automation')(req), v = formRow(req.body), fid = db.insert('webforms', { ...v, token: token(12), created_by: ctx.user.id, created_at: now() }); audit(ctx, 'webform.create', { name: v.name, module: v.module }); return { id: fid }; });
  api.put('/admin/webforms/:id', async (req: any) => { const ctx = as('automation')(req), v = formRow(req.body); if (!db.update('webforms', num(req.params.id), v)) throw notFound(); audit(ctx, 'webform.change', { name: v.name, module: v.module }); return { ok: true }; });
  api.delete('/admin/webforms/:id', async (req: any) => { const ctx = as('automation')(req), fid = num(req.params.id), f = db.get('SELECT * FROM webforms WHERE id = ?', [fid]); if (!f) throw notFound(); db.run('DELETE FROM webforms WHERE id = ?', [fid]); audit(ctx, 'webform.delete', { name: f.name, module: f.module }); return { ok: true }; });
  api.get('/admin/webforms/:id/entries', async (req: any) => {
    const ctx = as('automation')(req), fid = num(req.params.id), f = db.get('SELECT * FROM webforms WHERE id = ?', [fid]);
    if (!f) throw notFound();
    need(ctx, f.module, 'read');
    const days = db.all("SELECT substr(at, 1, 10) AS day, COUNT(*) AS n FROM webform_entries WHERE form_id = ? AND at >= ? GROUP BY 1 ORDER BY 1", [fid, new Date(Date.now() - 30 * 864e5).toISOString()]);
    const sources = db.all("SELECT COALESCE(NULLIF(referrer, ''), 'Direct') AS source, COUNT(*) AS n FROM webform_entries WHERE form_id = ? GROUP BY 1 ORDER BY n DESC LIMIT 10", [fid]);
    return { rows: db.all('SELECT * FROM webform_entries WHERE form_id = ? ORDER BY status = \'pending\' DESC, id DESC LIMIT 200', [fid]).map((e) => { const { _file, ...d } = json<any>(e.data, {}); return { id: e.id, at: e.at, status: e.status, recordId: e.record_id, referrer: e.referrer, file: !!_file, data: Object.entries(d).filter(([k]) => !k.startsWith('_')).map(([k, v]) => ({ label: getField(f.module, k)?.label ?? k, value: v })) }; }), days, sources };
  });
  api.post('/admin/webform-entries/:id', async (req: any) => { const ctx = as('automation')(req), b = parse(z.object({ approve: z.boolean() }), req.body); return { recordId: decideEntry(ctx, num(req.params.id), b.approve) }; });

  /* ---------- booking pages: everyone can have their own ---------- */
  const bbody = z.object({ slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/, 'Use at least three letters, numbers or dashes'), userId: id, title: name, description: text(1000).default(''), duration: z.number().int().min(5).max(480), buffer: z.number().int().min(0).max(240).default(0), noticeHours: z.number().int().min(0).max(720).default(4), daysAhead: z.number().int().min(1).max(365).default(21), hours: z.record(z.enum(['0', '1', '2', '3', '4', '5', '6']), z.array(z.tuple([HM, HM])).max(6)).or(z.partialRecord(z.enum(['0', '1', '2', '3', '4', '5', '6']), z.array(z.tuple([HM, HM])).max(6))), location: text(300).default(''), active: z.boolean().default(true) });
  function bookRow(ctx: Ctx, raw: any, self = 0): any {
    const b = parse(bbody, raw);
    if (b.userId !== ctx.user.id && !isAdmin(ctx, 'users')) throw forbidden('You can only set up your own booking page');
    if (!usersById().get(b.userId)?.active) throw bad('Choose an active person');
    if (db.get('SELECT 1 FROM booking_pages WHERE slug = ? AND id <> ?', [b.slug, self])) throw bad('That web address is already taken', { slug: 'Already used' });
    if (Object.values(b.hours).some((d: any) => d.some(([a, z]: string[]) => z <= a))) throw bad('Each time range must end after it starts');
    return { slug: b.slug, user_id: b.userId, title: b.title, description: b.description, duration: b.duration, buffer: b.buffer, notice_hours: b.noticeHours, days_ahead: b.daysAhead, hours: JSON.stringify(b.hours), location: b.location, active: b.active };
  }
  const ownPage = (ctx: Ctx, bid: number) => { const p = db.get('SELECT * FROM booking_pages WHERE id = ?', [bid]); if (!p || (p.user_id !== ctx.user.id && !isAdmin(ctx, 'users'))) throw notFound(); return p; };
  api.get('/booking-pages', async (req: any) => db.all('SELECT * FROM booking_pages WHERE user_id = ? OR ? ORDER BY id', [req.ctx.user.id, isAdmin(req.ctx, 'users')]).map((p) => ({ id: p.id, slug: p.slug, userId: p.user_id, user: userName(p.user_id), title: p.title, description: p.description, duration: p.duration, buffer: p.buffer, noticeHours: p.notice_hours, daysAhead: p.days_ahead, hours: json(p.hours, {}), location: p.location, active: !!p.active, url: `${baseUrl()}/book/${p.slug}` })));
  api.post('/booking-pages', async (req: any) => { const v = bookRow(req.ctx, req.body), bid = db.insert('booking_pages', v); audit(req.ctx, 'booking.create', { name: v.title }); return { id: bid }; });
  api.put('/booking-pages/:id', async (req: any) => { const p = ownPage(req.ctx, num(req.params.id)), v = bookRow(req.ctx, req.body, p.id); db.update('booking_pages', p.id, v); audit(req.ctx, 'booking.change', { name: v.title }); return { ok: true }; });
  api.delete('/booking-pages/:id', async (req: any) => { const p = ownPage(req.ctx, num(req.params.id)); db.run('DELETE FROM booking_pages WHERE id = ?', [p.id]); audit(req.ctx, 'booking.delete', { name: p.title }); return { ok: true }; });

  /* ---------- customer portal ---------- */
  api.get('/contacts/:id/portal', async (req: any) => { const cid = num(req.params.id); needRecord(req.ctx, 'contacts', cid); const p = db.get('SELECT email, active, last_login_at, password_hash IS NOT NULL AS joined, created_at FROM portal_users WHERE contact_id = ?', [cid]); return { enabled: portalSettings().enabled, user: p ? { ...p, active: !!p.active, joined: !!p.joined } : null }; });
  api.post('/contacts/:id/portal', async (req: any) => { const cid = num(req.params.id); needRecord(req.ctx, 'contacts', cid, 'edit'); if (!portalSettings().enabled) throw bad('Switch on the customer portal in Settings first'); return { url: invitePortal(req.ctx, cid), emailed: systemMailReady() }; });
  api.delete('/contacts/:id/portal', async (req: any) => { const cid = num(req.params.id); needRecord(req.ctx, 'contacts', cid, 'edit'); db.run('DELETE FROM portal_users WHERE contact_id = ?', [cid]); audit(req.ctx, 'portal.remove', { module: 'contacts', recordId: cid }); return { ok: true }; });

  /* ---------- notifications ---------- */
  api.get('/notifications', async (req: any) => { const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER; return db.all('SELECT * FROM notifications WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT 40', [req.ctx.user.id, before]).map((n) => ({ ...n, read: !!n.read })); });
  api.post('/notifications/read', async (req: any) => { const b = parse(z.object({ ids: z.array(id).max(500).optional() }), req.body); if (b.ids) for (const n of b.ids) db.run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', [n, req.ctx.user.id]); else db.run('UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0', [req.ctx.user.id]); return { unread: Number(db.value('SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read = 0', [req.ctx.user.id])) }; });

  /* ---------- audit log ---------- */
  const auditWhere = (q: any) => {
    const w: string[] = ['1 = 1'], p: any[] = [];
    if (Number(q.user)) { w.push('user_id = ?'); p.push(Number(q.user)); }
    if (q.action) { w.push('action LIKE ?'); p.push(String(q.action).slice(0, 60).replace(/[%_]/g, '') + '%'); }
    if (q.module) { w.push('module = ?'); p.push(String(q.module)); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.from ?? '')) { w.push('at >= ?'); p.push(q.from); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.to ?? '')) { w.push('at < ?'); p.push(q.to + 'T23:59:59.999Z'); }
    if (q.q) { w.push('name LIKE ?'); p.push(`%${String(q.q).slice(0, 100).replace(/[%_]/g, '')}%`); }
    return { sql: w.join(' AND '), p };
  };
  api.get('/admin/audit', async (req: any) => { sec(req); const w = auditWhere(req.query), before = Number(req.query.before) || Number.MAX_SAFE_INTEGER; const rows = db.all(`SELECT * FROM audit_log WHERE ${w.sql} AND id < ? ORDER BY id DESC LIMIT 101`, [...w.p, before]); return { rows: rows.slice(0, 100).map((r) => ({ ...r, user: r.user_id ? userName(r.user_id) : 'System', details: json(r.details, null) })), more: rows.length > 100 }; });
  api.get('/admin/audit.csv', async (req: any, reply) => {
    const ctx = sec(req), w = auditWhere(req.query);
    audit(ctx, 'audit.export');
    const rows = db.all(`SELECT * FROM audit_log WHERE ${w.sql} ORDER BY id DESC LIMIT 100000`, w.p);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="audit-log.csv"').send('\ufeff' + [['Time', 'Person', 'Address', 'Action', 'Module', 'Record', 'Name', 'Details'], ...rows.map((r) => [r.at, r.user_id ? userName(r.user_id) : 'System', r.ip, r.action, r.module, r.record_id, r.name, r.details])].map((l) => l.map(csvCell).join(',')).join('\r\n'));
  });

  /* ---------- backups and system ---------- */
  api.get('/admin/backups', async (req: any) => { data(req); return { settings: getSetting('backup'), list: listBackups(), error: getSetting('backupError', null), folder: config.backupDir }; });
  api.post('/admin/backups', async (req: any) => { const ctx = data(req), bid = await createBackup('manual'); audit(ctx, 'backup.create', { name: bid }); return { id: bid }; });
  api.delete('/admin/backups/:id', async (req: any) => { const ctx = data(req); setup(req); deleteBackup(req.params.id); audit(ctx, 'backup.delete', { name: req.params.id }); return { ok: true }; });
  /** A backup holds everything, so only full administrators who confirm their password can take one away. */
  api.post('/admin/backups/:id/download', async (req: any, reply) => {
    const ctx = setup(req), b = parse(z.object({ password: z.string(), passphrase: z.string().max(200).optional() }), req.body);
    await confirmPassword(ctx, b.password);
    const s = await download(req.params.id, b.passphrase || undefined);
    audit(ctx, 'backup.download', { name: req.params.id });
    return reply.type('application/octet-stream').header('content-disposition', `attachment; filename="hearth-${req.params.id}.${b.passphrase ? 'hbk' : 'tar.gz'}"`).send(s);
  });
  /** Every module as a spreadsheet, to take your data elsewhere. */
  api.post('/admin/export-all', async (req: any, reply) => {
    const ctx = setup(req), b = parse(z.object({ password: z.string() }), req.body);
    await confirmPassword(ctx, b.password);
    const s = await exportEverything(ctx);
    audit(ctx, 'data.export', { name: 'Everything' });
    return reply.type('application/gzip').header('content-disposition', `attachment; filename="hearth-export-${now().slice(0, 10)}.tar.gz"`).send(s);
  });
  api.post('/admin/backups/upload', async (req: any) => {
    const ctx = setup(req), f = await req.file({ limits: { fileSize: 20 * 1024 ** 3 } });
    if (!f) throw bad('Choose a backup file');
    const tmp = await toTemp(f.file);
    try { const bid = await importBackup(tmp, String(f.fields.passphrase?.value ?? '') || undefined); audit(ctx, 'backup.upload', { name: bid }); return { id: bid }; } finally { fs.rmSync(tmp, { force: true }); }
  });
  api.post('/admin/backups/:id/restore', async (req: any) => {
    const ctx = setup(req), b = parse(z.object({ password: z.string() }), req.body);
    await confirmPassword(ctx, b.password);
    const safety = await restoreBackup(req.params.id, () => { invalidateWorkflows(); invalidateBlueprints(); invalidateApprovals(); invalidateTerritories(); });
    audit(null, 'backup.restore', { name: req.params.id, details: { by: ctx.user.email, safety } });
    return { ok: true, safety };
  });
  api.get('/admin/system', async (req: any) => {
    setup(req);
    const size = (f: string) => { try { return fs.statSync(f).size; } catch { return 0; } };
    const disk = fs.statfsSync(config.dataDir);
    return {
      version: config.version, node: process.version, uptime: Math.round(process.uptime()), memory: process.memoryUsage().rss, dataDir: config.dataDir, database: size(config.dbFile) + size(config.dbFile + '-wal'), files: Number(db.value('SELECT COALESCE(SUM(size), 0) FROM (SELECT size FROM files GROUP BY sha)')), free: disk.bavail * disk.bsize,
      records: modules().map((m) => ({ module: m.plural, count: Number(db.value(`SELECT COUNT(*) FROM ${table(m.key)} WHERE deleted_at IS NULL`)) })).filter((x) => x.count), lastBackup: listBackups()[0]?.created ?? null, sample: sampleCount(), baseUrl: baseUrl(), host: config.host, port: config.port,
    };
  });
  api.post('/admin/sample', async (req: any) => { const ctx = setup(req); if (sampleCount()) throw bad('The sample data is already there'); addSample(ctx.user.id); return { ok: true }; });
  api.delete('/admin/sample', async (req: any) => { const ctx = setup(req), n = removeSample(ctx); audit(ctx, 'sample.remove', { details: { records: n } }); return { removed: n }; });
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

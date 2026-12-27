/**
 * Who can do what.
 *  - Profile  → what a person may do in each module, and which fields they see.
 *  - Role     → where they sit in the hierarchy: managers see their team's records.
 *  - Sharing  → per-module default (private / view / edit) + sharing rules + territories + people added to a record.
 */
import type { AdminPerms, ModuleDef, ModulePerms, ProfilePerms } from '../../shared/types.ts';
import { db, json, marks } from '../db/index.ts';
import { fieldMap, getModule, hasModule, modules, table } from '../meta/service.ts';
import { forbidden, notFound } from './errors.ts';
import { org } from './settings.ts';

export interface User { id: number; name: string; email: string; role_id: number; profile_id: number; active: number; timezone: string }
export interface Ctx {
  user: User;
  perms: ProfilePerms;
  tz: string;
  ip: string;
  /** True for the automation engine: skips permission checks, still validates. */
  system: boolean;
  source: string;
  depth: number;
  readonly?: boolean;
}

interface AccessCache {
  roles: Map<number, { id: number; name: string; parent_id: number | null; share_peers: number }>;
  users: Map<number, User>;
  below: Map<number, number[]>;
  profiles: Map<number, ProfilePerms>;
  shares: any[];
  groups: Map<number, any[]>;
  territories: { id: number; parent_id: number | null; manager_id: number | null; members: number[] }[];
  scope: Map<string, Scope>;
}
let cache: AccessCache | null = null;
export const invalidateAccess = () => { cache = null; };

function load(): AccessCache {
  if (cache) return cache;
  const roles = new Map(db.all('SELECT id, name, parent_id, share_peers FROM roles').map((r: any) => [r.id, r]));
  const users = new Map(db.all<User>('SELECT id, name, email, role_id, profile_id, active, timezone FROM users').map((u) => [u.id, u]));
  const childRoles = (id: number): number[] => [...roles.values()].filter((r) => r.parent_id === id).flatMap((r) => [r.id, ...childRoles(r.id)]);
  const below = new Map<number, number[]>();
  for (const u of users.values()) {
    const rs = new Set(childRoles(u.role_id));
    const peers = roles.get(u.role_id)?.share_peers;
    below.set(u.id, [...users.values()].filter((x) => x.id === u.id || rs.has(x.role_id) || (peers && x.role_id === u.role_id)).map((x) => x.id));
  }
  cache = {
    roles, users, below, scope: new Map(),
    profiles: new Map(db.all('SELECT id, perms FROM profiles').map((p) => [p.id, json<ProfilePerms>(p.perms, { modules: {}, fields: {}, admin: {} })])),
    shares: db.all('SELECT * FROM sharing_rules').map((s) => ({ ...s, from: json(s.from_who, null), cond: json(s.cond, null), to: json(s.to_who, []) })),
    groups: new Map(db.all('SELECT id, members FROM user_groups').map((g) => [g.id, json<any[]>(g.members, [])])),
    territories: db.all('SELECT id, parent_id, manager_id, members FROM territories').map((t: any) => ({ ...t, members: json(t.members, []) })),
  };
  return cache;
}

export const usersById = () => load().users;
export const userName = (id: number | null | undefined) => (id ? load().users.get(id)?.name ?? 'Former user' : '');
export const teamOf = (userId: number): number[] => load().below.get(userId) ?? [userId];
export function managerOf(userId: number): number | null {
  const c = load();
  let role = c.roles.get(c.users.get(userId)?.role_id ?? 0);
  while (role?.parent_id) {
    const m = [...c.users.values()].find((u) => u.active && u.role_id === role!.parent_id && u.id !== userId);
    if (m) return m.id;
    role = c.roles.get(role.parent_id);
  }
  return null;
}

/** Expand [{type:'user'|'role'|'role_below'|'group'|'everyone', id}] to user ids. */
export function expandPeople(list: { type: string; id?: number }[], seen = new Set<number>()): number[] {
  const c = load();
  const out = new Set<number>();
  for (const p of list ?? []) {
    if (p.type === 'everyone') for (const u of c.users.keys()) out.add(u);
    else if (p.type === 'user') out.add(Number(p.id));
    else if (p.type === 'role' || p.type === 'role_below') {
      const rs = new Set([Number(p.id)]);
      if (p.type === 'role_below') { let grew = true; while (grew) { grew = false; for (const r of c.roles.values()) if (r.parent_id && rs.has(r.parent_id) && !rs.has(r.id)) { rs.add(r.id); grew = true; } } }
      for (const u of c.users.values()) if (rs.has(u.role_id)) out.add(u.id);
    } else if (p.type === 'group' && !seen.has(Number(p.id))) {
      seen.add(Number(p.id));
      for (const u of expandPeople(c.groups.get(Number(p.id)) ?? [], seen)) out.add(u);
    }
  }
  return [...out];
}

export function ctxFor(userId: number, extra: Partial<Ctx> = {}): Ctx {
  const c = load();
  const user = c.users.get(userId);
  if (!user) throw forbidden('That user no longer exists');
  return { user, perms: c.profiles.get(user.profile_id) ?? { modules: {}, fields: {}, admin: {} }, tz: user.timezone || org().timezone, ip: '', system: false, source: 'ui', depth: 0, ...extra };
}
/** Context used by background automation. Acts on behalf of `userId` but is not limited by their permissions. */
export function systemCtx(userId?: number | null, extra: Partial<Ctx> = {}): Ctx {
  const c = load();
  const u = (userId && c.users.get(userId)) || [...c.users.values()].find((x) => x.active && c.profiles.get(x.profile_id)?.admin.setup) || [...c.users.values()][0];
  return { ...ctxFor(u.id), system: true, source: 'automation', ...extra };
}

export function isAdmin(ctx: Ctx, what: keyof AdminPerms = 'setup'): boolean { return ctx.system || !!ctx.perms.admin.setup || !!ctx.perms.admin[what]; }
export function requireAdmin(ctx: Ctx, what: keyof AdminPerms = 'setup'): void {
  if (ctx.readonly || !isAdmin(ctx, what)) throw forbidden('Only an administrator can do that');
}

const NONE: ModulePerms = { read: false, create: false, edit: false, delete: false, import: false, export: false };
const FULL: ModulePerms = { read: true, create: true, edit: true, delete: true, import: true, export: true };
export function permsFor(ctx: Ctx, module: string): ModulePerms {
  if (ctx.system || ctx.perms.admin.setup) return FULL;
  const p = ctx.perms.modules[module] ?? ctx.perms.modules['*'];
  return p ? { ...NONE, ...p } : NONE;
}
export function can(ctx: Ctx, module: string, action: keyof ModulePerms): boolean {
  if (ctx.readonly && action !== 'read' && action !== 'export') return false;
  const p = permsFor(ctx, module);
  return p.read && p[action];
}
export function need(ctx: Ctx, module: string, action: keyof ModulePerms): void {
  const m = getModule(module);
  if (!can(ctx, module, 'read')) throw notFound('That module does not exist');
  if (!can(ctx, module, action)) throw forbidden(`You do not have permission to ${action} ${m.plural.toLowerCase()}`);
}
export function fieldAccess(ctx: Ctx, module: string, key: string): 'edit' | 'readonly' | 'hidden' {
  if (ctx.system || ctx.perms.admin.setup) return 'edit';
  return ctx.perms.fields[`${module}.${key}`] ?? 'edit';
}
/** Modules as this user sees them: hidden fields removed, effective permissions attached. */
export function visibleModules(ctx: Ctx): ModuleDef[] {
  return modules().filter((m) => can(ctx, m.key, 'read')).map((m) => ({
    ...m, perms: ctx.readonly ? { ...NONE, read: true, export: permsFor(ctx, m.key).export } : permsFor(ctx, m.key),
    fields: m.fields.filter((x) => fieldAccess(ctx, m.key, x.key) !== 'hidden').map((x) => ({ ...x, access: x.readonly || fieldAccess(ctx, m.key, x.key) === 'readonly' ? 'readonly' as const : 'edit' as const })),
  }));
}

interface Scope { all: boolean; owners: number[]; conds: any[]; territories: number[] }
function scopeFor(ctx: Ctx, module: string, level: 'read' | 'edit'): Scope {
  const c = load();
  const ck = `${ctx.user.id}|${module}|${level}`;
  let s = c.scope.get(ck);
  if (s) return s;
  const m = getModule(module);
  if (ctx.perms.admin.setup || ctx.perms.admin.editAll || (level === 'read' && ctx.perms.admin.viewAll) || m.sharing === 'edit' || (level === 'read' && m.sharing === 'read')) s = { all: true, owners: [], conds: [], territories: [] };
  else {
    const owners = new Set(teamOf(ctx.user.id));
    const conds: any[] = [];
    for (const r of c.shares) {
      if (r.module !== module || (level === 'edit' && r.access !== 'edit') || !expandPeople(r.to).includes(ctx.user.id)) continue;
      if (r.cond) conds.push(r.cond); else for (const u of expandPeople(r.from ?? [])) owners.add(u);
    }
    const mine = new Set(c.territories.filter((t) => t.manager_id === ctx.user.id || t.members.includes(ctx.user.id)).map((t) => t.id));
    let grew = true;
    while (grew) { grew = false; for (const t of c.territories) if (t.parent_id && mine.has(t.parent_id) && !mine.has(t.id)) { mine.add(t.id); grew = true; } }
    s = { all: false, owners: [...owners], conds, territories: [...mine] };
  }
  c.scope.set(ck, s);
  return s;
}

type Compile = (module: string, filter: any, ctx: Ctx, alias: string) => { sql: string; params: any[] };
let compile: Compile | null = null;
export const setCompiler = (f: Compile) => { compile = f; };

/** SQL condition limiting a query to records this user may see (or edit). */
export function visibility(ctx: Ctx, module: string, level: 'read' | 'edit' = 'read', alias = 't'): { sql: string; params: any[] } {
  if (ctx.system) return { sql: '1', params: [] };
  const s = scopeFor(ctx, module, level);
  if (s.all) return { sql: '1', params: [] };
  const parts = [`${alias}.owner_id IN (${marks(s.owners.length)})`];
  const params: any[] = [...s.owners];
  parts.push(`${alias}.id IN (SELECT record_id FROM record_members WHERE user_id = ? AND module = ?${level === 'edit' ? " AND access = 'edit'" : ''})`);
  params.push(ctx.user.id, module);
  if (s.territories.length) { parts.push(`${alias}.territory_id IN (${marks(s.territories.length)})`); params.push(...s.territories); }
  for (const cond of s.conds) { const f = compile!(module, cond, systemCtx(ctx.user.id), alias); parts.push(`(${f.sql})`); params.push(...f.params); }
  return { sql: `(${parts.join(' OR ')})`, params };
}

export function canRecord(ctx: Ctx, module: string, id: number, level: 'read' | 'edit' = 'read'): boolean {
  if (!hasModule(module) || !can(ctx, module, level)) return false;
  const v = visibility(ctx, module, level);
  return !!db.get(`SELECT 1 FROM ${table(module)} t WHERE t.id = ? AND t.deleted_at IS NULL AND ${v.sql}`, [id, ...v.params]);
}
export function needRecord(ctx: Ctx, module: string, id: number, level: 'read' | 'edit' = 'read'): void {
  need(ctx, module, 'read');
  if (!canRecord(ctx, module, id, 'read')) throw notFound(`That ${getModule(module).label.toLowerCase()} does not exist or is not shared with you`);
  if (level === 'edit') {
    need(ctx, module, 'edit');
    if (!canRecord(ctx, module, id, 'edit')) throw forbidden('You can view this record but not change it');
  }
}
export { fieldMap };

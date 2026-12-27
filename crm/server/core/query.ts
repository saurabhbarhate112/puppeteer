/** Turns filters, sorts and searches into parameterised SQL. Field names are always checked against metadata first. */
import type { FieldDef, Filter, Rule } from '../../shared/types.ts';
import { isGroup } from '../../shared/types.ts';
import { boundsFor, hasRules, kindOf } from '../../shared/filter.ts';
import { dateRange, type DateCtx } from '../../shared/dates.ts';
import { db, like, marks, q } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { can, fieldAccess, setCompiler, userName, visibility, type Ctx } from './access.ts';
import { bad } from './errors.ts';
import { hydrate } from './values.ts';
import { org } from './settings.ts';

export interface Col { sql: string; params: any[]; field: FieldDef }

export const dateCtx = (ctx: Ctx): DateCtx => ({ tz: ctx.tz, weekStart: org().weekStart, fiscalStart: org().fiscalStart });

/** Resolve `field` or `lookup.field` to a SQL expression. Related records the user cannot see yield NULL. */
export function column(ctx: Ctx, module: string, path: string, alias = 't'): Col {
  const [head, tail] = path.split('.');
  const fd = getField(module, head);
  if (!fd || fieldAccess(ctx, module, head) === 'hidden') throw bad(`Unknown field “${path}”`);
  if (!tail) {
    if (fd.type === 'related') return { sql: `${alias}.related_id`, params: [], field: fd };
    return { sql: `${alias}.${q(head)}`, params: [], field: fd };
  }
  const target = fd.type === 'lookup' ? fd.options.module! : '';
  if (!target || !hasModule(target) || !can(ctx, target, 'read')) throw bad(`Unknown field “${path}”`);
  const inner = getField(target, tail);
  if (!inner || inner.type === 'related' || fieldAccess(ctx, target, tail) === 'hidden') throw bad(`Unknown field “${path}”`);
  const v = visibility(ctx, target, 'read', 'x');
  return { sql: `(SELECT x.${q(tail)} FROM ${table(target)} x WHERE x.id = ${alias}.${q(head)}${v.sql === '1' ? '' : ' AND ' + v.sql})`, params: v.params, field: { ...inner, label: `${fd.label} → ${inner.label}` } };
}

export interface Sql { sql: string; params: any[] }

export function compileFilter(module: string, filter: Filter | null | undefined, ctx: Ctx, alias = 't', depth = 0): Sql {
  if (!hasRules(filter)) return { sql: '1', params: [] };
  if (depth > 6) throw bad('That filter is nested too deeply');
  if (filter!.rules.length > 50) throw bad('Too many conditions');
  const parts: string[] = [];
  const params: any[] = [];
  for (const r of filter!.rules) {
    if (isGroup(r) ? !hasRules(r) : !r.field) continue;
    const s = isGroup(r) ? compileFilter(module, r, ctx, alias, depth + 1) : compileRule(module, r, ctx, alias);
    parts.push(s.sql);
    params.push(...s.params);
  }
  return parts.length ? { sql: `(${parts.join(filter!.logic === 'or' ? ' OR ' : ' AND ')})`, params } : { sql: '1', params: [] };
}

function compileRule(module: string, r: Rule, ctx: Ctx, alias: string): Sql {
  if (r.field === 'tags') {
    const vals = arr(r.value);
    const has = vals.length && r.op !== 'empty' && r.op !== 'not_empty';
    const sub = `${alias}.id ${r.op === 'none' || r.op === 'empty' ? 'NOT IN' : 'IN'} (SELECT rt.record_id FROM record_tags rt${has ? ` JOIN tags g ON g.id = rt.tag_id WHERE rt.module = ? AND g.name IN (${marks(vals.length)})` : ' WHERE rt.module = ?'})`;
    return { sql: sub, params: has ? [module, ...vals.map(String)] : [module] };
  }
  const { sql: c, params: cp, field } = column(ctx, module, r.field, alias);
  const kind = kindOf(field.type, field.options.result);
  // `cp` belongs to the column expression, so it must be repeated every time the expression appears.
  const one = (tpl: string, ...vals: any[]): Sql => {
    const n = tpl.split('$').length - 1;
    return { sql: tpl.replaceAll('$', () => c), params: interleave(tpl, cp, vals, n) };
  };
  const textual = kind === 'text' || kind === 'choice' || kind === 'multi' || kind === 'date' || kind === 'datetime';
  if (r.op === 'empty') return kind === 'multi' ? one(`($ IS NULL OR $ = '' OR $ = '[]')`) : textual ? one(`($ IS NULL OR $ = '')`) : one('$ IS NULL');
  if (r.op === 'not_empty') return kind === 'multi' ? one(`($ IS NOT NULL AND $ <> '' AND $ <> '[]')`) : textual ? one(`($ IS NOT NULL AND $ <> '')`) : one('$ IS NOT NULL');
  if (field.encrypted) throw bad(`“${field.label}” is encrypted, so it can only be checked for empty or not empty`);
  switch (kind) {
    case 'text': {
      const v = String(r.value ?? '');
      const val = field.type === 'email' ? v.trim().toLowerCase() : v;
      const nocase = field.type === 'email' ? '' : ' COLLATE NOCASE';
      switch (r.op) {
        case 'is': return one(`$ = ?${nocase}`, val);
        case 'is_not': return one(`($ IS NULL OR $ <> ?${nocase})`, val);
        case 'contains': return one(`$ LIKE ? ESCAPE '\\'`, `%${like(v)}%`);
        case 'not_contains': return one(`($ IS NULL OR $ NOT LIKE ? ESCAPE '\\')`, `%${like(v)}%`);
        case 'starts': return one(`$ LIKE ? ESCAPE '\\'`, `${like(v)}%`);
        case 'ends': return one(`$ LIKE ? ESCAPE '\\'`, `%${like(v)}`);
      }
      break;
    }
    case 'number': {
      const n = Number(r.value), n2 = Number(r.value2);
      if (r.value === '' || r.value === null || r.value === undefined || Number.isNaN(n)) throw bad(`Enter a number for “${field.label}”`);
      switch (r.op) {
        case 'eq': return one('$ = ?', n);
        case 'ne': return one('($ IS NULL OR $ <> ?)', n);
        case 'gt': return one('$ > ?', n);
        case 'gte': return one('$ >= ?', n);
        case 'lt': return one('$ < ?', n);
        case 'lte': return one('$ <= ?', n);
        case 'between': if (Number.isNaN(n2)) throw bad(`Enter two numbers for “${field.label}”`); return one('$ BETWEEN ? AND ?', n, n2);
      }
      break;
    }
    case 'date': case 'datetime': {
      const range = dateRange(r.op, r.value, r.value2, dateCtx(ctx));
      if (!range) throw bad(`Choose a date for “${field.label}”`);
      const [lo, hi] = boundsFor(kind, range, ctx.tz);
      if (lo && hi) return one('($ >= ? AND $ < ?)', lo, hi);
      return lo ? one('$ >= ?', lo) : one(`($ < ? AND $ <> '')`, hi);
    }
    case 'boolean': return r.op === 'true' ? one('$ = 1') : one('COALESCE($, 0) = 0');
    case 'multi': {
      const vals = arr(r.value).map(String);
      if (!vals.length) return { sql: '1', params: [] };
      return one(`${r.op === 'none' ? 'NOT ' : ''}EXISTS (SELECT 1 FROM json_each(COALESCE(NULLIF($, ''), '[]')) j WHERE j.value IN (${marks(vals.length)}))`, ...vals);
    }
    case 'choice': case 'ref': case 'user': {
      let vals: any[] = arr(r.value);
      if (kind === 'user') vals = vals.map((x) => (x === 'me' ? ctx.user.id : x));
      if (kind !== 'choice') vals = vals.map(Number).filter((x) => Number.isFinite(x)); else vals = vals.map(String);
      if (!vals.length) return { sql: '1', params: [] };
      return r.op === 'none' ? one(`($ IS NULL OR $ NOT IN (${marks(vals.length)}))`, ...vals) : one(`$ IN (${marks(vals.length)})`, ...vals);
    }
  }
  throw bad(`“${field.label}” cannot be filtered that way`);
}
const arr = (v: any): any[] => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]).slice(0, 500);
/** Order parameters to match where each `$` (column) and `?` (value) appears in the template. */
function interleave(tpl: string, cp: any[], vals: any[], cols: number): any[] {
  if (!cp.length || !cols) return vals;
  const out: any[] = [];
  let v = 0;
  for (const ch of tpl) { if (ch === '$') out.push(...cp); else if (ch === '?') out.push(vals[v++]); }
  return out;
}
setCompiler(compileFilter);

/** User text → FTS5 query: every word must match the start of some word. */
export function ftsQuery(text: string): string | null {
  const words = text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8);
  return words?.length ? words.map((w) => `"${w}"*`).join(' ') : null;
}

export interface ListQuery { filter?: Filter | null; q?: string; sort?: { field: string; dir: 'asc' | 'desc' }[]; page?: number; pageSize?: number; columns?: string[]; deleted?: boolean; ids?: number[] }

export function whereFor(ctx: Ctx, module: string, query: ListQuery): Sql {
  const v = visibility(ctx, module, 'read', 't');
  const f = compileFilter(module, query.filter, ctx, 't');
  const parts = [query.deleted ? 't.deleted_at IS NOT NULL' : 't.deleted_at IS NULL'];
  // Converted leads live on as contacts; list them only when a view asks for them.
  if (module === 'leads' && !query.deleted && !query.ids && !JSON.stringify(query.filter ?? '').includes('converted_at')) parts.push('t.converted_at IS NULL');
  const params: any[] = [];
  if (v.sql !== '1') { parts.push(v.sql); params.push(...v.params); }
  if (f.sql !== '1') { parts.push(f.sql); params.push(...f.params); }
  if (query.ids) { parts.push(`t.id IN (SELECT value FROM json_each(?))`); params.push(JSON.stringify(query.ids.map(Number))); }
  if (query.q?.trim()) {
    const m = ftsQuery(query.q);
    if (m) { parts.push('t.id IN (SELECT rowid FROM search WHERE search MATCH ?)'); params.push(m); } else { parts.push('0'); }
  }
  return { sql: parts.join(' AND '), params };
}

export function orderBy(ctx: Ctx, module: string, sort: ListQuery['sort']): Sql {
  const parts: string[] = [];
  const params: any[] = [];
  for (const s of (sort ?? []).slice(0, 3)) {
    const dir = s.dir === 'asc' ? 'ASC' : 'DESC';
    const c = column(ctx, module, s.field);
    const kind = kindOf(c.field.type, c.field.options.result);
    if (kind === 'none' && c.field.type !== 'related') continue;
    if (c.field.type === 'lookup' && !s.field.includes('.')) { parts.push(`(SELECT n.name FROM ${table(c.field.options.module!)} n WHERE n.id = ${c.sql}) COLLATE NOCASE ${dir}`); params.push(...c.params); }
    else if (kind === 'user') { parts.push(`(SELECT n.name FROM users n WHERE n.id = ${c.sql}) COLLATE NOCASE ${dir}`); params.push(...c.params); }
    else if (kind === 'choice' && c.field.options.options!.length <= 60) {
      parts.push(`CASE ${c.sql} ${c.field.options.options!.map((_, i) => `WHEN ? THEN ${i}`).join(' ')} ELSE 999 END ${dir}`);
      params.push(...c.params, ...c.field.options.options!.map((o) => o.value));
    } else { parts.push(`${c.sql}${kind === 'text' ? ' COLLATE NOCASE' : ''} ${dir}${dir === 'ASC' && kind !== 'text' ? ' NULLS LAST' : ''}`); params.push(...c.params); }
  }
  parts.push('t.id DESC');
  return { sql: parts.join(', '), params };
}

const ALWAYS = ['id', 'name', 'owner_id', 'currency', 'fx_rate', 'locked', 'modified_at', 'score'];

export async function listRecords(ctx: Ctx, module: string, query: ListQuery): Promise<{ rows: any[]; hasMore: boolean }> {
  const m = getModule(module);
  const size = Math.min(500, Math.max(1, Number(query.pageSize) || 50));
  const page = Math.max(1, Number(query.page) || 1);
  const wanted = (query.columns?.length ? query.columns : m.fields.map((x) => x.key)).filter((c) => c === 'tags' || (getField(module, c.split('.')[0]) && fieldAccess(ctx, module, c.split('.')[0]) !== 'hidden'));
  const cols = new Set(ALWAYS.map((c) => `t.${q(c)}`));
  const selParams: any[] = [];
  const pathCols: { path: string; as: string; field: FieldDef }[] = [];
  for (const c of wanted) {
    if (c === 'tags') continue;
    if (c.includes('.')) {
      const col = column(ctx, module, c);
      const as = `p${pathCols.length}`;
      cols.add(`${col.sql} AS ${as}`);
      selParams.push(...col.params);
      pathCols.push({ path: c, as, field: col.field });
    } else if (getField(module, c)!.type === 'related') { cols.add('t.related_module'); cols.add('t.related_id'); } else cols.add(`t.${q(c)}`);
  }
  if (query.deleted) { cols.add('t.deleted_at'); cols.add('t.deleted_by'); }
  const w = whereFor(ctx, module, query);
  const o = orderBy(ctx, module, query.sort);
  const rows = await db.read(`SELECT ${[...cols].join(', ')} FROM ${table(module)} t WHERE ${w.sql} ORDER BY ${o.sql} LIMIT ? OFFSET ?`, [...selParams, ...w.params, ...o.params, size + 1, (page - 1) * size]);
  const hasMore = rows.length > size;
  if (hasMore) rows.pop();
  const out = rows.map((r) => hydrate(module, r, ctx));
  for (const p of pathCols) for (const r of out) { r[p.path] = r[p.as]; delete r[p.as]; }
  attachRefs(module, out, wanted, pathCols);
  if (wanted.includes('tags')) attachTags(out);
  return { rows: out, hasMore };
}

export async function countRecords(ctx: Ctx, module: string, query: ListQuery): Promise<number> {
  const w = whereFor(ctx, module, query);
  return Number((await db.read(`SELECT COUNT(*) AS n FROM ${table(module)} t WHERE ${w.sql}`, w.params))[0].n);
}

/** Look up display names for linked records in one query per target module. */
export function attachRefs(module: string, rows: any[], keys?: string[], paths: { path: string; field: FieldDef }[] = []): void {
  if (!rows.length) return;
  const want = new Map<string, Set<number>>();
  const add = (m: string, id: any) => { if (!m || !id) return; let s = want.get(m); if (!s) want.set(m, (s = new Set())); s.add(Number(id)); };
  const fields = getModule(module).fields.filter((x) => (x.type === 'lookup' || x.type === 'related' || x.type === 'user') && (!keys || keys.includes(x.key) || x.key === 'owner_id'));
  const all = [...fields.map((x) => ({ path: x.key, field: x })), ...paths.filter((p) => p.field.type === 'lookup' || p.field.type === 'user')];
  for (const r of rows) for (const { path, field } of all) {
    if (field.type === 'lookup') add(field.options.module!, r[path]);
    else if (field.type === 'related' && r.related) add(r.related.module, r.related.id);
  }
  const names = new Map<string, string>();
  for (const [m, ids] of want) {
    if (m !== '_territories' && !hasModule(m)) continue;
    for (const x of db.all(`SELECT id, name FROM ${table(m)} WHERE id IN (SELECT value FROM json_each(?))${m === '_territories' ? '' : ' AND deleted_at IS NULL'}`, [JSON.stringify([...ids])])) names.set(`${m}:${x.id}`, x.name);
  }
  for (const r of rows) {
    const refs: Record<string, string> = {};
    for (const { path, field } of all) {
      if (field.type === 'lookup' && r[path]) { const n = names.get(`${field.options.module}:${r[path]}`); if (n !== undefined) refs[path] = n; }
      else if (field.type === 'user' && r[path]) refs[path] = userName(r[path])!;
      else if (field.type === 'related' && r.related) r.related = { ...r.related, name: names.get(`${r.related.module}:${r.related.id}`) ?? '' };
    }
    r._refs = refs;
  }
}
export function attachTags(rows: any[]): void {
  if (!rows.length) return;
  const by = new Map(rows.map((r) => [r.id, (r.tags = [] as any[])]));
  for (const t of db.all('SELECT rt.record_id, g.name, g.color FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE rt.record_id IN (SELECT value FROM json_each(?)) ORDER BY g.name', [JSON.stringify(rows.map((r) => r.id))])) by.get(t.record_id)!.push({ name: t.name, color: t.color });
}

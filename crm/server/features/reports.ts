/** Report engine: one definition → grouped, pivoted, totalled numbers, always limited to what the reader may see. */
import type { FieldDef, Filter } from '../../shared/types.ts';
import { kindOf } from '../../shared/filter.ts';
import { zonedToUtc, dateIn } from '../../shared/dates.ts';
import { db, q } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { need, userName, visibility, type Ctx } from '../core/access.ts';
import { bad } from '../core/errors.ts';
import { column, compileFilter, orderBy, attachRefs } from '../core/query.ts';
import { hydrate } from '../core/values.ts';
import { org } from '../core/settings.ts';

export type Period = 'day' | 'week' | 'month' | 'quarter' | 'year';
export interface GroupBy { field: string; by?: Period }
export interface Metric { fn: 'count' | 'sum' | 'avg' | 'min' | 'max' | 'unique'; field?: string }
export interface ReportDef {
  /** 'list' shows records; 'summary' groups them. */ type: 'list' | 'summary';
  columns?: string[]; groups?: GroupBy[]; pivot?: GroupBy | null; metrics?: Metric[]; filter?: Filter | null;
  sort?: { field: string; dir: 'asc' | 'desc' }[]; order?: 'label' | 'value' | 'value_asc'; limit?: number; chart?: string;
  /** Only records with / without something linked to them, e.g. companies without deals. */ related?: { module: string; field: string; has: boolean; filter?: Filter } | null;
}
export interface ResultCol { key: string; label: string; kind: 'group' | 'metric'; type: string; currency?: boolean }
export interface SummaryResult { type: 'summary'; columns: ResultCol[]; rows: { keys: any[]; labels: string[]; values: (number | null)[]; pivot?: Record<string, (number | null)[]> }[]; pivots: { key: string; label: string }[]; totals: (number | null)[]; count: number; truncated: boolean }
export interface ListResult { type: 'list'; columns: { key: string; label: string; field: FieldDef }[]; rows: any[]; total: number; sums: Record<string, number> }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function tzMod(tz: string): string {
  const d = dateIn(new Date(), tz);
  const m = Math.round((Date.parse(d + 'T12:00:00Z') - Date.parse(zonedToUtc(d, '12:00', tz))) / 6e4);
  return `'${m >= 0 ? '+' : ''}${m} minutes'`;
}
interface Expr { sql: string; params: any[]; field: FieldDef; by?: Period }
function groupExpr(ctx: Ctx, module: string, g: GroupBy): Expr {
  if (g.field === 'tags') return { sql: '(SELECT g.name FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE rt.record_id = t.id ORDER BY g.name LIMIT 1)', params: [], field: { type: 'text', label: 'Tag', options: {} } as any };
  const c = column(ctx, module, g.field);
  if (c.field.encrypted) throw bad(`“${c.field.label}” is encrypted and cannot be used in reports`);
  const kind = kindOf(c.field.type, c.field.options.result);
  if (kind === 'multi' || (kind === 'none' && c.field.type !== 'related')) throw bad(`“${c.field.label}” cannot be used for grouping`);
  if (kind !== 'date' && kind !== 'datetime') return { ...c, sql: kind === 'text' || kind === 'choice' ? `NULLIF(${c.sql}, '')` : c.sql };
  const by = g.by ?? 'month';
  const d = kind === 'date' ? c.sql : `datetime(${c.sql}, ${tzMod(ctx.tz)})`;
  const fs = org().fiscalStart - 1;
  const sql = by === 'day' ? `substr(${d}, 1, 10)` : by === 'week' ? `date(${d}, '-' || ((CAST(strftime('%w', ${d}) AS INTEGER) + 7 - ${org().weekStart}) % 7) || ' days')` : by === 'month' ? `substr(${d}, 1, 7)`
    : by === 'quarter' ? `strftime('%Y', date(${d}, '-${fs} months')) || '-Q' || ((CAST(strftime('%m', date(substr(${d}, 1, 7) || '-01', '-${fs} months')) AS INTEGER) + 2) / 3)` : `strftime('%Y', date(substr(${d}, 1, 7) || '-01', '-${fs} months'))`;
  const n = by === 'week' ? 2 : by === 'quarter' ? 2 : 1;
  return { sql, params: Array(n).fill(c.params).flat(), field: c.field, by };
}
function metricExpr(ctx: Ctx, module: string, m: Metric): Expr & { currency: boolean; label: string } {
  if (m.fn === 'count' || !m.field) return { sql: 'COUNT(*)', params: [], field: { type: 'number', options: {} } as any, currency: false, label: `Number of ${getModule(module).plural.toLowerCase()}` };
  const c = column(ctx, module, m.field);
  const kind = kindOf(c.field.type, c.field.options.result);
  if (m.fn === 'unique') return { ...c, sql: `COUNT(DISTINCT ${c.sql})`, field: { type: 'number', options: {} } as any, currency: false, label: `Different ${c.field.label.toLowerCase()}` };
  if (kind !== 'number' || c.field.encrypted) throw bad(`“${c.field.label}” is not a number`);
  const isMoney = c.field.type === 'currency' || (c.field.type === 'formula' && c.field.options.result === 'currency');
  const src = isMoney && getModule(module).features.currency && !m.field.includes('.') ? `${c.sql} * t.fx_rate` : c.sql;
  const word = { sum: 'Total', avg: 'Average', min: 'Lowest', max: 'Highest' }[m.fn];
  return { ...c, sql: `${m.fn.toUpperCase()}(${src})`, currency: isMoney, label: `${word} ${c.field.label.toLowerCase()}` };
}

export function periodLabel(v: string, by: Period): string {
  if (by === 'month') { const [y, m] = v.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; }
  if (by === 'quarter') { const [y, k] = v.split('-Q'); return `Q${k} ${org().fiscalStart === 1 ? y : `FY${y.slice(2)}/${String(Number(y) + 1).slice(2)}`}`; }
  if (by === 'year') return org().fiscalStart === 1 ? v : `FY${v.slice(2)}/${String(Number(v) + 1).slice(2)}`;
  const [y, m, d] = v.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${by === 'week' ? '' : ' ' + y}`;
}
function labels(e: Expr, values: any[]): Map<any, string> {
  const out = new Map<any, string>();
  const ids = [...new Set(values.filter((v) => v !== null))];
  const kind = kindOf(e.field.type, e.field.options?.result);
  if (e.field.type === 'lookup') for (const r of db.all(`SELECT id, name FROM ${table(e.field.options.module!)} WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)])) out.set(r.id, r.name);
  for (const v of ids) if (!out.has(v)) out.set(v, kind === 'user' ? userName(v) || 'Nobody' : e.by ? periodLabel(String(v), e.by) : kind === 'boolean' ? (v ? 'Yes' : 'No') : String(v));
  out.set(null, kind === 'user' ? 'Nobody' : '(none)');
  return out;
}

function baseWhere(ctx: Ctx, module: string, def: ReportDef): { sql: string; params: any[] } {
  const v = visibility(ctx, module, 'read');
  const f = compileFilter(module, def.filter, ctx);
  let sql = `t.deleted_at IS NULL AND ${v.sql} AND ${f.sql}`;
  const params = [...v.params, ...f.params];
  if (def.related?.module) {
    const r = def.related;
    if (!hasModule(r.module)) throw bad('That module no longer exists');
    need(ctx, r.module, 'read');
    const lf = getField(r.module, r.field);
    if (!lf || !(lf.type === 'related' || (lf.type === 'lookup' && lf.options.module === module))) throw bad('Those modules are not linked');
    const rf = compileFilter(r.module, r.filter, ctx, 'r');
    sql += ` AND ${r.has ? '' : 'NOT '}EXISTS (SELECT 1 FROM ${table(r.module)} r WHERE r.${lf.type === 'related' ? 'related_id' : q(lf.key)} = t.id AND r.deleted_at IS NULL AND ${rf.sql})`;
    params.push(...rf.params);
  }
  return { sql, params };
}

export async function runSummary(ctx: Ctx, module: string, def: ReportDef): Promise<SummaryResult> {
  need(ctx, module, 'read');
  const groups = (def.groups ?? []).slice(0, 3).map((g) => groupExpr(ctx, module, g));
  const pivot = def.pivot?.field ? groupExpr(ctx, module, def.pivot) : null;
  const metrics = (def.metrics?.length ? def.metrics : [{ fn: 'count' as const }]).slice(0, 6).map((m) => metricExpr(ctx, module, m));
  const w = baseWhere(ctx, module, def);
  const from = `FROM ${table(module)} t WHERE ${w.sql}`;
  const all = [...groups, ...(pivot ? [pivot] : [])];
  const sel = [...all.map((g, i) => `${g.sql} AS g${i}`), ...metrics.map((m, i) => `${m.sql} AS m${i}`)].join(', ');
  const LIMIT = 5000;
  const params = [...all.flatMap((g) => g.params), ...metrics.flatMap((m) => m.params), ...w.params];
  const [rows, totalRows, main] = await Promise.all([
    all.length ? db.read(`SELECT ${sel} ${from} GROUP BY ${all.map((_, i) => `g${i}`).join(', ')} LIMIT ${LIMIT + 1}`, params) : Promise.resolve([]),
    db.read(`SELECT COUNT(*) AS n, ${metrics.map((m, i) => `${m.sql} AS m${i}`).join(', ')} ${from}`, [...metrics.flatMap((m) => m.params), ...w.params]),
    // With a pivot, row totals are asked for separately so averages stay correct.
    pivot && groups.length ? db.read(`SELECT ${[...groups.map((g, i) => `${g.sql} AS g${i}`), ...metrics.map((m, i) => `${m.sql} AS m${i}`)].join(', ')} ${from} GROUP BY ${groups.map((_, i) => `g${i}`).join(', ')} LIMIT ${LIMIT + 1}`, [...groups.flatMap((g) => g.params), ...metrics.flatMap((m) => m.params), ...w.params]) : Promise.resolve(null),
  ]);
  const maps = all.map((g, i) => labels(g, rows.map((r) => r[`g${i}`])));
  const vals = (r: any) => metrics.map((_, i) => (r[`m${i}`] === null || r[`m${i}`] === undefined ? null : Math.round(Number(r[`m${i}`]) * 100) / 100));
  const rank = (e: Expr, v: any): any => {
    if (v === null) return '\uffff';
    const o = e.field.type === 'picklist' ? e.field.options.options?.findIndex((x) => x.value === v) ?? -1 : -1;
    return o >= 0 ? String(o).padStart(5, '0') : kindOf(e.field.type, e.field.options?.result) === 'number' ? Number(v) : null;
  };
  const cmp = (e: Expr, i: number, a: any, b: any) => {
    const x = rank(e, a) ?? maps[i].get(a)!.toLowerCase(), y = rank(e, b) ?? maps[i].get(b)!.toLowerCase();
    const s = e.by ? [String(a ?? '\uffff'), String(b ?? '\uffff')] : [x, y];
    return typeof s[0] === 'number' && typeof s[1] === 'number' ? s[0] - s[1] : String(s[0]) < String(s[1]) ? -1 : String(s[0]) > String(s[1]) ? 1 : 0;
  };
  let out: SummaryResult['rows'];
  let pivots: { key: string; label: string }[] = [];
  if (pivot) {
    const pi = groups.length;
    const pv = [...new Set(rows.map((r) => r[`g${pi}`]))].sort((a, b) => cmp(pivot, pi, a, b)).slice(0, 60);
    pivots = pv.map((v) => ({ key: String(v), label: maps[pi].get(v)! }));
    const by = new Map<string, SummaryResult['rows'][number]>();
    for (const r of main ?? totalRows) { const keys = groups.map((_, i) => r[`g${i}`]); by.set(JSON.stringify(keys), { keys, labels: keys.map((k, i) => maps[i].get(k) ?? '(none)'), values: vals(r), pivot: {} }); }
    for (const r of rows) { const row = by.get(JSON.stringify(groups.map((_, i) => r[`g${i}`]))); if (row) row.pivot![String(r[`g${pi}`])] = vals(r); }
    out = [...by.values()];
  } else out = rows.map((r) => { const keys = groups.map((_, i) => r[`g${i}`]); return { keys, labels: keys.map((k, i) => maps[i].get(k) ?? '(none)'), values: vals(r) }; });
  out.sort((a, b) => {
    if (def.order === 'value' || def.order === 'value_asc') { const d = (b.values[0] ?? 0) - (a.values[0] ?? 0); return def.order === 'value' ? d : -d; }
    for (let i = 0; i < groups.length; i++) { const d = cmp(groups[i], i, a.keys[i], b.keys[i]); if (d) return d; }
    return 0;
  });
  const truncated = rows.length > LIMIT;
  const lim = def.limit && def.limit > 0 ? Math.min(def.limit, LIMIT) : LIMIT;
  return {
    type: 'summary', pivots, count: Number(totalRows[0].n), totals: vals(totalRows[0]), truncated, rows: out.slice(0, lim),
    columns: [...groups.map((g, i): ResultCol => ({ key: `g${i}`, label: g.field.label, kind: 'group', type: g.by ?? g.field.type })), ...metrics.map((m, i): ResultCol => ({ key: `m${i}`, label: m.label, kind: 'metric', type: m.field.type, currency: m.currency }))],
  };
}

export async function runList(ctx: Ctx, module: string, def: ReportDef, page = 1, pageSize = 100): Promise<ListResult> {
  need(ctx, module, 'read');
  const keys = (def.columns?.length ? def.columns : ['name', 'owner_id', 'created_at']).slice(0, 60);
  const w = baseWhere(ctx, module, def);
  const o = orderBy(ctx, module, def.sort);
  const cols = keys.map((k) => ({ key: k, ...column(ctx, module, k) }));
  const numeric = cols.filter((c) => kindOf(c.field.type, c.field.options.result) === 'number' && c.field.type !== 'percent' && !c.key.includes('.'));
  const sel = cols.map((c, i) => (c.field.type === 'related' ? 't.related_module, t.related_id' : c.key.includes('.') ? `${c.sql} AS p${i}` : c.sql)).join(', ');
  const fx = getModule(module).features.currency;
  const [rows, agg] = await Promise.all([
    db.read(`SELECT t.id, t.name AS _name, t.currency, ${sel} FROM ${table(module)} t WHERE ${w.sql} ORDER BY ${o.sql} LIMIT ? OFFSET ?`, [...cols.flatMap((c) => (c.key.includes('.') ? c.params : [])), ...w.params, ...o.params, pageSize, (page - 1) * pageSize]),
    db.read(`SELECT COUNT(*) AS n${numeric.map((c, i) => `, SUM(${c.sql}${c.field.type === 'currency' && fx ? ' * t.fx_rate' : ''}) AS s${i}`).join('')} FROM ${table(module)} t WHERE ${w.sql}`, w.params),
  ]);
  const out = rows.map((r) => hydrate(module, r, ctx));
  const paths = cols.map((c, i) => ({ path: c.key, as: `p${i}`, field: c.field })).filter((c) => c.path.includes('.'));
  for (const r of out) for (const p of paths) { r[p.path] = r[p.as]; delete r[p.as]; }
  attachRefs(module, out, keys, paths);
  return { type: 'list', columns: cols.map((c) => ({ key: c.key, label: c.field.label, field: c.field })), rows: out, total: Number(agg[0].n), sums: Object.fromEntries(numeric.map((c, i) => [c.key, Math.round(Number(agg[0][`s${i}`] ?? 0) * 100) / 100])) };
}

/** Check a definition by building it – so a broken report is refused on save. */
export async function validateReport(ctx: Ctx, module: string, def: ReportDef): Promise<void> {
  if (def.type === 'list') await runList(ctx, module, def, 1, 1); else await runSummary(ctx, module, { ...def, limit: 1 });
}

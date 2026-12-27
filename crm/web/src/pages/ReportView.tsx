import { useMemo } from 'react';
import { useLocation } from 'wouter';
import { addDays, addMonths } from '../../../shared/dates.ts';
import { hasRules } from '../../../shared/filter.ts';
import type { FieldDef, Filter } from '../../../shared/types.ts';
import { useApp, type App } from '../lib/app.tsx';
import { fromPath, isNum, optionColor, Value } from '../records/values.tsx';
import { Chart, type ChartType } from '../ui/Chart.tsx';
import { cx, plural } from '../ui/kit.tsx';

export type By = 'day' | 'week' | 'month' | 'quarter' | 'year';
export interface Group { field: string; by?: By }
export interface Def { type: 'list' | 'summary'; columns?: string[]; groups?: Group[]; pivot?: Group | null; metrics?: { fn: string; field?: string }[]; filter?: Filter | null; sort?: { field: string; dir: 'asc' | 'desc' }[]; order?: string; limit?: number; chart?: string; related?: { module: string; field: string; has: boolean; filter?: Filter } | null }

/** The records behind one number, as a filter. */
export function drill(app: App, module: string, def: Def, keys: any[], pivotKey?: string): Filter | null {
  const rules: any[] = def.filter && hasRules(def.filter) ? [def.filter] : [], gs = [...(def.groups ?? []).slice(0, keys.length)];
  const add = (g: Group, k: any) => {
    const f = fromPath(app, module, g.field), key = g.field;
    if (g.field === 'tags') { rules.push(k === null ? { field: 'tags', op: 'empty' } : { field: 'tags', op: 'any', value: [k] }); return true; }
    if (!f) return false;
    if (k === null || k === 'null') { rules.push({ field: key, op: 'empty' }); return true; }
    if (f.type === 'date' || f.type === 'datetime' || (f.type === 'formula' && ['date', 'datetime'].includes(f.options.result ?? ''))) {
      const by = g.by ?? 'month', s = String(k); let a = s, b = s;
      if (by === 'month') { a = `${s}-01`; b = addDays(addMonths(a, 1), -1); } else if (by === 'week') b = addDays(s, 6);
      else if (by === 'quarter') { const [y, q] = s.split('-Q').map(Number); a = addMonths(`${y}-01-01`, app.org.fiscalStart - 1 + (q - 1) * 3); b = addDays(addMonths(a, 3), -1); }
      else if (by === 'year') { a = addMonths(`${s}-01-01`, app.org.fiscalStart - 1); b = addDays(addMonths(a, 12), -1); }
      rules.push({ field: key, op: 'date_between', value: a, value2: b }); return true;
    }
    if (f.type === 'boolean') rules.push({ field: key, op: k && k !== '0' ? 'true' : 'false' });
    else if (isNum(f)) rules.push({ field: key, op: 'eq', value: Number(k) });
    else if (['picklist', 'multipicklist'].includes(f.type)) rules.push({ field: key, op: 'any', value: [k] });
    else if (['user', 'lookup'].includes(f.type)) rules.push({ field: key, op: 'any', value: [Number(k)] });
    else rules.push({ field: key, op: 'is', value: k });
    return true;
  };
  for (let i = 0; i < gs.length; i++) if (!add(gs[i], keys[i])) return null;
  if (def.pivot && pivotKey !== undefined && !add(def.pivot, pivotKey === 'null' ? null : pivotKey)) return null;
  return { logic: 'and', rules };
}
export const listUrl = (module: string, f: Filter | null) => `/m/${module}${f && f.rules.length ? `?filter=${encodeURIComponent(JSON.stringify(f))}` : ''}`;

/** Chart for a summary result: first group on the axis, second group or pivot as series. */
export function ResultChart({ module, def, result: r, type, height }: { module: string; def: Def; result: any; type: ChartType; height?: number }) {
  const app = useApp(), [, go] = useLocation();
  const c = useMemo(() => {
    const ng = (def.groups ?? []).length, cols = r.columns.filter((x: any) => x.kind === 'metric'), money = cols[0]?.currency;
    if (!ng) return null;
    if (def.pivot && r.pivots.length) return { money, labels: r.rows.map((x: any) => x.labels[0]), keys: r.rows.map((x: any) => x.keys), series: r.pivots.map((p: any) => ({ name: p.label, values: r.rows.map((x: any) => x.pivot[p.key]?.[0] ?? 0) })), sub: r.pivots.map((p: any) => p.key), subField: def.pivot.field };
    if (ng > 1) { const a = [...new Map(r.rows.map((x: any) => [JSON.stringify(x.keys[0]), x])).values()] as any[], b = [...new Map(r.rows.map((x: any) => [JSON.stringify(x.keys[1]), x])).values()] as any[], at = new Map(r.rows.map((x: any) => [JSON.stringify(x.keys.slice(0, 2)), x])) as Map<string, any>; return { money, labels: a.map((x) => x.labels[0]), keys: a.map((x) => [x.keys[0]]), series: b.map((s) => ({ name: s.labels[1], values: a.map((x) => at.get(JSON.stringify([x.keys[0], s.keys[1]]))?.values[0] ?? 0) })), sub: b.map((x) => x.keys[1]), subField: def.groups![1].field }; }
    // Measures of the same unit share the axis; others stay in the table.
    const same = cols.map((x: any, i: number) => ({ x, i })).filter((y: any) => !!y.x.currency === !!money && (y.i === 0 || type !== 'donut'));
    return { money, labels: r.rows.map((x: any) => x.labels[0]), keys: r.rows.map((x: any) => x.keys), series: same.map((y: any) => ({ name: y.x.label, values: r.rows.map((x: any) => x.values[y.i] ?? 0) })), sub: null, subField: null };
  }, [r, def, type]);
  if (!c) return null;
  const n = (v: number) => (c.money ? app.fmt.money(v) : app.fmt.num(v)), s = (v: number) => (c.money ? app.fmt.money(v, undefined, true) : app.fmt.num(v));
  const multi = c.series.length > 1, kind: ChartType = multi && type === 'donut' ? 'stacked' : type;
  return <Chart type={kind} labels={c.labels} series={c.series} format={n} short={s} height={height} label={`${c.series[0]?.name ?? ''} by ${r.columns[0]?.label ?? ''}`} onPick={(i, j) => { const keys = c.keys[i]; if (!keys) return; const f = c.sub && j >= 0 && j < c.sub.length && !multi ? drill(app, module, def, keys) : c.sub && c.sub[j] !== undefined && def.pivot ? drill(app, module, def, keys, String(c.sub[j])) : c.sub && c.sub[j] !== undefined ? drill(app, module, def, [...keys, c.sub[j]]) : drill(app, module, def, keys); if (f && !def.related) go(listUrl(module, f)); }} />;
}

export function SummaryTable({ module, def, r, tight }: { module: string; def: Def; r: any; tight?: boolean }) {
  const app = useApp(), [, go] = useLocation(), groups = r.columns.filter((c: any) => c.kind === 'group'), metrics = r.columns.filter((c: any) => c.kind === 'metric');
  const f = (v: any, i: number) => (v === null || v === undefined ? '' : metrics[i].currency ? app.fmt.money(v) : app.fmt.num(v)), pivot = r.pivots.length > 0;
  const open = (keys: any[], p?: string) => { if (def.related) return; const x = drill(app, module, def, keys, p); if (x) go(listUrl(module, x)); };
  const cell = (v: any, i: number, keys: any[], p?: string) => (v === null || v === undefined ? '' : def.related ? f(v, i) : <button className="link" style={{ color: 'inherit', fontWeight: 400 }} title="Show these records" onClick={() => open(keys, p)}>{f(v, i)}</button>);
  // Subtotals for the first group when there are several levels.
  const sums = useMemo(() => { if (groups.length < 2 || pivot || metrics.some((_: any, i: number) => !['count', 'sum'].includes(def.metrics?.[i]?.fn ?? 'count'))) return null; const m = new Map<string, number[]>(); for (const x of r.rows) { const k = JSON.stringify(x.keys[0]), s = m.get(k) ?? metrics.map(() => 0); x.values.forEach((v: number, i: number) => { s[i] += v ?? 0; }); m.set(k, s); } return m; }, [r]);
  return (
    <div className="tbl-wrap"><table className={cx('tbl', tight && 'tight')}>
      <thead>{pivot && <tr><th colSpan={groups.length} />{r.pivots.map((p: any) => <th key={p.key} className="r" colSpan={metrics.length}>{p.label}</th>)}<th className="r" colSpan={metrics.length}>Total</th></tr>}{(!pivot || metrics.length > 1) && <tr>{groups.map((g: any, i: number) => <th key={g.key}>{i >= 0 && g.label}</th>)}{pivot && r.pivots.map((p: any) => metrics.map((m: any) => <th key={p.key + m.key} className="r">{m.label}</th>))}{metrics.map((m: any) => <th key={m.key} className="r">{m.label}</th>)}</tr>}{pivot && metrics.length === 1 && null}</thead>
      <tbody>{r.rows.map((x: any, ri: number) => { const first = ri === 0 || JSON.stringify(r.rows[ri - 1].keys[0]) !== JSON.stringify(x.keys[0]); return [sums && first && <tr key={`s${ri}`} style={{ background: 'var(--surface-2)' }}><td colSpan={groups.length} className="med">{x.labels[0]}</td>{sums.get(JSON.stringify(x.keys[0]))!.map((v, i) => <td key={i} className="r med">{cell(v, i, x.keys.slice(0, 1))}</td>)}</tr>, <tr key={ri}>{x.labels.map((l: string, i: number) => <td key={i} className={i === 0 ? 'first' : ''}>{i === 0 && sums ? '' : l}</td>)}{pivot && r.pivots.map((p: any) => metrics.map((_: any, i: number) => <td key={p.key + i} className="r">{cell(x.pivot[p.key]?.[i], i, x.keys, p.key)}</td>))}{x.values.map((v: any, i: number) => <td key={`v${i}`} className={cx('r', pivot && 'med')}>{cell(v, i, x.keys)}</td>)}</tr>]; })}</tbody>
      {r.rows.length > 1 && <tfoot><tr><td colSpan={Math.max(1, groups.length)}>Total</td>{pivot && r.pivots.map((p: any) => metrics.map((_: any, i: number) => <td key={p.key + i} className="r">{['count', 'sum'].includes(def.metrics?.[i]?.fn ?? 'count') ? f(r.rows.reduce((n: number, x: any) => n + (x.pivot[p.key]?.[i] ?? 0), 0), i) : ''}</td>))}{r.totals.map((v: any, i: number) => <td key={i} className="r">{f(v, i)}</td>)}</tr></tfoot>}
    </table></div>
  );
}
export function ListTable({ module, r, tight }: { module: string; r: any; tight?: boolean }) {
  const app = useApp(), [, go] = useLocation(), nums = r.columns.map((c: any) => isNum(c.field as FieldDef));
  return <div className="tbl-wrap"><table className={cx('tbl', tight && 'tight')}><thead><tr>{r.columns.map((c: any, i: number) => <th key={c.key} className={nums[i] ? 'r' : ''}>{c.label}</th>)}</tr></thead><tbody>{r.rows.map((x: any) => <tr key={x.id} style={{ cursor: 'pointer' }} onClick={(e) => { if (!(e.target as HTMLElement).closest('a, button')) go(`/m/${module}/${x.id}`); }}>{r.columns.map((c: any, i: number) => <td key={c.key} className={cx(i === 0 && 'first', nums[i] && 'r')}>{i === 0 ? <a href={`/m/${module}/${x.id}`} onClick={(e) => { if (!e.metaKey && !e.ctrlKey) { e.preventDefault(); go(`/m/${module}/${x.id}`); } }}>{x[c.key] === null || x[c.key] === undefined || x[c.key] === '' ? 'Open' : <Value f={c.field} rec={x} value={x[c.key]} path={c.key} plain />}</a> : <Value f={c.field} rec={x} value={x[c.key]} path={c.key} />}</td>)}</tr>)}</tbody>{Object.keys(r.sums).length > 0 && r.rows.length > 1 && <tfoot><tr>{r.columns.map((c: any, i: number) => <td key={c.key} className={nums[i] ? 'r' : ''}>{r.sums[c.key] !== undefined ? (c.field.type === 'currency' ? app.fmt.money(r.sums[c.key]) : app.fmt.num(r.sums[c.key])) : i === 0 ? plural(r.total, 'record') : ''}</td>)}</tr></tfoot>}</table></div>;
}
export { optionColor };

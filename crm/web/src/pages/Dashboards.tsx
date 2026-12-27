import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ChevronDown, Copy, GripVertical, LayoutDashboard, Maximize2, Pencil, Plus, Printer, Settings2, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { RELATIVE } from '../../../shared/dates.ts';
import type { Filter } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { refresh, useApp, useGet, type App } from '../lib/app.tsx';
import { FieldPicker, FilterBuilder, ready } from '../records/Filters.tsx';
import { NumberInput } from '../records/FieldInput.tsx';
import { fromPath, isNum } from '../records/values.tsx';
import { Bars, Chart, Legend, Spark, type ChartType } from '../ui/Chart.tsx';
import { ask, attempt, Button, Check, cx, Dialog, Empty, Field, Input, Loading, Menu, Select, Skeleton, useSort, useTitle } from '../ui/kit.tsx';
import { canGroup, CHARTS, Columns, isDateField } from './ReportBuilder.tsx';
import { drill, ListTable, listUrl, ResultChart, SummaryTable, type Def } from './ReportView.tsx';

type Size = 's' | 'm' | 'l' | 'f';
interface W { id: string; title: string; size: Size; type: string; module?: string; def?: Def; chart?: string; dateField?: string; period?: string; compare?: boolean; metric?: { fn: string; field?: string }; filter?: Filter; goal?: number; pipeline?: string; reportId?: number }
interface Board { id: number; name: string; shared: boolean; owner: string; canEdit: boolean; widgets: W[] }
const KINDS: [string, string, string, Size][] = [
  ['kpi', 'One number', 'Won this month, new leads, open cases', 's'], ['chart', 'Chart', 'Columns, bars, lines or a ring', 'm'], ['table', 'List or table', 'Records or totals in rows', 'm'], ['target', 'Goal', 'How close you are to a number', 's'], ['leaderboard', 'Ranking', 'Who is ahead this month', 'm'],
  ['funnel', 'Sales funnel', 'How many deals reach each stage', 'm'], ['stage_time', 'Days in each stage', 'Where deals get stuck', 'm'], ['forecast', 'Forecast', 'What you will close', 'f'], ['trend', 'Trend watch', 'Marks weeks that are unusually high or low', 'l'], ['cohort', 'Conversion over time', 'How fast leads become customers', 'l'], ['quadrant', 'Win rate and deal size', 'Compare people on two scales', 'm'], ['top_products', 'Best-selling products', 'By amount invoiced', 'm'], ['activity', 'Team activity', 'Tasks, calls, meetings, emails per person', 'f'], ['report', 'A saved report', 'Put a report on the dashboard', 'm'],
];
const NEEDS: Record<string, string> = { funnel: 'deals', stage_time: 'deals', forecast: 'deals', cohort: 'leads', quadrant: 'deals', top_products: 'invoices' };
const PERIODS = [{ value: 'all', label: 'All time' }, ...RELATIVE.filter(([k]) => !['overdue', 'future', 'tomorrow'].includes(k)).map(([value, label]) => ({ value: value as string, label: label as string }))];
const SIZES: [Size, string][] = [['s', 'Small'], ['m', 'Half'], ['l', 'Wide'], ['f', 'Full']];

export default function Dashboards({ id }: { id?: number }) {
  const app = useApp(), [, go] = useLocation(), { data, error } = useGet<Board[]>('/dashboards'), [edit, setEdit] = useState<W[] | null>(null), [conf, setConf] = useState<W | null>(null), [pick, setPick] = useState(false), [name, setName] = useState<{ mode: 'new' | 'rename' | 'copy'; name: string; shared: boolean } | null>(null), [filter, setFilter] = useState<{ period: string }>({ period: '' });
  const b = data?.find((x) => x.id === (id ?? app.user.prefs.dashboard)) ?? data?.[0];
  useTitle(b?.name ?? 'Dashboards');
  const widgets = edit ?? b?.widgets ?? [], sort = useSort(widgets, setEdit as any);
  if (!data) return <div className="page"><div className="card"><Loading error={error} rows={7} /></div></div>;
  const save = async () => { if (await attempt(async () => { await api.put(`/dashboards/${b!.id}`, { name: b!.name, shared: b!.shared, widgets: edit }); await refresh('/dashboards'); }, 'Dashboard saved')) setTimeout(() => setEdit(null), 150); };
  const store = async () => { const n = name!; await attempt(async () => { if (n.mode === 'rename') { await api.put(`/dashboards/${b!.id}`, { name: n.name, shared: n.shared, widgets: b!.widgets }); refresh('/dashboards'); } else { const r = await api.post('/dashboards', { name: n.name, shared: n.shared, widgets: n.mode === 'copy' ? b!.widgets : [] }); refresh('/dashboards'); go(`/dashboards/${r.id}`); setTimeout(() => setEdit(n.mode === 'copy' ? b!.widgets : []), 400); } setName(null); }); };
  const reports = app.admin('reports');
  return (
    <div className="page">
      <div className="page-head">
        <div className="grow row g8"><h1>{b?.name ?? 'Dashboards'}</h1>{!edit && data.length > 0 && <Menu align="start" label="Dashboards" button={(p) => <Button size="s" kind="ghost" aria-label="Choose another dashboard" icon={<ChevronDown size={17} />} {...p} />} items={[...data.map((x) => ({ label: x.name, on: x.id === b?.id, hint: x.shared ? '' : 'Only you', onClick: () => { api.patch('/me/prefs', { dashboard: x.id }).catch(() => {}); go(`/dashboards/${x.id}`); } })), { sep: true as const }, { label: 'New dashboard', icon: <Plus size={15} />, onClick: () => setName({ mode: 'new', name: '', shared: false }) }]} />}</div>
        {edit ? <><Button icon={<Plus size={15} />} onClick={() => setPick(true)}>Add</Button><Button onClick={async () => { if (JSON.stringify(edit) === JSON.stringify(b!.widgets) || (await ask({ title: 'Throw away your changes?', yes: 'Throw away', danger: true }))) setEdit(null); }}>Cancel</Button><Button kind="primary" onClick={save}>Save</Button></>
          : b && <><Select small auto aria-label="Period" value={filter.period} empty="Periods as set" onChange={(period) => setFilter({ period })} options={PERIODS.filter((p) => p.value !== 'all')} /><Button icon={<Printer size={15} />} aria-label="Print" title="Print" onClick={() => print()} /><Button icon={<Maximize2 size={15} />} aria-label="Full screen" title="Full screen, for a TV" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.querySelector('main')?.requestFullscreen())} />{b.canEdit ? <Button icon={<Pencil size={15} />} onClick={() => setEdit(b.widgets)}>Edit</Button> : <Button icon={<Copy size={15} />} onClick={() => setName({ mode: 'copy', name: `${b.name} (copy)`, shared: false })}>Make my own copy</Button>}<Menu label="Dashboard actions" button={(p) => <Button aria-label="More" icon={<Settings2 size={15} />} {...p} />} items={[b.canEdit && { label: 'Rename or share', onClick: () => setName({ mode: 'rename', name: b.name, shared: b.shared }) }, { label: 'Make a copy', onClick: () => setName({ mode: 'copy', name: `${b.name} (copy)`, shared: false }) }, { label: 'New dashboard', onClick: () => setName({ mode: 'new', name: '', shared: false }) }, b.canEdit && { sep: true }, b.canEdit && { label: 'Delete', danger: true, icon: <Trash2 size={15} />, onClick: async () => { if (await ask({ title: `Delete the dashboard “${b.name}”?`, body: b.shared ? 'It disappears for everyone.' : undefined, yes: 'Delete', danger: true })) attempt(async () => { await api.del(`/dashboards/${b.id}`); refresh('/dashboards'); go('/dashboards'); }); } }]} /></>}
      </div>
      {!b ? <div className="card"><Empty icon={<LayoutDashboard size={26} />} title="No dashboards yet" action={<Button kind="primary" onClick={() => setName({ mode: 'new', name: '', shared: false })}>New dashboard</Button>} /></div> : !widgets.length ? <div className="card"><Empty icon={<LayoutDashboard size={26} />} title="This dashboard is empty" action={<Button kind="primary" onClick={() => { if (!edit) setEdit([]); setPick(true); }}>Add something</Button>} /></div>
        : <div className="dash">{widgets.map((w, i) => { const it = edit ? sort.item(i) : {}, h = edit ? sort.handle(i) : null; return <section key={w.id} className={cx('card widget', `w-${w.size}`, edit && 'edit', edit && sort.over === i && 'dropping')} {...it}>
          <div className="card-head">{h && <span {...h}><GripVertical size={15} /></span>}<h2 className="grow clip" title={w.title}>{w.title}</h2>{edit && <><Button size="s" kind="ghost" aria-label={`Move ${w.title} back`} disabled={!i} icon={<ArrowUp size={14} />} onClick={() => sort.move(i, i - 1)} /><Button size="s" kind="ghost" aria-label={`Move ${w.title} on`} disabled={i === widgets.length - 1} icon={<ArrowDown size={14} />} onClick={() => sort.move(i, i + 1)} /><Menu label="Component" button={(p) => <Button size="s" kind="ghost" aria-label={`Change ${w.title}`} icon={<Settings2 size={15} />} {...p} />} items={[{ label: 'Change', onClick: () => setConf(w) }, { head: 'Width' }, ...SIZES.map(([s, label]) => ({ label, on: w.size === s, onClick: () => setEdit(widgets.map((x) => (x.id === w.id ? { ...x, size: s } : x))) })), { sep: true as const }, { label: 'Make a copy', onClick: () => setEdit([...widgets.slice(0, i + 1), { ...w, id: uid() }, ...widgets.slice(i + 1)]) }, { label: 'Remove', danger: true, onClick: () => setEdit(widgets.filter((x) => x.id !== w.id)) }]} /></>}</div>
          <div className="card-body"><Widget w={filter.period && !edit && w.period && w.period !== 'all' ? { ...w, period: filter.period } : w} /></div></section>; })}</div>}
      {pick && <Dialog title="What do you want to see?" wide="l" onClose={() => setPick(false)}><div className="tiles">{KINDS.filter(([k]) => !NEEDS[k] || app.perms(NEEDS[k]).read).map(([type, label, help, size]) => <button key={type} className="tile" onClick={() => { setPick(false); setConf({ id: '', title: label, size, type, ...defaults(app, type) }); }}><span><span className="med">{label}</span><p>{help}</p></span></button>)}</div></Dialog>}
      {conf && <Configure first={conf} onClose={() => setConf(null)} onSave={(w) => { setEdit(w.id ? widgets.map((x) => (x.id === w.id ? w : x)) : [...widgets, { ...w, id: uid() }]); setConf(null); }} />}
      {name && <Dialog title={name.mode === 'rename' ? 'Rename or share' : name.mode === 'copy' ? 'Copy dashboard' : 'New dashboard'} wide="s" onClose={() => setName(null)} onSubmit={() => name.name.trim() && store()} foot={<><Button onClick={() => setName(null)}>Cancel</Button><Button kind="primary" type="submit" disabled={!name.name.trim()}>Save</Button></>}><div className="col g16"><Field label="Name"><Input autoFocus value={name.name} onChange={(x) => setName({ ...name, name: x })} maxLength={200} /></Field>{reports && <Check checked={name.shared} onChange={(shared) => setName({ ...name, shared })}>Everyone can see it<span className="muted" style={{ display: 'block' }}>Each person sees numbers for the records they may see.</span></Check>}</div></Dialog>}
    </div>
  );
}
const uid = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const defaults = (app: App, type: string): Partial<W> => {
  const m = app.perms('deals').read ? 'deals' : app.modules[0]?.key;
  if (type === 'kpi') return { module: m, metric: { fn: 'count' }, dateField: 'created_at', period: 'this_month', compare: true };
  if (type === 'chart') return { module: m, chart: 'column', period: 'this_year', dateField: 'created_at', def: { type: 'summary', groups: [{ field: 'created_at', by: 'month' }], metrics: [{ fn: 'count' }] } };
  if (type === 'table') return { module: m, period: 'all', def: { type: 'list', columns: ['name', 'owner_id'], filter: { logic: 'and', rules: [] } } };
  if (type === 'target') return { module: m, metric: { fn: 'count' }, dateField: 'created_at', period: 'this_month', goal: 100 };
  if (type === 'leaderboard') return { module: m, metric: { fn: 'count' }, dateField: 'created_at', period: 'this_month' };
  if (type === 'trend') return { module: app.perms('leads').read ? 'leads' : m, dateField: 'created_at' };
  if (type === 'funnel' || type === 'top_products') return { period: 'this_year' };
  return type === 'activity' ? { period: 'this_week' } : {};
};

/* ---------- drawing ---------- */
export function Widget({ w }: { w: W }) {
  const q = useQuery({ queryKey: ['widget', w.type, w.module, w.def, w.dateField, w.period, w.compare, w.metric, w.filter, w.goal, w.pipeline, w.reportId], queryFn: () => api.post<any>('/widget', { ...w, id: w.id || 'x', title: w.title || 'x' }), staleTime: 60000, placeholderData: keepPreviousData, retry: false });
  if (q.error) return <p className="muted">{(q.error as Error).message}</p>;
  if (!q.data) return <Skeleton rows={w.type === 'kpi' || w.type === 'target' ? 2 : 5} />;
  return <div className={cx('col', q.isPlaceholderData && 'reload')} style={{ flex: 1 }}><Draw w={w} d={q.data} /></div>;
}
function Draw({ w, d }: { w: W; d: any }) {
  const app = useApp(), [, go] = useLocation(), money = (n: number, short = true) => app.fmt.money(n, undefined, short), num = (n: number) => app.fmt.num(n), f = (n: number) => (d.currency ? money(n, Math.abs(n) >= 1e6) : num(n));
  const rules = [...(w.filter?.rules.length ? [w.filter] : []), ...(w.dateField && w.period && w.period !== 'all' ? [{ field: w.dateField, op: 'relative', value: w.period }] : [])] as any[], here = w.module ? listUrl(w.module, { logic: 'and', rules }) : '', when = PERIODS.find((p) => p.value === w.period)?.label ?? '';
  switch (w.type) {
    case 'kpi': {
      const diff = d.previous === null ? null : d.previous ? ((d.value - d.previous) / Math.abs(d.previous)) * 100 : d.value ? Infinity : 0;
      return <div className="row g12" style={{ alignItems: 'flex-end' }}><div className="grow"><Link href={here} className="kpi" style={{ color: 'inherit' }}>{f(d.value)}</Link><div className="small muted mt4">{diff === null ? when : diff === 0 ? 'Same as before' : <><span className={diff > 0 ? 'good' : 'bad'}>{diff > 0 ? '▲' : '▼'} {diff === Infinity ? 'new' : `${Math.abs(Math.round(diff))}%`}</span> {diff === Infinity ? '' : `from ${f(d.previous)}`}</>}</div></div>{d.spark?.some((x: number) => x) && <span title="Last 12 months"><Spark values={d.spark} /></span>}</div>;
    }
    case 'target': {
      const p = d.goal ? d.value / d.goal : 0;
      return <div><div className="row g6" style={{ alignItems: 'baseline' }}><Link href={here} className="kpi" style={{ color: 'inherit' }}>{f(d.value)}</Link><span className="muted">of {f(d.goal)}</span></div><div className="bar mt12" style={{ position: 'relative' }}><i style={{ width: `${Math.min(100, p * 100)}%` }} />{d.elapsed !== null && d.elapsed < 1 && <span title="Where you should be today" style={{ position: 'absolute', left: `${d.elapsed * 100}%`, top: -3, bottom: -3, width: 2, background: 'var(--ink-2)' }} />}</div><div className="small muted mt8">{Math.round(p * 100)}%{d.elapsed !== null && (p >= 1 ? ', goal reached' : p >= d.elapsed ? ', on track' : ', behind for this point in time')}</div></div>;
    }
    case 'leaderboard': return !d.rows.length ? <None /> : <Bars type="bar" label={w.title} labels={d.rows.map((r: any, i: number) => `${i + 1}. ${r.labels[0]}`)} series={[{ name: d.columns.at(-1).label, values: d.rows.map((r: any) => r.values[0] ?? 0) }]} format={(n) => (d.columns.at(-1).currency ? money(n, false) : num(n))} onPick={(i) => { const x = drill(app, w.module!, { type: 'summary', groups: [{ field: 'owner_id' }], filter: { logic: 'and', rules } }, d.rows[i].keys); go(listUrl(w.module!, x)); }} />;
    case 'chart': return !d.rows.length ? <None /> : <ResultChart module={w.module!} def={{ ...w.def!, filter: join(w, rules) }} result={d} type={(w.chart as ChartType) ?? 'column'} height={w.size === 's' ? 170 : 240} />;
    case 'table': return !d.rows.length ? <None /> : d.type === 'list' ? <><ListTable module={w.module!} r={{ ...d, sums: {} }} tight />{d.total > d.rows.length && <Link className="small mt8" href={listUrl(w.module!, join(w, rules))}>All {num(d.total)}</Link>}</> : <SummaryTable module={w.module!} def={{ ...w.def!, filter: join(w, rules) }} r={d} tight />;
    case 'report': return !d.result.rows.length ? <None /> : <>{d.result.type === 'list' ? <ListTable module={d.module} r={{ ...d.result, sums: {} }} tight /> : d.def.chart && d.def.chart !== 'none' && d.def.groups?.length ? <ResultChart module={d.module} def={d.def} result={d.result.rows.length > 30 ? { ...d.result, rows: d.result.rows.slice(0, 30) } : d.result} type={d.def.chart} height={240} /> : <SummaryTable module={d.module} def={d.def} r={d.result} tight />}<Link className="small mt8" href={`/reports/${w.reportId}`}>Open report</Link></>;
    case 'funnel': return <Funnel stages={d.stages} money={money} num={num} />;
    case 'stage_time': return !d.stages.some((s: any) => s.count) ? <None /> : <Bars type="bar" label="Average days in each stage" labels={d.stages.map((s: any) => s.name)} series={[{ name: 'Days', values: d.stages.map((s: any) => s.days) }]} format={(n) => `${num(n)} ${n === 1 ? 'day' : 'days'}`} />;
    case 'trend': return <Trend d={d} f={f} name={app.mod(w.module ?? 'leads')?.plural ?? ''} />;
    case 'cohort': return <Cohort rows={d.rows} />;
    case 'quadrant': return !d.points.length ? <None /> : <Quadrant points={d.points} money={money} />;
    case 'top_products': return !d.rows.length ? <None /> : <Bars type="bar" label="Best-selling products" labels={d.rows.map((r: any) => r.name)} series={[{ name: 'Invoiced', values: d.rows.map((r: any) => r.amount) }]} format={(n) => money(n, false)} onPick={(i) => d.rows[i].id && go(`/m/products/${d.rows[i].id}`)} />;
    case 'activity': return !d.rows.length ? <None /> : <Chart type="stacked" label="Activity by person" labels={d.rows.map((r: any) => r.name)} series={[['tasks', 'Tasks done'], ['calls', 'Calls'], ['meetings', 'Meetings'], ['emails', 'Emails']].map(([k, name]) => ({ name, values: d.rows.map((r: any) => r[k]) }))} format={num} height={230} />;
    case 'forecast': return <Outlook d={d} money={money} />;
    default: return null;
  }
}
const None = () => <p className="muted" style={{ margin: 'auto', padding: 20 }}>Nothing in this period</p>;
const join = (w: W, rules: any[]): Filter => ({ logic: 'and', rules: [...(w.def?.filter?.rules?.length ? [w.def.filter] : []), ...rules.filter((r) => r !== w.filter)] as any[] });
/** Ordered stages in one hue; the drop between steps is written, not guessed. */
export function Funnel({ stages, money, num }: { stages: { name: string; count: number; amount: number }[]; money: (n: number) => string; num: (n: number) => string }) {
  const max = Math.max(1, stages[0]?.count ?? 1);
  if (!stages[0]?.count) return <None />;
  return <table style={{ width: '100%', borderCollapse: 'collapse' }}><thead className="sr"><tr><th>Stage</th><th>Deals</th><th>Share of the previous stage</th><th>Value</th></tr></thead><tbody>{stages.map((s, i) => <tr key={s.name}><td style={{ padding: '4px 10px 4px 0', width: '1%', whiteSpace: 'nowrap' }}>{s.name}</td><td style={{ padding: '4px 0' }}><div style={{ height: 22, width: `${Math.max(1.5, (s.count / max) * 100)}%`, background: 'var(--accent)', opacity: 1 - i * (0.55 / Math.max(1, stages.length - 1)), borderRadius: '0 4px 4px 0' }} title={`${s.name}: ${s.count} deals`} /></td><td className="num r" style={{ padding: '4px 0 4px 10px', width: '1%', whiteSpace: 'nowrap' }}><span className="med">{num(s.count)}</span></td><td className="num r muted small" style={{ padding: '4px 0 4px 10px', width: '1%', whiteSpace: 'nowrap' }}>{i ? `${stages[i - 1].count ? Math.round((s.count / stages[i - 1].count) * 100) : 0}%` : ''}</td><td className="num r muted small" style={{ padding: '4px 0 4px 10px', width: '1%', whiteSpace: 'nowrap' }}>{money(s.amount)}</td></tr>)}</tbody></table>;
}
function Trend({ d, f, name }: { d: any; f: (n: number) => string; name: string }) {
  const odd = d.points.filter((p: any) => p.odd);
  return <div className="col g12"><Chart type="line" label={`${name} per week`} labels={d.points.map((p: any) => p.label)} series={[{ name, values: d.points.map((p: any) => p.value) }]} format={f} height={210} /><div className="small">{odd.length ? odd.slice(-3).map((p: any) => <div key={p.label}><span className={p.value > p.high ? 'good' : 'bad'}>{p.value > p.high ? '▲ Unusually high' : '▼ Unusually low'}</span> in the week of {p.label}: {f(p.value)}, expected {f(p.low)} to {f(p.high)}</div>) : <span className="muted">Nothing unusual in the last 15 weeks.</span>}</div></div>;
}
/** One hue, light to dark: the share of leads converted after n months. */
function Cohort({ rows }: { rows: any[] }) {
  const max = Math.max(1, ...rows.flatMap((r) => r.cells.map((c: any) => c ?? 0)));
  if (!rows.some((r) => r.size)) return <None />;
  return <div className="tbl-wrap"><table className="tbl tight"><thead><tr><th>Created in</th><th className="r">Leads</th>{rows.map((_, i) => <th key={i} className="r">{i === 0 ? 'Same month' : `+${i}`}</th>)}</tr></thead><tbody>{rows.map((r) => <tr key={r.label}><td>{r.label}</td><td className="r">{r.size}</td>{rows.map((_, i) => { const c = r.cells[i]; return <td key={i} className="r" style={c === undefined || c === null ? undefined : { background: `color-mix(in srgb, var(--accent) ${Math.round((c / max) * 45)}%, transparent)` }}>{c === undefined || c === null ? '' : `${c}%`}</td>; })}</tr>)}</tbody></table></div>;
}
function Quadrant({ points, money }: { points: any[]; money: (n: number) => string }) {
  const [on, setOn] = useState<number | null>(null), max = Math.max(1, ...points.map((p) => p.y)) * 1.15, ax = points.reduce((n, p) => n + p.x, 0) / points.length, ay = points.reduce((n, p) => n + p.y, 0) / points.length, X = (v: number) => 44 + (v / 100) * 440, Y = (v: number) => 200 - (v / max) * 180, p = on === null ? null : points[on];
  return <div className="chart"><svg viewBox="0 0 500 240" role="img" aria-label="People by win rate and average deal size" style={{ height: 'auto' }}>{[0, 25, 50, 75, 100].map((v) => <text key={v} className="tick" x={X(v)} y={218} textAnchor="middle">{v}%</text>)}<line className="ax" x1={44} x2={484} y1={200} y2={200} /><line className="gl" x1={X(ax)} x2={X(ax)} y1={14} y2={200} /><line className="gl" x1={44} x2={484} y1={Y(ay)} y2={Y(ay)} /><text x={44} y={10}>Average deal</text><text x={484} y={236} textAnchor="end">Deals won</text>{points.map((q, i) => <g key={q.name}><circle cx={X(q.x)} cy={Y(q.y)} r={6} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} /><text x={X(q.x) + (q.x > 80 ? -10 : 10)} y={Y(q.y) + 4} textAnchor={q.x > 80 ? 'end' : 'start'}>{q.name}</text><circle className="hit" cx={X(q.x)} cy={Y(q.y)} r={16} tabIndex={0} aria-label={`${q.name}: wins ${q.x}%, average ${money(q.y)}`} onMouseEnter={() => setOn(i)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(i)} onBlur={() => setOn(null)} /></g>)}</svg>{p && <div className="tip" style={{ left: `${Math.min(70, (X(p.x) / 500) * 100)}%`, top: `${(Y(p.y) / 240) * 100}%` }}><div className="t">{p.name}</div><div className="l"><b>{p.x}%</b><span className="muted">won of {p.n}</span></div><div className="l"><b>{money(p.y)}</b><span className="muted">average</span></div></div>}<p className="small muted">The lines show the average. Top right is best.</p></div>;
}
export const CATS = [['closed', 'Won', 'var(--s1)'], ['commit', 'Almost certain', 'var(--s2)'], ['best', 'Possible', 'var(--s3)'], ['pipeline', 'Early', 'var(--s4)']] as const;
export function Meter({ r, scale, height = 14 }: { r: any; scale: number; height?: number }) {
  const app = useApp();
  return <div style={{ position: 'relative', display: 'flex', gap: 2, height }} role="img" aria-label={CATS.map(([k, l]) => `${l} ${app.fmt.money(r[k])}`).join(', ')}>{CATS.map(([k, l, c]) => r[k] > 0 && <span key={k} title={`${l}: ${app.fmt.money(r[k])}`} style={{ width: `${(r[k] / scale) * 100}%`, minWidth: 2, background: c, borderRadius: 3 }} />)}{r.target > 0 && r.target <= scale && <span title={`Target: ${app.fmt.money(r.target)}`} style={{ position: 'absolute', left: `${(r.target / scale) * 100}%`, top: -4, bottom: -4, width: 2, background: 'var(--ink)' }} />}</div>;
}
function Outlook({ d, money }: { d: any; money: (n: number) => string }) {
  const t = d.total, scale = Math.max(1, t.target, t.closed + t.commit + t.best + t.pipeline);
  return <div className="col g12"><div className="row wrap g24">{CATS.map(([k, l]) => <div key={k}><div className="muted small">{l}</div><div className="kpi">{money(t[k])}</div></div>)}{t.target > 0 && <div><div className="muted small">Target</div><div className="kpi">{money(t.target)}</div></div>}</div><Meter r={t} scale={scale} height={16} /><div className="row"><div className="grow"><Legend items={CATS.map(([, name, color]) => ({ name, color }))} /></div><Link className="small" href="/forecast">Open forecast</Link></div></div>;
}

/* ---------- choosing what to show ---------- */
function Configure({ first, onClose, onSave }: { first: W; onClose: () => void; onSave: (w: W) => void }) {
  const app = useApp(), [w, setW] = useState(first), own = useRef(first.title), m = w.module ? app.mod(w.module) : undefined, { data: reports } = useGet<any[]>(w.type === 'report' ? '/reports' : null);
  const set = (x: Partial<W>) => setW({ ...w, ...x }), def = w.def!, dates = m?.fields.filter(isDateField) ?? [], filterOf = w.def ? w.def.filter : w.filter, setFilter = (f: Filter) => (w.def ? set({ def: { ...def, filter: f } }) : set({ filter: f }));
  const pickModule = (module: string) => { const d = defaults(app, w.type), base = { ...w, module, filter: undefined, metric: d.metric, dateField: d.dateField && 'created_at', def: d.def && { ...d.def, columns: ['name', 'owner_id'] } }; setW(base); };
  const clean = useMemo<W>(() => ({ ...w, title: w.title.trim() || own.current, ...(w.filter ? { filter: ready(w.filter) } : {}), ...(w.def ? { def: { ...w.def, filter: ready(w.def.filter), groups: w.def.groups?.filter((g) => g.field), pivot: w.def.pivot?.field ? w.def.pivot : null } } : {}) }), [w]);
  const needs = (w.metric && w.metric.fn !== 'count' && !w.metric.field) || (w.type === 'chart' && !clean.def?.groups?.length) || (w.type === 'report' && !w.reportId);
  const metric = (x: { fn: string; field?: string }, up: (v: any) => void) => <div className="row g6"><Select auto aria-label="What to show" value={x.fn} onChange={(fn) => up({ fn, field: fn === 'count' ? undefined : x.field })} options={[{ value: 'count', label: `Number of ${m!.plural.toLowerCase()}` }, { value: 'sum', label: 'Total' }, { value: 'avg', label: 'Average' }, { value: 'min', label: 'Lowest' }, { value: 'max', label: 'Highest' }]} />{x.fn !== 'count' && <div className="grow"><FieldPicker linked module={w.module!} pick={(f) => isNum(f) && !f.encrypted} value={x.field} onChange={(field) => up({ ...x, field })} /></div>}</div>;
  return (
    <Dialog title={first.id ? 'Change component' : `Add: ${KINDS.find((k) => k[0] === w.type)?.[1].toLowerCase()}`} wide="xl" onClose={onClose} onSubmit={() => !needs && onSave(clean)} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" disabled={!!needs}>{first.id ? 'Done' : 'Add'}</Button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: innerWidth > 860 ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr', gap: 24, alignItems: 'start' }}>
        <div className="col g16">
          <Field label="Title"><Input value={w.title} onChange={(title) => set({ title })} maxLength={120} /></Field>
          {w.type === 'report' && <Field label="Report"><Select value={w.reportId ?? ''} empty="Choose a report" onChange={(r) => set({ reportId: Number(r) || undefined, title: reports?.find((x) => x.id === Number(r))?.name ?? w.title })} options={(reports ?? []).map((r) => ({ value: String(r.id), label: r.name }))} /></Field>}
          {['kpi', 'chart', 'table', 'target', 'leaderboard', 'trend'].includes(w.type) && <Field label="About"><Select value={w.module} onChange={pickModule} options={app.modules.filter((x) => x.perms?.read).map((x) => ({ value: x.key, label: x.plural }))} /></Field>}
          {m && ['kpi', 'target', 'leaderboard', 'trend'].includes(w.type) && <Field label="Show">{metric(w.metric ?? { fn: 'count' }, (x) => set({ metric: x }))}</Field>}
          {w.type === 'target' && <Field label="Goal"><NumberInput value={w.goal} onChange={(goal) => set({ goal: goal ?? 0 })} /></Field>}
          {m && w.type === 'chart' && <><Field label="Show">{metric(def.metrics?.[0] ?? { fn: 'count' }, (x) => set({ def: { ...def, metrics: [x] } }))}</Field><Field label="Group by"><div className="row g6"><div className="grow"><FieldPicker linked tags pick={canGroup} module={w.module!} value={def.groups?.[0]?.field} onChange={(field) => set({ def: { ...def, groups: [{ field, ...(isDateField(fromPath(app, w.module!, field)) ? { by: 'month' } : {}) }] } })} /></div>{isDateField(fromPath(app, w.module!, def.groups?.[0]?.field ?? '')) && <Select auto aria-label="Period" value={def.groups![0].by ?? 'month'} onChange={(by) => set({ def: { ...def, groups: [{ ...def.groups![0], by: by as any }] } })} options={['day', 'week', 'month', 'quarter', 'year'].map((x) => ({ value: x, label: `by ${x}` }))} />}</div></Field><div className="fields"><Field label="Split by"><FieldPicker pick={canGroup} linked module={w.module!} placeholder="Not split" value={def.pivot?.field} onChange={(field) => set({ def: { ...def, pivot: field ? { field, ...(isDateField(fromPath(app, w.module!, field)) ? { by: 'quarter' } : {}) } : null }, chart: field && w.chart === 'donut' ? 'stacked' : w.chart })} />{def.pivot?.field && <button className="link small" onClick={() => set({ def: { ...def, pivot: null } })}>Do not split</button>}</Field><Field label="Chart"><Select value={w.chart} onChange={(chart) => set({ chart })} options={CHARTS.slice(1).map(([value, label]) => ({ value, label }))} /></Field><Field label="Order"><Select value={def.order ?? 'label'} onChange={(order) => set({ def: { ...def, order } })} options={[{ value: 'label', label: 'By name or date' }, { value: 'value', label: 'Highest first' }]} /></Field></div></>}
          {m && w.type === 'table' && <Field label="Columns"><Columns app={app} module={w.module!} value={def.columns ?? []} onChange={(columns) => set({ def: { ...def, columns } })} /></Field>}
          {m && ['kpi', 'chart', 'table', 'target', 'leaderboard'].includes(w.type) && <div className="fields"><Field label="Period"><Select value={w.period ?? 'all'} onChange={(period) => set({ period, dateField: w.dateField ?? 'created_at' })} options={PERIODS} /></Field>{(w.period ?? 'all') !== 'all' && <Field label="Counted by"><Select value={w.dateField ?? 'created_at'} onChange={(dateField) => set({ dateField })} options={dates.map((f) => ({ value: f.key, label: f.label }))} /></Field>}</div>}
          {w.type === 'trend' && <Field label="Counted by"><Select value={w.dateField ?? 'created_at'} onChange={(dateField) => set({ dateField })} options={dates.map((f) => ({ value: f.key, label: f.label }))} /></Field>}
          {w.type === 'kpi' && (w.period ?? 'all') !== 'all' && <Check checked={!!w.compare} onChange={(compare) => set({ compare })}>Compare with the period before</Check>}
          {['funnel', 'top_products', 'activity'].includes(w.type) && <Field label="Period"><Select value={w.period} onChange={(period) => set({ period })} options={PERIODS.filter((p) => p.value !== 'all')} /></Field>}
          {['funnel', 'stage_time'].includes(w.type) && app.pipelines.length > 1 && <Field label="Pipeline"><Select value={w.pipeline ?? app.pipelines.find((p) => p.isDefault)?.name} onChange={(pipeline) => set({ pipeline })} options={app.pipelines.map((p) => p.name)} /></Field>}
          {m && <Field label="Only count some"><FilterBuilder module={w.module!} value={filterOf} onChange={setFilter} empty={`All ${m.plural.toLowerCase()}.`} /></Field>}
        </div>
        <div className="card" style={{ position: 'sticky', top: 0 }}><div className="card-head"><h2 className="grow clip">{w.title || 'Preview'}</h2><span className="faint small">Preview</span></div><div className="card-body" style={{ minHeight: 160 }}>{needs ? <p className="muted">Choose what to show.</p> : <Widget w={clean} />}</div></div>
      </div>
    </Dialog>
  );
}

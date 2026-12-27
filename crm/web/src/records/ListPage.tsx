import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BarChart3, Calendar, Check as Tick, ChevronDown, ChevronLeft, ChevronRight, Columns3, Copy, Download, Filter as FilterIcon, GripVertical, KanbanSquare, List, MoreHorizontal, Pencil, Plus, Printer, Save, Star, Table2, Trash2, Upload, Users } from 'lucide-react';
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { hasRules, countRules } from '../../../shared/filter.ts';
import type { FieldDef, Filter } from '../../../shared/types.ts';
import { api, download } from '../lib/api.ts';
import { client, openForm, reboot, touched, useApp, useGet } from '../lib/app.tsx';
import { store } from '../lib/store.ts';
import { ask, attempt, Button, Check, cx, Dialog, Empty, fail, Field, Input, LinkBtn, Loading, Menu, Picker, Pop, SearchBox, Segmented, Select, Skeleton, toast, useSort, useTitle } from '../ui/kit.tsx';
import { Icon } from '../ui/icons.tsx';
import { Board } from './Board.tsx';
import { BulkBar } from './Bulk.tsx';
import { describeFilter, fieldChoices, FilterBuilder, ready } from './Filters.tsx';
import { canQuick, QuickEdit } from './QuickEdit.tsx';
import { fromPath, isNum, pathLabel, Value } from './values.tsx';

const RecordPage = lazy(() => import('./RecordPage.tsx'));
const ListChart = lazy(() => import('./ListChart.tsx'));
const ListCalendar = lazy(() => import('./ListCalendar.tsx'));

export type Kind = 'table' | 'kanban' | 'split' | 'chart' | 'calendar';
export interface View { id: number; name: string; kind: Kind; shared: boolean; system: boolean; filter: Filter; columns: string[]; sort: { field: string; dir: 'asc' | 'desc' }[]; group: string | null; by: string; canEdit: boolean }
interface State { view: number | null; kind: Kind; filter: Filter; columns: string[]; sort: View['sort']; group: string | null; q: string; page: number; size: number }
/** What each list looked like, so going back from a record brings you to the same place. */
const memory = new Map<string, State>();
/** Ids of the list a record was opened from, for “next” and “previous”. */
export const trail = store<{ module: string; ids: number[] } | null>(null);
const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
const fromView = (v: View): Omit<State, 'q' | 'page' | 'size'> => ({ view: v.id, kind: v.kind, filter: v.filter ?? { logic: 'and', rules: [] }, columns: v.columns, sort: v.sort, group: v.group });

export default function ListPage({ module }: { module: string }) {
  const app = useApp(), m = app.mod(module);
  const { data: views, error, refetch } = useGet<View[]>(m ? `/views/${module}` : null, { key: ['views', module], stale: 60000 });
  useTitle(m?.plural ?? '');
  if (!m) return <div className="page"><Empty title="This list is not available">It may have been renamed or removed, or you may not have access to it.</Empty></div>;
  if (!views) return <div className="page"><h1 className="mb16">{m.plural}</h1><div className="card"><Loading error={error} rows={8} retry={refetch} /></div></div>;
  return <ListView key={module} module={module} views={views} />;
}
function ListView({ module, views }: { module: string; views: View[] }) {
  const app = useApp(), m = app.mod(module)!, [, go] = useLocation(), search = useSearch();
  const [s, setS] = useState<State>(() => {
    const p = new URLSearchParams(search), asked = Number(p.get('view')), pref = app.user.prefs[`view:${module}`];
    const was = memory.get(module);
    if (was && !asked && !p.get('filter') && !p.get('q')) return was;
    const v = views.find((x) => x.id === asked) ?? views.find((x) => x.id === pref) ?? views[0];
    let filter: Filter | null = null;
    try { filter = p.get('filter') ? JSON.parse(p.get('filter')!) : null; } catch { /* ignore a broken link */ }
    return { ...(v ? fromView(v) : { view: null, kind: 'table' as Kind, filter: { logic: 'and', rules: [] }, columns: ['name'], sort: [], group: null }), ...(filter ? { filter, kind: 'table' as Kind } : {}), q: p.get('q') ?? '', page: 1, size: Number(app.user.prefs.rows) || 50 };
  });
  const [showFilter, setShowFilter] = useState(false), [picked, setPicked] = useState<Set<number>>(new Set()), [all, setAll] = useState(false), [saveAs, setSaveAs] = useState<null | 'new' | 'rename'>(null);
  memory.set(module, s);
  useEffect(() => { if (search && /(^|&)(view|filter|q)=/.test(search)) go(`/m/${module}`, { replace: true }); }, [search]);
  const patch = useCallback((x: Partial<State>) => { setS((o) => ({ ...o, page: 1, ...x })); setPicked(new Set()); setAll(false); }, []);
  const view = views.find((v) => v.id === s.view), modified = !!view && !same({ f: ready(s.filter), c: s.columns, s: s.sort, k: s.kind, g: s.group }, { f: ready(view.filter), c: view.columns, s: view.sort, k: view.kind, g: view.group });
  const filter = useMemo(() => ready(s.filter), [s.filter]), n = countRules(filter);
  const columns = useMemo(() => s.columns.filter((c) => c === 'tags' || fromPath(app, module, c)), [s.columns, app]);
  const query = useMemo(() => ({ filter: n ? filter : undefined, q: s.q || undefined, sort: s.sort.length ? s.sort : undefined }), [filter, s.q, s.sort]);
  const { data: count } = useQuery({ queryKey: ['count', module, query.filter, query.q], queryFn: () => api.post<{ count: number }>(`/records/${module}/count`, { filter: query.filter, q: query.q }).then((r) => r.count), placeholderData: keepPreviousData });
  const choose = (v: View) => { patch(fromView(v)); setShowFilter(false); };
  const refreshViews = () => client.invalidateQueries({ queryKey: ['views', module] });
  const body = (over: any = {}) => ({ name: view?.name ?? 'My view', shared: view?.shared ?? false, kind: s.kind, filter, columns: s.columns, sort: s.sort, group: s.group, ...over });
  const canGroup = m.fields.filter((f) => ['picklist', 'user', 'boolean'].includes(f.type) && !f.readonly);
  const dates = m.fields.filter((f) => ['date', 'datetime'].includes(f.type));
  const setKind = (kind: Kind) => patch({ kind, group: kind === 'kanban' ? (canGroup.some((f) => f.key === s.group) ? s.group : module === 'deals' ? 'stage' : canGroup.find((f) => f.key === 'status')?.key ?? canGroup[0]?.key ?? null) : kind === 'calendar' ? (dates.some((f) => f.key === s.group) ? s.group : (dates.find((f) => ['close_date', 'due_date', 'start_at', 'start_date', 'valid_until'].includes(f.key)) ?? dates[0]).key) : kind === 'chart' ? s.group : s.group });
  const kinds: [Kind, string, ReactNode][] = [['table', 'Table', <Table2 key="t" size={15} />], ...(canGroup.length ? [['kanban', 'Board', <KanbanSquare key="k" size={15} />] as [Kind, string, ReactNode]] : []), ['split', 'List with details', <List key="s" size={15} />], ['chart', 'Chart', <BarChart3 key="c" size={15} />], ['calendar', 'Calendar', <Calendar key="d" size={15} />]];
  const star = app.user.prefs[`view:${module}`] === s.view;
  return (
    <div className={cx('page', (s.kind === 'kanban' || s.kind === 'split') && 'fill')}>
      <div className="page-head">
        <div className="grow row g8 wrap">
          <h1>{m.plural}</h1>
          <Menu align="start" label="Views" button={(p) => <button {...p} className="btn ghost" style={{ fontWeight: 500 }}><span className="clip" style={{ maxWidth: 220 }}>{view?.name ?? 'Custom'}</span>{modified && <span className="faint small">changed</span>}<ChevronDown size={14} /></button>} items={[...views.map((v) => ({ label: v.name, on: v.id === s.view, onClick: () => choose(v), hint: !v.shared ? 'only you' : undefined })), { sep: true }, { label: 'New view…', icon: <Plus size={15} />, onClick: () => setSaveAs('new') }]} />
          {count !== undefined && <span className="muted num" aria-live="polite">{count.toLocaleString()}</span>}
          {modified && <span className="row g4">{view!.canEdit && <Button size="s" kind="soft" icon={<Save size={13} />} onClick={() => attempt(async () => { await api.put(`/views/${module}/${view!.id}`, body()); await refreshViews(); }, 'View saved')}>Save view</Button>}<Button size="s" kind="ghost" onClick={() => setSaveAs('new')}>Save as new</Button><Button size="s" kind="ghost" onClick={() => choose(view!)}>Reset</Button></span>}
        </div>
        <Menu label="List options" button={(p) => <Button kind="ghost" aria-label="More" icon={<MoreHorizontal size={18} />} {...p} />} items={[
          view && { label: star ? 'This is your first view' : 'Always start with this view', icon: <Star size={15} />, disabled: star, onClick: async () => { await api.patch('/me/prefs', { [`view:${module}`]: s.view }); await reboot(); toast('This view opens first from now on'); } },
          view?.canEdit && { label: 'Rename or share view', icon: <Pencil size={15} />, onClick: () => setSaveAs('rename') },
          view?.canEdit && views.length > 1 && { label: 'Delete view', icon: <Trash2 size={15} />, danger: true, onClick: async () => { if (await ask({ title: `Delete the view “${view.name}”?`, body: 'The records stay.', yes: 'Delete', danger: true })) { await api.del(`/views/${module}/${view.id}`); choose(views.find((v) => v.id !== view.id)!); await refreshViews(); } } },
          { sep: true },
          m.perms?.import && { label: 'Import from Excel or CSV', icon: <Upload size={15} />, to: `/m/${module}/import` },
          m.perms?.export && { label: 'Export to Excel', icon: <Download size={15} />, onClick: () => download(`/export/${module}`, { query, format: 'xlsx', columns }) },
          m.perms?.export && { label: 'Export everything to CSV', icon: <Download size={15} />, onClick: () => download(`/export/${module}`, { query, format: 'csv' }) },
          m.perms?.edit && ['leads', 'contacts', 'accounts', 'vendors', 'products', 'deals'].includes(module) && { label: 'Find duplicates', icon: <Users size={15} />, to: `/m/${module}/duplicates` },
          { label: 'Print', icon: <Printer size={15} />, onClick: () => window.print() },
          app.admin('customize') && { sep: true }, app.admin('customize') && { label: `Customize ${m.plural.toLowerCase()}`, icon: <Columns3 size={15} />, to: `/settings/modules/${module}` },
        ]} />
        {m.perms?.create && <Button kind="primary" icon={<Plus size={16} />} onClick={() => openForm({ module, values: s.kind === 'kanban' && module === 'deals' ? {} : undefined })}>New {m.label.toLowerCase()}</Button>}
      </div>
      <div className={s.kind === 'kanban' ? '' : 'card list-card'}>
        <div className="toolbar" style={s.kind === 'kanban' ? { border: 0, padding: '0 0 10px' } : undefined}>
          <div style={{ width: 260, maxWidth: '100%', flex: '1 1 180px', maxInlineSize: 300 }}><SearchBox small value={s.q} onChange={(q) => patch({ q })} placeholder={`Search ${m.plural.toLowerCase()}`} /></div>
          <Button size="s" className={n || showFilter ? 'on' : ''} aria-expanded={showFilter} icon={<FilterIcon size={14} />} onClick={() => { if (!showFilter && !s.filter.rules.length) { const f = m.fields.find((x) => x.key === (module === 'deals' ? 'stage' : 'status')) ?? m.fields.find((x) => x.type === 'picklist') ?? m.fields[0]; setS({ ...s, filter: { logic: 'and', rules: [{ field: f.key, op: f.type === 'picklist' ? 'any' : 'contains', value: f.type === 'picklist' ? [] : '' }] } }); } setShowFilter(!showFilter); }}>Filter{n > 0 && <span className="badge">{n}</span>}</Button>
          {n > 0 && !showFilter && <span className="muted small clip hide-s" style={{ maxWidth: '40%' }} title={describeFilter(app, module, filter)}>{describeFilter(app, module, filter)}</span>}
          {n > 0 && <button className="link small" onClick={() => { patch({ filter: { logic: 'and', rules: [] } }); setShowFilter(false); }}>Clear</button>}
          <span className="grow" />
          {s.kind === 'kanban' && <Select small auto aria-label="Group by" value={s.group ?? ''} onChange={(group) => patch({ group })} options={canGroup.map((f) => ({ value: f.key, label: `By ${f.label.toLowerCase()}` }))} />}
          {s.kind === 'calendar' && <Select small auto aria-label="Date to show" value={s.group ?? ''} onChange={(group) => patch({ group })} options={dates.map((f) => ({ value: f.key, label: f.label }))} />}
          {(s.kind === 'kanban' || s.kind === 'split') && <SortMenu module={module} sort={s.sort} onChange={(sort) => patch({ sort })} />}
          {s.kind !== 'chart' && s.kind !== 'calendar' && <ColumnMenu module={module} columns={s.columns} onChange={(c) => patch({ columns: c })} />}
          <Segmented label="Show as" value={s.kind} onChange={setKind} options={kinds.map(([value, title, label]) => ({ value, title, label }))} />
        </div>
        {showFilter && <div style={{ padding: 14, borderBottom: s.kind === 'kanban' ? 0 : '1px solid var(--line)', background: 'var(--surface-2)' }} className={s.kind === 'kanban' ? 'card mb12' : ''}><FilterBuilder module={module} value={s.filter} onChange={(f) => patch({ filter: f })} /></div>}
        {picked.size > 0 && s.kind === 'table' && <BulkBar module={module} ids={[...picked]} total={count} query={query} all={all} setAll={setAll} clear={() => { setPicked(new Set()); setAll(false); }} />}
        {s.kind === 'table' ? <Table module={module} columns={columns} query={query} s={s} patch={patch} setPage={(page) => { setS({ ...s, page }); setPicked(new Set()); }} count={count} picked={picked} setPicked={(p) => { setPicked(p); setAll(false); }} all={all} filtered={n > 0 || !!s.q} />
          : s.kind === 'kanban' && s.group ? <Board module={module} group={s.group} query={query} columns={columns} />
            : s.kind === 'split' ? <Split module={module} query={query} columns={columns} />
              : <Suspense fallback={<Skeleton rows={6} />}>{s.kind === 'chart' ? <ListChart module={module} query={query} group={s.group} setGroup={(group) => patch({ group })} /> : s.group && <ListCalendar module={module} query={query} field={s.group} />}</Suspense>}
      </div>
      {saveAs && <SaveView view={saveAs === 'rename' ? view! : null} canShare={app.admin('customize') || app.admin('reports')} onClose={() => setSaveAs(null)} save={async (x) => { if (saveAs === 'rename') await api.put(`/views/${module}/${view!.id}`, { ...body(), ...fromView(view!), ...x }); else { const { id } = await api.post(`/views/${module}`, body(x)); setS((o) => ({ ...o, view: id })); } await refreshViews(); setSaveAs(null); toast('View saved'); }} />}
    </div>
  );
}
function SaveView({ view, canShare, onClose, save }: { view: View | null; canShare: boolean; onClose: () => void; save: (x: { name: string; shared: boolean }) => Promise<void> }) {
  const [name, setName] = useState(view?.name ?? ''), [shared, setShared] = useState(view?.shared ?? false), [busy, setBusy] = useState(false);
  return <Dialog title={view ? 'Rename or share view' : 'Save as a new view'} wide="s" onClose={onClose} onSubmit={async () => { if (!name.trim()) return; setBusy(true); try { await save({ name: name.trim(), shared }); } catch (e) { fail(e); setBusy(false); } }} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={!name.trim()}>Save</Button></>}><div className="col g16"><Field label="Name" hint="Keeps the current filter, columns, sorting and layout."><Input value={name} onChange={setName} autoFocus maxLength={80} placeholder="For example: Hot leads in Berlin" /></Field>{canShare && <Check checked={shared} onChange={setShared}>Everyone can use it</Check>}</div></Dialog>;
}

/* ---------- columns and sorting ---------- */
function ColumnMenu({ module, columns, onChange }: { module: string; columns: string[]; onChange: (c: string[]) => void }) {
  const app = useApp(), sort = useSort(columns, onChange), list = useMemo(() => fieldChoices(app, module, { tags: true, pick: (f) => !['subform'].includes(f.type) }), [app, module]);
  return <Pop align="end" width={300} label="Columns" button={(p) => <Button size="s" icon={<Columns3 size={14} />} {...p}>Columns</Button>}>{() => <div style={{ padding: 10 }} className="col g8"><Picker value={null} options={list.filter((o) => !columns.includes(o.value))} label="Add a column" placeholder="Add a column" small onChange={(v) => v && onChange([...columns, v])} /><ul>{columns.map((c, i) => <li key={c} {...sort.item(i)} className={cx('row g6', sort.over === i && 'dropping')} style={{ minHeight: 32 }}><span {...sort.handle(i)}><GripVertical size={14} /></span><span className="grow clip">{pathLabel(app, module, c)}</span>{columns.length > 1 && <Button size="s" kind="ghost" aria-label={`Remove ${pathLabel(app, module, c)}`} icon={<Trash2 size={13} />} onClick={() => onChange(columns.filter((x) => x !== c))} />}</li>)}</ul></div>}</Pop>;
}
function SortMenu({ module, sort, onChange }: { module: string; sort: View['sort']; onChange: (s: View['sort']) => void }) {
  const app = useApp(), s = sort[0], m = app.mod(module)!;
  const pick = m.fields.filter((f) => ['text', 'date', 'datetime', 'currency', 'number', 'decimal', 'picklist'].includes(f.type)).slice(0, 14);
  return <Menu label="Sort" button={(p) => <Button size="s" {...p} icon={s?.dir === 'desc' ? <ArrowDown size={14} /> : <ArrowUp size={14} />}>{s ? pathLabel(app, module, s.field) : 'Sort'}</Button>} items={[...pick.map((f) => ({ label: f.label, on: s?.field === f.key, onClick: () => onChange([{ field: f.key, dir: s?.field === f.key && s.dir === 'asc' ? 'desc' : 'asc' }]) }))]} />;
}

/* ---------- table ---------- */
export function useRows(module: string, body: any, on = true) {
  return useQuery({ queryKey: ['list', module, body], queryFn: ({ signal }) => api.post<{ rows: any[]; hasMore: boolean }>(`/records/${module}/query`, body, { signal }), placeholderData: keepPreviousData, enabled: on });
}
function Table({ module, columns, query, s, patch, setPage, count, picked, setPicked, all, filtered }: { module: string; columns: string[]; query: any; s: State; patch: (x: Partial<State>) => void; setPage: (n: number) => void; count?: number; picked: Set<number>; setPicked: (s: Set<number>) => void; all: boolean; filtered: boolean }) {
  const app = useApp(), m = app.mod(module)!, [, go] = useLocation(), last = useRef<number | null>(null), [cell, setCell] = useState<{ rec: any; f: FieldDef; el: HTMLElement } | null>(null);
  const { data, error, isPlaceholderData, refetch } = useRows(module, { ...query, page: s.page, pageSize: s.size, columns });
  const fields = useMemo(() => columns.map((c) => ({ key: c, f: c === 'tags' ? null : fromPath(app, module, c)! })), [columns, app]);
  const sums = fields.filter(({ key, f }) => f && !key.includes('.') && isNum(f) && f.type !== 'percent' && f.options.result !== 'percent' && !['score', 'probability'].includes(key)).map((x) => x.key);
  const { data: totals } = useQuery({ queryKey: ['totals', module, query.filter, query.q, sums], queryFn: () => api.post<{ sums: Record<string, number> }>(`/records/${module}/totals`, { filter: query.filter, q: query.q, columns: sums }).then((r) => r.sums), enabled: sums.length > 0 && !!data?.rows.length, placeholderData: keepPreviousData });
  const rows = data?.rows ?? [];
  useEffect(() => { if (data) trail.set({ module, ids: data.rows.map((r) => r.id) }); }, [data]);
  const tick = useCallback((id: number, on: boolean, shift: boolean) => {
    const n = new Set(picked), ids = rows.map((r) => r.id);
    if (shift && last.current !== null) { const a = ids.indexOf(last.current), b = ids.indexOf(id); if (a >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) if (on) n.add(ids[i]); else n.delete(ids[i]); }
    if (on) n.add(id); else n.delete(id);
    last.current = id; setPicked(n);
  }, [picked, rows]);
  const latest = useRef(tick); latest.current = tick;
  const onTick = useCallback((id: number, on: boolean, shift: boolean) => latest.current(id, on, shift), []);
  const onEdit = useCallback((rec: any, f: FieldDef, el: HTMLElement) => setCell({ rec, f, el }), []);
  if (!data) return <Loading error={error} rows={10} retry={refetch} />;
  if (!rows.length) return filtered ? <Empty icon={<FilterIcon size={26} />} title="Nothing matches" action={<Button onClick={() => patch({ filter: { logic: 'and', rules: [] }, q: '' })}>Clear search and filter</Button>}>Try fewer conditions or a shorter search.</Empty>
    : <Empty icon={<Icon name={m.icon} size={28} />} title={`No ${m.plural.toLowerCase()} yet`} action={<>{m.perms?.create && <Button kind="primary" icon={<Plus size={16} />} onClick={() => openForm({ module })}>Add your first {m.label.toLowerCase()}</Button>}{m.perms?.import && <LinkBtn to={`/m/${module}/import`} icon={<Upload size={15} />}>Import from a file</LinkBtn>}</>}>Add one now, or bring in a list you already have.</Empty>;
  const sorted = (k: string) => s.sort.find((x) => x.field === k)?.dir, onPage = rows.filter((r) => picked.has(r.id)).length;
  const pages = count === undefined ? undefined : Math.max(1, Math.ceil(count / s.size));
  return (
    <>
      <div className={cx('tbl-wrap', isPlaceholderData && 'reload')} style={{ maxHeight: 'calc(100dvh - 232px)', minHeight: 200 }}>
        <table className="tbl">
          <thead><tr><th className="ck"><Check aria-label="Select all on this page" checked={onPage === rows.length} some={onPage > 0} onChange={(v) => setPicked(v ? new Set([...picked, ...rows.map((r) => r.id)]) : new Set())} /></th>
            {fields.map(({ key, f }, i) => { const d = sorted(key), can = f && !['multipicklist', 'related', 'subform', 'file', 'textarea'].includes(f.type) && !f.encrypted; return <th key={key} className={cx(isNum(f!) && 'r', i === 0 && 'pin')} aria-sort={d ? (d === 'asc' ? 'ascending' : 'descending') : undefined}>{can ? <button onClick={(e) => { const next: View['sort'][number] = { field: key, dir: d === 'asc' ? 'desc' : 'asc' }; patch({ sort: e.shiftKey ? [...s.sort.filter((x) => x.field !== key), next].slice(-3) : [next] }); }}><span className="clip">{pathLabel(app, module, key)}</span>{d && (d === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button> : pathLabel(app, module, key)}</th>; })}<th className="acts" /></tr></thead>
          <tbody>{rows.map((r) => <Row key={r.id} module={module} r={r} fields={fields} on={all || picked.has(r.id)} onTick={onTick} onEdit={onEdit} canEdit={!!m.perms?.edit} go={go} />)}</tbody>
          {totals && Object.keys(totals).length > 0 && <tfoot><tr><td /><td className="pin" style={{ background: 'var(--surface-2)' }}>Total</td>{fields.slice(1).map(({ key, f }) => <td key={key} className={isNum(f!) ? 'r' : ''}>{totals[key] !== undefined && f ? (f.type === 'currency' || f.options.result === 'currency' ? app.fmt.money(totals[key]) : app.fmt.num(totals[key])) : ''}</td>)}<td /></tr></tfoot>}
        </table>
      </div>
      <div className="pager">
        <span className="muted small num">{((s.page - 1) * s.size + 1).toLocaleString()}–{((s.page - 1) * s.size + rows.length).toLocaleString()}{count !== undefined && ` of ${count.toLocaleString()}`}</span><span className="grow" />
        <Select small auto aria-label="Rows per page" value={s.size} onChange={(v) => { patch({ size: Number(v) }); api.patch('/me/prefs', { rows: Number(v) }).catch(() => {}); }} options={['25', '50', '100', '200'].map((v) => ({ value: v, label: `${v} per page` }))} />
        <Button size="s" kind="ghost" aria-label="Previous page" disabled={s.page <= 1} icon={<ChevronLeft size={16} />} onClick={() => setPage(s.page - 1)} />
        {pages !== undefined && pages > 1 && <span className="small num nowrap">{s.page.toLocaleString()} / {pages.toLocaleString()}</span>}
        <Button size="s" kind="ghost" aria-label="Next page" disabled={!data.hasMore} icon={<ChevronRight size={16} />} onClick={() => setPage(s.page + 1)} />
      </div>
      {cell && <QuickEdit module={module} rec={cell.rec} f={cell.f} anchor={cell.el} onClose={() => setCell(null)} />}
    </>
  );
}
export const prefetch = (module: string, id: number) => client.prefetchQuery({ queryKey: ['rec', module, id], queryFn: () => api.get(`/records/${module}/${id}`), staleTime: 10000 });
const Row = memo(function Row({ module, r, fields, on, onTick, onEdit, canEdit, go }: { module: string; r: any; fields: { key: string; f: FieldDef | null }[]; on: boolean; onTick: (id: number, on: boolean, shift: boolean) => void; onEdit: (rec: any, f: FieldDef, el: HTMLElement) => void; canEdit: boolean; go: (p: string) => void }) {
  const app = useApp(), t = useRef<any>(0), to = `/m/${module}/${r.id}`, click = useRef<any>(0);
  return (
    <tr className={cx('click', on && 'sel')} onPointerEnter={() => { t.current = setTimeout(() => prefetch(module, r.id), 90); }} onPointerLeave={() => clearTimeout(t.current)}
      onClick={(e) => { if ((e.target as HTMLElement).closest('a, button, input, label') || getSelection()?.toString()) return; if (e.detail > 1) return clearTimeout(click.current); click.current = setTimeout(() => go(to), canEdit ? 190 : 0); }}
      onDoubleClick={(e) => { clearTimeout(click.current); const td = (e.target as HTMLElement).closest('td'), f = fields[Number(td?.dataset.i)]?.f, key = fields[Number(td?.dataset.i)]?.key; if (td && f && canEdit && !r.locked && !key.includes('.') && canQuick(f)) { getSelection()?.removeAllRanges(); onEdit(r, f, td); } }}>
      <td className="ck" onClick={(e) => e.stopPropagation()}><label className="check"><input type="checkbox" checked={on} aria-label={`Select ${r.name}`} onChange={() => {}} onClick={(e) => onTick(r.id, !on, e.shiftKey)} /></label></td>
      {fields.map(({ key, f }, i) => <td key={key} data-i={i} className={cx(f && isNum(f) && 'r', i === 0 && 'pin first')}>{i === 0 ? <Link href={to}>{f && f.key !== 'name' ? <Value f={f} rec={r} path={key} plain /> : r.name}</Link> : key === 'tags' ? <span className="row g4">{(r.tags ?? []).map((x: any) => <span key={x.name} className={`tag c-${x.color || 'gray'}`}>{x.name}</span>)}</span> : <Value f={f!} rec={r} path={key} />}</td>)}
      <td className="acts" onClick={(e) => e.stopPropagation()}><Menu label="Row actions" button={(p) => <Button size="s" kind="ghost" aria-label={`Actions for ${r.name}`} icon={<MoreHorizontal size={16} />} {...p} />} items={rowMenu(app, module, r)} /></td>
    </tr>
  );
});
export function rowMenu(app: ReturnType<typeof useApp>, module: string, r: any) {
  const p = app.perms(module);
  return [
    { label: 'Open', icon: <Tick size={15} />, to: `/m/${module}/${r.id}` },
    p.edit && { label: 'Edit', icon: <Pencil size={15} />, onClick: () => openForm({ module, id: r.id }) },
    p.edit && ['tasks', 'meetings', 'calls'].includes(module) && !['Completed', 'Held'].includes(r.status) && { label: 'Mark as done', icon: <Tick size={15} />, onClick: async () => { await api.post(`/activities/${module}/${r.id}/complete`, { done: true }); touched(module, r.id); } },
    p.create && { label: 'Copy', icon: <Copy size={15} />, onClick: async () => { const x = await api.post(`/records/${module}/${r.id}/clone`); touched(module); openForm({ module, id: x.id, title: 'Copy of ' + r.name, onSaved: () => touched(module) }); } },
    p.delete && { sep: true }, p.delete && { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: () => remove(app, module, r) },
  ];
}
export async function remove(app: ReturnType<typeof useApp>, module: string, r: any): Promise<boolean> {
  const label = app.mod(module)?.label.toLowerCase() ?? 'record';
  if (!(await ask({ title: `Delete this ${label}?`, body: `“${r.name}” goes to the recycle bin, where you can get it back.`, yes: 'Delete', danger: true }))) return false;
  await api.del(`/records/${module}/${r.id}`);
  touched(module);
  toast(`${app.mod(module)?.label} deleted`, { action: { label: 'Undo', run: async () => { await api.post('/recycle-bin/restore', { items: [{ module, id: r.id }] }); touched(module, r.id); } } });
  return true;
}

/* ---------- list with details ---------- */
function Split({ module, query, columns }: { module: string; query: any; columns: string[] }) {
  const app = useApp(), [page, setPage] = useState(1), { data, error } = useRows(module, { ...query, columns, page, pageSize: 50 }), [sel, setSel] = useState<number | null>(null), rows = data?.rows ?? [], [, go] = useLocation(), narrow = innerWidth <= 860;
  const id = sel && rows.some((r) => r.id === sel) ? sel : rows[0]?.id;
  if (!data) return <Loading error={error} rows={8} />;
  if (!rows.length) return <Empty title="Nothing here">No records match.</Empty>;
  const subs = columns.filter((c) => c !== 'name' && c !== 'tags').slice(0, 3);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: narrow ? 'minmax(0, 1fr)' : 'minmax(230px, 310px) minmax(0, 1fr)', height: 'calc(100dvh - 190px)', minHeight: 420 }}>
      <div style={{ borderRight: '1px solid var(--line)', overflow: 'auto' }}><div className="rows">{rows.map((r) => <button key={r.id} aria-current={!narrow && r.id === id} style={{ display: 'block', background: !narrow && r.id === id ? 'var(--accent-soft)' : undefined }} onClick={() => (narrow ? go(`/m/${module}/${r.id}`) : setSel(r.id))}><div className="med clip">{r.name}</div><div className="small muted row g8" style={{ marginTop: 2 }}>{subs.map((c) => { const f = fromPath(app, module, c); return f && <span key={c} className={cx(!['picklist', 'user'].includes(f.type) && 'clip')} style={f.type === 'picklist' ? { flex: 'none' } : undefined}><Value f={f} rec={r} path={c} plain /></span>; })}</div></button>)}</div>{(page > 1 || data.hasMore) && <div className="pager"><Button size="s" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><span className="grow" /><Button size="s" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Next</Button></div>}</div>
      {!narrow && <div style={{ overflow: 'auto', background: 'var(--bg)' }}><Suspense fallback={<Skeleton />}>{id && <RecordPage key={id} module={module} id={id} inside />}</Suspense></div>}
    </div>
  );
}


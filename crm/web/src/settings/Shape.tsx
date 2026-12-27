import { ArrowLeft, Eye, EyeOff, Globe, GripVertical, ListChecks, Pencil, Plus, Trash2, TrendingUp, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'wouter';
import type { PickOption } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { reboot, refresh, useGet } from '../lib/app.tsx';
import { Icon, ICONS } from '../ui/icons.tsx';
import { NumberInput } from '../records/FieldInput.tsx';
import { Act, ask, attempt, Button, Card, Check, cx, Dialog, Empty, fail, Field, Input, Loading, Pop, plural, Segmented, Select, Tag, toast, useSort } from '../ui/kit.tsx';
import { ColorPicker, Page, Things, useSave } from './common.tsx';
import { ModuleEditor } from './ModuleEditor.tsx';

export function IconPicker({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return <Pop align="start" width={296} button={(p) => <button {...p} type="button" className="fake-input" style={{ width: 46, justifyContent: 'center' }} aria-label={`Icon: ${value}`}><Icon name={value} /></button>}>{(close) => <div style={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 2, padding: 8, maxHeight: 280, overflow: 'auto' }}>{Object.keys(ICONS).map((k) => <button key={k} type="button" aria-label={k} aria-pressed={k === value} className="btn ghost icon s" style={k === value ? { background: 'var(--accent-soft)', color: 'var(--accent-text)' } : undefined} onClick={() => { onChange(k); close(); }}><Icon name={k} /></button>)}</div>}</Pop>;
}

/* ---------- modules ---------- */
export function Modules({ rest }: { rest?: string }) {
  return rest ? <ModuleEditor key={rest} module={rest} /> : <ModuleList />;
}
function ModuleList() {
  const { data, error, refetch } = useGet<any[]>('/setup/modules', { stale: 0 }), [, go] = useLocation(), [list, setList] = useState<any[]>([]), [add, setAdd] = useState<any>(null);
  useEffect(() => { if (data) setList([...data].sort((a, b) => a.position - b.position)); }, [data]);
  const groups = [...new Set(list.map((m) => m.group))], done = async () => { await refetch(); await reboot(); };
  const order = (l: any[]) => { const flat = [...new Set(l.map((m) => m.group))].flatMap((g) => l.filter((m) => m.group === g)); setList(flat); attempt(async () => { await api.put('/setup/modules-order', flat.map((m) => ({ key: m.key, group: m.group }))); await done(); }); };
  return (
    <Page title="Modules and fields" help="Click a module to change its fields and form. Drag to change the order of the menu." action={<Button kind="primary" icon={<Plus size={16} />} onClick={() => setAdd({ label: '', plural: '', icon: 'box', group: groups[0] ?? 'Sales', activities: true, emails: false, currency: false, lineItems: false })}>New module</Button>}>
      {!data ? <div className="card"><Loading error={error} /></div> : <div className="col g16">{groups.map((g) => <Group key={g} name={g} groups={groups} list={list.filter((m) => m.group === g)} onOpen={(k) => go(`/settings/modules/${k}`)} onOrder={(l) => order(groups.flatMap((x) => (x === g ? l : list.filter((m) => m.group === x))))} onGroup={(k, to) => order(list.map((m) => (m.key === k ? { ...m, group: to } : m)))} onHide={(m) => attempt(async () => { await api.patch(`/setup/modules/${m.key}`, { hidden: !m.hidden }); await done(); }, m.hidden ? `${m.plural} is back in the menu` : `${m.plural} is hidden`)} />)}</div>}
      {add && <NewModule first={add} groups={groups} onClose={() => setAdd(null)} onDone={async (key) => { await done(); go(`/settings/modules/${key}`); }} />}
    </Page>
  );
}
function Group({ name, list, groups, onOpen, onOrder, onGroup, onHide }: { name: string; list: any[]; groups: string[]; onOpen: (k: string) => void; onOrder: (l: any[]) => void; onGroup: (k: string, g: string) => void; onHide: (m: any) => void }) {
  const s = useSort(list, onOrder);
  return <Card title={name} flush><div className="rows">{list.map((m, i) => <div key={m.key} {...s.item(i)} className={cx(s.over === i && 'dropping')} style={{ opacity: m.hidden ? .6 : 1 }}><span {...s.handle(i)}><GripVertical size={15} /></span><span className="faint"><Icon name={m.icon} /></span><button className="grow" style={{ textAlign: 'left' }} onClick={() => onOpen(m.key)}><span className="med">{m.plural}</span> {m.custom && <Tag color="blue">Yours</Tag>}{m.hidden && <Tag>Hidden</Tag>}<span className="muted small" style={{ display: 'block' }}>{plural(m.fields, 'field')} · {plural(m.records, 'record')}</span></button><Select small auto className="hide-s" aria-label={`Menu group of ${m.plural}`} value={name} onChange={(g) => onGroup(m.key, g)} options={groups} /><Button size="s" kind="ghost" aria-label={m.hidden ? `Show ${m.plural}` : `Hide ${m.plural}`} icon={m.hidden ? <EyeOff size={16} /> : <Eye size={16} />} onClick={() => onHide(m)} /></div>)}</div></Card>;
}
function NewModule({ first, groups, onClose, onDone }: { first: any; groups: string[]; onClose: () => void; onDone: (k: string) => void }) {
  const [v, setV] = useState(first), set = (x: any) => setV({ ...v, ...x }), [busy, setBusy] = useState(false), [errors, setErrors] = useState<any>({}), [own, setOwn] = useState(false);
  return <Dialog title="New module" onClose={onClose} busy={busy} onSubmit={async () => { setBusy(true); try { const r = await api.post('/setup/modules', v); toast('Module added'); onDone(r.key); } catch (e) { setErrors((e as ApiError).fields ?? {}); fail(e); setBusy(false); } }} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Add module</Button></>}><div className="col g16"><p className="muted">For anything else you keep track of: projects, properties, courses, vehicles…</p><div className="fields"><Field label="One is called" required error={errors.label}><Input autoFocus value={v.label} placeholder="Project" onChange={(label) => set({ label, ...(own ? {} : { plural: label && `${label.replace(/y$/, 'ie')}s` }) })} /></Field><Field label="Several are called" required error={errors.plural}><Input value={v.plural} placeholder="Projects" onChange={(plural) => { setOwn(true); set({ plural }); }} /></Field><Field label="Icon"><IconPicker value={v.icon} onChange={(icon) => set({ icon })} /></Field><Field label="Where in the menu"><Select value={v.group} onChange={(group) => set({ group })} options={[...new Set([...groups, 'Custom'])]} /></Field></div>
    <div className="col g8"><Check checked={v.activities} onChange={(activities) => set({ activities })}>Tasks, calls and meetings</Check><Check checked={v.emails} onChange={(emails) => set({ emails })}>An email address, and sending email</Check><Check checked={v.currency || v.lineItems} disabled={v.lineItems} onChange={(currency) => set({ currency })}>Amounts of money</Check><Check checked={v.lineItems} onChange={(lineItems) => set({ lineItems })}>A list of products with prices and a total</Check></div></div></Dialog>;
}
export const BackTo = ({ to, children }: { to: string; children: string }) => { const [, go] = useLocation(); return <button className="link row g4 small mb8" onClick={() => go(to)}><ArrowLeft size={14} />{children}</button>; };

/* ---------- options of a list ---------- */
export type Opt = PickOption & { was?: string; id: number };
let oid = 0;
export const toOpts = (l: PickOption[] | undefined): Opt[] => (l ?? []).map((o) => ({ ...o, was: o.value, id: ++oid }));
export const fromOpts = (l: Opt[]) => l.filter((o) => o.value.trim()).map(({ id: _, was, ...o }) => ({ ...o, value: o.value.trim(), ...(was ? { was } : {}) }));
/** Add, rename, colour, sort and retire the choices of a list. */
export function OptionsEditor({ value, onChange, used }: { value: Opt[]; onChange: (l: Opt[]) => void; used?: Record<string, number> }) {
  const s = useSort(value, onChange), [many, setMany] = useState<string | null>(null), set = (i: number, x: Partial<Opt>) => onChange(value.map((o, j) => (j === i ? { ...o, ...x } : o)));
  const add = () => { const id = ++oid; onChange([...value, { value: '', id }]); setTimeout(() => document.getElementById(`opt${id}`)?.focus()); };
  if (many !== null) return <div className="col g8"><Field label="One choice per line"><textarea className="area" rows={8} value={many} onChange={(e) => setMany(e.target.value)} autoFocus /></Field><div className="row"><Button size="s" kind="primary" onClick={() => { const have = new Set(value.map((o) => o.value.toLowerCase())); onChange([...value.filter((o) => o.value), ...[...new Set(many.split('\n').map((x) => x.trim().slice(0, 120)).filter(Boolean))].filter((x) => !have.has(x.toLowerCase())).map((v) => ({ value: v, id: ++oid }))]); setMany(null); }}>Add</Button><Button size="s" onClick={() => setMany(null)}>Cancel</Button></div></div>;
  return (
    <div className="col g6">
      <div className="col g4" style={{ maxHeight: 360, overflow: 'auto' }}>{value.map((o, i) => { const n = o.was ? used?.[o.was] ?? 0 : 0; return <div key={o.id} {...s.item(i)} className={cx('row g6', s.over === i && 'dropping')} style={{ padding: 1 }}><span {...s.handle(i)}><GripVertical size={14} /></span><ColorPicker value={o.color} onChange={(color) => set(i, { color })} /><div className="grow"><Input id={`opt${o.id}`} small aria-label={`Choice ${i + 1}`} value={o.value} maxLength={120} onChange={(v) => set(i, { value: v })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} style={o.inactive ? { textDecoration: 'line-through', opacity: .6 } : undefined} /></div>{n > 0 && <span className="muted small fit" title={plural(n, 'record')}>{n}</span>}{n > 0 || o.inactive ? <Button size="s" kind="ghost" aria-label={o.inactive ? `Offer ${o.value} again` : `Stop offering ${o.value}`} title={o.inactive ? 'Offer again' : 'In use: stop offering it'} icon={o.inactive ? <EyeOff size={14} /> : <Eye size={14} />} onClick={() => set(i, { inactive: !o.inactive })} /> : <Button size="s" kind="ghost" aria-label={`Remove ${o.value || 'this choice'}`} icon={<X size={14} />} onClick={() => onChange(value.filter((_, j) => j !== i))} />}</div>; })}</div>
      <div className="row"><Button size="s" kind="ghost" icon={<Plus size={14} />} onClick={add}>Add a choice</Button><Button size="s" kind="ghost" onClick={() => setMany('')}>Paste a list</Button>{value.length > 2 && <Button size="s" kind="ghost" onClick={() => onChange([...value].sort((a, b) => a.value.localeCompare(b.value, undefined, { numeric: true })))}>Sort A to Z</Button>}</div>
    </div>
  );
}

/* ---------- pipelines ---------- */
export function Pipelines() {
  const { data } = useGet<any[]>('/setup/pipelines'), [edit, setEdit] = useState<any>(null), base = data?.find((p) => p.isDefault), copy = (p: any) => ({ name: '', isDefault: false, stages: p?.stages.map(({ ...s }: any) => s) ?? [] });
  return <>
    <Things path="/setup/pipelines" title="Sales pipelines" help="Make a second pipeline when you sell in different ways, such as new business and renewals." empty="No pipelines" addLabel="New pipeline" icon={<TrendingUp size={26} />} onAdd={() => setEdit(copy(base))} onEdit={setEdit} after={() => { refresh('/records'); reboot(); }} line={(p: any) => p.stages.map((s: any) => s.name).join(' → ')} tag={(p: any) => p.isDefault && <Tag color="green">Standard</Tag>} />
    {edit && <PipelineForm first={edit} onClose={() => setEdit(null)} />}</>;
}
const FORECAST = [['pipeline', 'Pipeline'], ['best', 'Best case'], ['commit', 'Commit'], ['omitted', 'Leave out']];
type St = { id: number; name: string; probability: number; kind: string; forecast: string; color?: string; was?: string };
function PipelineForm({ first, onClose }: { first: any; onClose: () => void }) {
  const [name, setName] = useState(first.name), [std, setStd] = useState(!!first.isDefault), [stages, setStages] = useState<St[]>(() => first.stages.map((s: any) => ({ ...s, was: first.id ? s.name : undefined, id: ++oid }))), [move, setMove] = useState<Record<string, string>>({}), [ask1, setAsk1] = useState<{ stage: string; count: number } | null>(null), [busy, setBusy] = useState(false), [errors, setErrors] = useState<any>({});
  const s = useSort(stages, setStages), set = (i: number, x: Partial<St>) => setStages(stages.map((y, j) => (j === i ? { ...y, ...x } : x.kind === 'won' && y.kind === 'won' ? { ...y, kind: 'open', forecast: 'commit', probability: 90 } : y)));
  const counts = first.counts ?? {}, gone = useMemo(() => first.id ? first.stages.filter((x: any) => !stages.some((y) => y.was === x.name)).map((x: any) => x.name) : [], [stages]);
  const save = async (m = move) => {
    setBusy(true); setErrors({});
    const body = { name, isDefault: std, stages: stages.map(({ id: _, ...x }) => ({ ...x, name: x.name.trim(), probability: x.kind === 'won' ? 100 : x.kind === 'lost' ? 0 : Number(x.probability) || 0, forecast: x.kind === 'won' ? 'closed' : x.kind === 'lost' ? 'omitted' : x.forecast === 'closed' ? 'commit' : x.forecast })), ...(first.id ? { move: m } : {}) };
    try { if (first.id) await api.put(`/setup/pipelines/${first.id}`, body); else await api.post('/setup/pipelines', body); toast('Saved'); refresh('/setup/pipelines', '/records', '/reports', '/forecast'); await reboot(); onClose(); }
    catch (e) { const d = (e as ApiError).data as any; if (d?.stage) setAsk1({ stage: d.stage, count: d.count }); else { setErrors((e as ApiError).fields ?? {}); fail(e); } setBusy(false); }
  };
  return (
    <Dialog title={first.id ? first.name : 'New pipeline'} wide="l" onClose={onClose} busy={busy} onSubmit={() => save()} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Save</Button></>}>
      <div className="col g16"><div className="fields"><Field label="Name" required error={errors.name}><Input autoFocus={!first.id} value={name} onChange={setName} placeholder="New business" /></Field><Field label="Use for new deals"><Check checked={std} disabled={first.isDefault} onChange={setStd}>This is the standard pipeline</Check></Field></div>
        <div style={{ overflowX: 'auto' }}><table className="tbl tight inputs" style={{ minWidth: 640 }}><thead><tr><th style={{ width: 26 }} /><th style={{ width: 44 }} /><th>Stage</th><th style={{ width: 128 }}>Means</th><th style={{ width: 110 }}>Chance to win</th><th style={{ width: 138 }}>In the forecast</th><th style={{ width: 40 }} /></tr></thead><tbody>{stages.map((x, i) => <tr key={x.id} {...s.item(i)} className={cx(s.over === i && 'dropping')}><td><span {...s.handle(i)}><GripVertical size={14} /></span></td><td><ColorPicker value={x.color} onChange={(color) => set(i, { color })} /></td><td><Input small aria-label={`Stage ${i + 1}`} value={x.name} maxLength={80} onChange={(n) => set(i, { name: n })} />{x.was && counts[x.was] > 0 && <span className="muted small">{plural(counts[x.was], 'deal')}</span>}</td><td><Select small aria-label="Means" value={x.kind} onChange={(kind) => set(i, { kind })} options={[{ value: 'open', label: 'Still open' }, { value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }]} /></td><td>{x.kind === 'open' ? <div className="row g4"><NumberInput small aria-label="Chance to win" value={x.probability} min={0} onChange={(p) => set(i, { probability: Math.min(100, p ?? 0) })} /><span className="muted">%</span></div> : <span className="muted">{x.kind === 'won' ? '100 %' : '0 %'}</span>}</td><td>{x.kind === 'open' ? <Select small aria-label="In the forecast" value={x.forecast} onChange={(forecast) => set(i, { forecast })} options={FORECAST.map(([value, label]) => ({ value, label }))} /> : <span className="muted">{x.kind === 'won' ? 'Closed' : 'Leave out'}</span>}</td><td><Button size="s" kind="ghost" aria-label={`Remove ${x.name}`} icon={<X size={14} />} onClick={() => setStages(stages.filter((_, j) => j !== i))} /></td></tr>)}</tbody></table></div>
        <div><Button size="s" kind="ghost" icon={<Plus size={14} />} onClick={() => { const at = stages.findIndex((x) => x.kind !== 'open'), n: St = { id: ++oid, name: '', probability: 50, kind: 'open', forecast: 'pipeline', color: 'blue' }, l = [...stages]; l.splice(at < 0 ? l.length : at, 0, n); setStages(l); }}>Add a stage</Button></div>
        {gone.some((g: string) => counts[g]) && <div className="note-box info">Deals in the stages you removed need a new place. You are asked when you save.</div>}</div>
      {ask1 && <Dialog title={`${plural(ask1.count, 'deal')} in “${ask1.stage}”`} wide="s" onClose={() => setAsk1(null)} foot={<><Button onClick={() => setAsk1(null)}>Cancel</Button><Button kind="primary" disabled={!move[ask1.stage]} onClick={() => { setAsk1(null); save(); }}>Move and save</Button></>}><Field label="Move them to"><Select value={move[ask1.stage] ?? ''} onChange={(x) => setMove({ ...move, [ask1.stage]: x })} options={stages.filter((x) => x.name.trim()).map((x) => x.name.trim())} /></Field></Dialog>}
    </Dialog>
  );
}

/* ---------- shared lists and tags ---------- */
export function Lists() {
  const [view, setView] = useState<'lists' | 'tags'>('lists'), [edit, setEdit] = useState<any>(null), tabs = <div className="mb16"><Segmented label="Show" value={view} onChange={setView} options={[{ value: 'lists', label: 'Shared lists' }, { value: 'tags', label: 'Tags' }]} /></div>;
  if (view === 'tags') return <Tags head={tabs} />;
  return <>{tabs}<Things path="/setup/picklists" title="Shared lists" help="One list of choices that several fields use. Change it here and it changes everywhere." empty="No shared lists yet" icon={<ListChecks size={26} />} addLabel="New list" onAdd={() => setEdit({ name: '', options: [] })} onEdit={setEdit} after={reboot} line={(x: any) => <>{x.options.slice(0, 6).map((o: any) => o.value).join(', ')}{x.options.length > 6 && ` and ${x.options.length - 6} more`}{x.usedBy.length > 0 && ` · used by ${x.usedBy.join(', ')}`}</>} />{edit && <ListForm first={edit} onClose={() => setEdit(null)} />}</>;
}
function ListForm({ first, onClose }: { first: any; onClose: () => void }) {
  const [name, setName] = useState(first.name), [opts, setOpts] = useState(() => toOpts(first.options)), s = useSave('/setup/picklists', () => { reboot(); refresh('/records'); onClose(); });
  return <Dialog title={first.id ? first.name : 'New list'} onClose={onClose} busy={s.busy} onSubmit={() => s.save(first.id, { name, options: fromOpts(opts) })} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={s.busy}>Save</Button></>}><div className="col g16"><Field label="Name" required error={s.errors.name}><Input value={name} autoFocus={!first.id} onChange={setName} placeholder="Countries" /></Field><Field label="Choices"><OptionsEditor value={opts} onChange={setOpts} /></Field></div></Dialog>;
}
function Tags({ head }: { head: React.ReactNode }) {
  const { data, error, refetch } = useGet<any[]>('/tags'), [edit, setEdit] = useState<any>(null), done = () => { refetch(); reboot(); refresh('/records'); };
  return <>{head}<Page title="Tags" help="Add new tags on any record. Here you rename, colour and tidy them."><div className="card">{!data ? <Loading error={error} /> : !data.length ? <Empty title="No tags yet">Open a record and click “Add tag”.</Empty> : <div className="rows">{data.map((t) => <div key={t.id}><span className="grow"><Tag color={t.color}>{t.name}</Tag></span><span className="muted small">{plural(t.uses, 'record')}</span><Button size="s" kind="ghost" aria-label={`Change ${t.name}`} icon={<Pencil size={15} />} onClick={() => setEdit(t)} /><Button size="s" kind="ghost" aria-label={`Delete ${t.name}`} icon={<Trash2 size={15} />} onClick={async () => { if (await ask({ title: `Delete the tag “${t.name}”?`, body: t.uses ? `It is removed from ${plural(t.uses, 'record')}.` : undefined, yes: 'Delete', danger: true })) attempt(async () => { await api.del(`/tags/${t.id}`); done(); }, 'Deleted'); }} /></div>)}</div>}</div></Page>
    {edit && <Dialog title="Change tag" wide="s" onClose={() => setEdit(null)} foot={<><Button onClick={() => setEdit(null)}>Cancel</Button><Act kind="primary" run={async () => { await api.patch(`/tags/${edit.id}`, { name: edit.name, color: edit.color }); setEdit(null); done(); }}>Save</Act></>}><div className="row"><ColorPicker value={edit.color} onChange={(color) => setEdit({ ...edit, color })} /><Input aria-label="Name" value={edit.name} maxLength={40} onChange={(name) => setEdit({ ...edit, name })} /></div></Dialog>}</>;
}

/* ---------- web tabs ---------- */
export function Tabs() {
  const [edit, setEdit] = useState<any>(null);
  return <>
    <Things path="/setup/web-tabs" title="Web tabs" help="Show another web page inside the CRM, such as your shop, a wiki or a shared document." empty="No web tabs yet" icon={<Globe size={26} />} addLabel="New web tab" onAdd={() => setEdit({ name: '', url: 'https://', icon: 'globe' })} onEdit={setEdit} after={reboot} line={(x: any) => x.url} />
    {edit && <TabForm first={edit} onClose={() => setEdit(null)} />}</>;
}
function TabForm({ first, onClose }: { first: any; onClose: () => void }) {
  const [v, setV] = useState(first), set = (x: any) => setV({ ...v, ...x }), s = useSave('/setup/web-tabs', () => { reboot(); onClose(); });
  return <Dialog title={first.id ? first.name : 'New web tab'} wide="s" onClose={onClose} busy={s.busy} onSubmit={() => s.save(first.id, { name: v.name, url: v.url, icon: v.icon })} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={s.busy}>Save</Button></>}><div className="col g16"><Field label="Name" required error={s.errors.name}><div className="row"><IconPicker value={v.icon} onChange={(icon) => set({ icon })} /><Input aria-label="Name" autoFocus value={v.name} onChange={(name) => set({ name })} /></div></Field><Field label="Web address" required error={s.errors.url} hint="Some sites do not allow being shown inside another page. They open in a new window instead."><Input value={v.url} onChange={(url) => set({ url })} /></Field></div></Dialog>;
}

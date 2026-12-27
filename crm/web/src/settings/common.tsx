import { MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api.ts';
import { reboot, refresh, useApp, useGet, type App } from '../lib/app.tsx';
import type { FieldDef } from '../../../shared/types.ts';
import { ApiError } from '../lib/api.ts';
import { ask, attempt, Button, cx, Empty, fail, Loading, Menu, Picker, Switch, toast, useTitle, type Choice, type MenuItem } from '../ui/kit.tsx';

/** Title, explanation and main button of one settings page. */
export function Page({ title, help, children, action, back }: { title: string; help?: ReactNode; children: ReactNode; action?: ReactNode; back?: ReactNode }) {
  useTitle(title);
  return <div>{back}<div className="page-head"><div className="grow"><h1>{title}</h1>{help && <div className="sub">{help}</div>}</div>{action}</div>{children}</div>;
}
/** Load a settings record, change it locally, save it when asked. */
export function useDraft<T extends object>(path: string, o: { save?: string; after?: () => void; body?: (v: T) => any } = {}) {
  const { data, error } = useGet<T>(path, { stale: 0 }), [v, setV] = useState<T | null>(null), [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  useEffect(() => { if (data && !v) setV(data); }, [data]);
  const dirty = !!v && JSON.stringify(v) !== JSON.stringify(data);
  const save = async (x: T = v!) => { setBusy(true); setErrors({}); try { await api.put(o.save ?? path, o.body ? o.body(x) : x); refresh(path); await reboot(); toast('Saved'); o.after?.(); } catch (e) { setErrors((e as ApiError).fields ?? {}); fail(e); } finally { setBusy(false); } };
  return { v, error, errors, busy, dirty, save, setV, set: (x: Partial<T>) => setV((q) => ({ ...q!, ...x })), reset: () => setV(data ?? null) };
}
export const SaveBar = ({ d }: { d: { dirty: boolean; busy: boolean; save: () => any; reset: () => void } }) => d.dirty ? <div className="row end" style={{ position: 'sticky', bottom: 0, padding: '12px 0', background: 'var(--bg)', zIndex: 4 }}><span className="grow muted small">You have changes that are not saved.</span><Button onClick={d.reset}>Undo changes</Button><Button kind="primary" busy={d.busy} onClick={() => d.save()}>Save</Button></div> : null;

/** A list of things you can add, switch on, change and delete. */
export function Things<T extends { id: number; name: string }>({ path, title, help, empty, icon, addLabel, onAdd, onEdit, line, tag, more, deleteBody, patchActive, after, list, group }: { path: string; title: string; help?: ReactNode; empty: string; icon?: ReactNode; addLabel: string; onAdd: () => void; onEdit: (x: T) => void; line: (x: T) => ReactNode; tag?: (x: T) => ReactNode; more?: (x: T) => (MenuItem | false)[]; deleteBody?: (x: T) => ReactNode; patchActive?: (x: T, on: boolean) => Promise<any>; after?: () => void; list?: (d: any) => T[]; group?: (x: T) => string }) {
  const { data, error, refetch } = useGet<any>(path), rows: T[] | undefined = data && (list ? list(data) : data), done = () => { refetch(); after?.(); };
  let last = '';
  return (
    <Page title={title} help={help} action={<Button kind="primary" icon={<Plus size={16} />} onClick={onAdd}>{addLabel}</Button>}>
      <div className="card">{!rows ? <Loading error={error} /> : !rows.length ? <Empty icon={icon} title={empty} action={<Button kind="primary" onClick={onAdd}>{addLabel}</Button>} /> : <div className="rows">{rows.map((x: any) => { const g = group?.(x) ?? '', head = g !== last; last = g; return [head && <div key={`g${g}`} style={{ background: 'var(--surface-2)', padding: '6px 16px' }} className="small med muted">{g}</div>, <div key={x.id} style={{ opacity: x.active === false ? .62 : 1 }}>
        {x.active !== undefined && <Switch label={`${x.name} on`} checked={x.active} onChange={(on) => attempt(async () => { if (patchActive) await patchActive(x, on); else { const { id, ...b } = x; await api.put(`${path}/${id}`, { ...b, active: on }); } done(); })} />}
        <button className="grow" style={{ textAlign: 'left', minWidth: 0 }} onClick={() => onEdit(x)}><span className="med">{x.name}</span> {tag?.(x)}<span className="muted small" style={{ display: 'block' }}>{line(x)}</span></button>
        <Menu label="Actions" button={(p) => <Button size="s" kind="ghost" aria-label={`Actions for ${x.name}`} icon={<MoreHorizontal size={16} />} {...p} />} items={[{ label: 'Change', icon: <Pencil size={15} />, onClick: () => onEdit(x) }, ...(more?.(x) ?? []), { sep: true }, { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: async () => { if (await ask({ title: `Delete “${x.name}”?`, body: deleteBody?.(x), yes: 'Delete', danger: true })) attempt(async () => { await api.del(`${path}/${x.id}`); done(); }, 'Deleted'); } }]} /></div>]; })}</div>}</div>
    </Page>
  );
}
/** Create or change through the usual address; shows field errors where they belong. */
export function useSave(path: string, done: () => void) {
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({});
  return { busy, errors, save: async (id: number | undefined, body: any) => { setBusy(true); setErrors({}); try { const r = id ? await api.put(`${path}/${id}`, body) : await api.post(path, body); refresh(path); toast('Saved'); done(); return r; } catch (e) { setErrors((e as ApiError).fields ?? {}); fail(e); } finally { setBusy(false); } } };
}
export const moduleChoices = (app: App, pick: (m: App['modules'][number]) => boolean = () => true) => app.modules.filter(pick).map((m) => ({ value: m.key, label: m.plural }));
export const fieldOptions = (app: App, module: string, pick: (f: FieldDef) => boolean = () => true): Choice[] => (app.mod(module)?.fields ?? []).filter(pick).map((f) => ({ value: f.key, label: f.label }));
export const editable = (f: FieldDef) => !f.readonly && !['formula', 'rollup', 'autonumber'].includes(f.type);
export function FieldsPicker({ module, value, onChange, pick, placeholder = 'Choose fields' }: { module: string; value: string[]; onChange: (v: string[]) => void; pick?: (f: FieldDef) => boolean; placeholder?: string }) {
  const app = useApp();
  return <Picker many value={value} onChange={onChange} placeholder={placeholder} options={fieldOptions(app, module, pick)} />;
}
export interface Who { type: 'user' | 'role' | 'role_below' | 'group' | 'everyone' | 'owner' | 'manager'; id?: number }
/** People, roles and groups in one picker. */
export function WhoPicker({ value, onChange, extra = [], placeholder = 'Choose people, roles or groups' }: { value: Who[]; onChange: (v: Who[]) => void; extra?: Choice[]; placeholder?: string }) {
  const { data } = useGet<any>('/people-options', { stale: 60000 }), key = (w: Who) => (w.id ? `${w.type}:${w.id}` : w.type);
  return <Picker many placeholder={placeholder} value={value.map(key)} onChange={(l: string[]) => onChange(l.map((k) => { const [type, id] = k.split(':'); return { type, ...(id ? { id: Number(id) } : {}) } as Who; }))} options={[...extra, ...(data?.users ?? []).map((u: any) => ({ value: `user:${u.id}`, label: u.name, person: true, group: 'People' })), ...(data?.groups ?? []).map((g: any) => ({ value: `group:${g.id}`, label: g.name, group: 'Groups' })), ...(data?.roles ?? []).map((r: any) => ({ value: `role:${r.id}`, label: r.name, group: 'Roles' })), ...(data?.roles ?? []).map((r: any) => ({ value: `role_below:${r.id}`, label: `${r.name} and everyone below`, group: 'Roles and their teams' }))]} />;
}
export function useWhoNames() {
  const app = useApp(), { data } = useGet<any>('/people-options', { stale: 60000 });
  return (l: Who[] | undefined) => (l ?? []).map((w) => (w.type === 'everyone' ? 'everyone' : w.type === 'owner' ? 'the owner' : w.type === 'manager' ? 'the owner’s manager' : w.type === 'user' ? app.person(w.id) : w.type === 'group' ? data?.groups.find((g: any) => g.id === w.id)?.name ?? 'a group' : (data?.roles.find((r: any) => r.id === w.id)?.name ?? 'a role') + (w.type === 'role_below' ? ' and below' : ''))).join(', ');
}
/** 'owner', 'manager', 'user:3', 'role:2' … as used by automatic actions. */
export function TokenPicker({ value, onChange, extra = [], many = true, emails }: { value: string[]; onChange: (v: string[]) => void; extra?: Choice[]; many?: boolean; emails?: boolean }) {
  const { data } = useGet<any>('/people-options', { stale: 60000 });
  const options: Choice[] = [...extra, { value: 'owner', label: 'The owner', group: 'By role in the record' }, { value: 'manager', label: 'The owner’s manager', group: 'By role in the record' }, { value: 'creator', label: 'Whoever created it', group: 'By role in the record' }, ...(data?.users ?? []).map((u: any) => ({ value: `user:${u.id}`, label: u.name, person: true, group: 'People' })), ...(many ? [...(data?.groups ?? []).map((g: any) => ({ value: `group:${g.id}`, label: g.name, group: 'Groups' })), ...(data?.roles ?? []).map((r: any) => ({ value: `role:${r.id}`, label: r.name, group: 'Roles' }))] : [])];
  return <Picker many={many} value={many ? value : value[0] ?? null} onChange={(v) => onChange(many ? v : [v])} options={options} placeholder="Choose who" onCreate={emails ? (q) => { if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q)) onChange([...value, q]); else toast('Enter a complete email address', { bad: true }); } : undefined} createLabel={emails ? (q) => `Use ${q}` : undefined} />;
}
export const dots = ['gray', 'red', 'orange', 'amber', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'];
export const COLORS: Record<string, string> = { gray: 'Grey', red: 'Red', orange: 'Orange', amber: 'Amber', yellow: 'Yellow', green: 'Green', teal: 'Teal', blue: 'Blue', purple: 'Purple', pink: 'Pink' };
export function ColorPicker({ value, onChange }: { value?: string; onChange: (c: string) => void }) {
  return <Menu align="start" label="Colour" button={(p) => <button {...p} type="button" aria-label={`Colour: ${COLORS[value || 'gray'] ?? value}`} className={`fake-input c-${value || 'gray'}`} style={{ width: 34, height: 30, padding: 0, display: 'grid', placeItems: 'center' }}><span className="dot" style={{ width: 12, height: 12 }} /></button>} items={dots.map((c) => ({ label: COLORS[c], on: (value || 'gray') === c, icon: <span className={`dot c-${c}`} />, onClick: () => onChange(c) }))} />;
}
export const Row = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('row g8', className)}>{children}</div>;
/** Label and value, one under the other. */
export const Facts = ({ rows }: { rows: [ReactNode, ReactNode][] }) => <dl>{rows.map(([k, v], i) => <div key={i} className="kv"><dt>{k}</dt><dd style={{ padding: '6px 0', overflowWrap: 'anywhere' }}>{v}</dd></div>)}</dl>;

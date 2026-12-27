import { Plus, Trash2, UploadCloud, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type { FieldDef } from '../../../shared/types.ts';
import { api, qs, upload } from '../lib/api.ts';
import { openForm, useApp, type App } from '../lib/app.tsx';
import { Icon } from '../ui/icons.tsx';
import { Aside, Button, DateInput, fail, Input, Picker, Select, size, Switch, TextArea, useFieldProps, type Choice } from '../ui/kit.tsx';
import { toLocal } from './values.tsx';

export const findRecords = (module: string, forField?: string, active?: boolean) => async (q: string): Promise<Choice[]> => (await api.get<any[]>(`/lookup/${module}` + qs({ q, for: forField, active: active ? 1 : '' }))).map((r) => ({ value: r.id, label: r.name, sub: [r.info, r.email].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ') || undefined }));
/** Pick a record, or create one without leaving the form. */
export function RecordPicker({ module, value, name, onChange, forField, prefill, placeholder, small, disabled, active, autoOpen, onDone, clearable = true }: { module: string; value: any; name?: string; onChange: (id: number | null, name?: string) => void; forField?: string; prefill?: Record<string, any>; placeholder?: string; small?: boolean; disabled?: boolean; active?: boolean; autoOpen?: boolean; onDone?: () => void; clearable?: boolean }) {
  const app = useApp(), m = app.mod(module);
  if (!m) return <Input value={name ?? ''} disabled />;
  return <Picker value={value} labels={value && name ? { [String(value)]: name } : undefined} load={findRecords(module, forField, active)} clearable={clearable} small={small} disabled={disabled} autoOpen={autoOpen} onDone={onDone} placeholder={placeholder ?? `Choose a ${m.label.toLowerCase()}`} onChange={(v, c) => onChange(v, c?.label)}
    onCreate={m.perms?.create ? (q) => openForm({ module, values: { ...(m.features.person ? { first_name: q.split(' ').slice(0, -1).join(' '), last_name: q.split(' ').at(-1) } : { name: q }), ...prefill }, stay: true, onSaved: (id, r) => onChange(id, r?.name ?? q) }) : undefined} createLabel={(q) => `New ${m.label.toLowerCase()} “${q}”`} />;
}
/** Any record this task, call or meeting is about. */
export function RelatedPicker({ value, onChange, disabled }: { value: { module: string; id: number; name?: string } | null; onChange: (v: any) => void; disabled?: boolean }) {
  const app = useApp(), [module, setModule] = useState(value?.module ?? 'deals');
  const mods = app.modules.filter((m) => m.features.activities || m.custom);
  const m = value?.module ?? (mods.some((x) => x.key === module) ? module : mods[0]?.key);
  return <div className="row g6"><div style={{ width: 118, flex: 'none' }}><Aside><Select aria-label="Kind of record" value={m} disabled={disabled} onChange={(k) => { setModule(k); onChange(null); }} options={mods.map((x) => ({ value: x.key, label: x.label }))} /></Aside></div><div className="grow">{m && <RecordPicker key={m} module={m} value={value?.id} name={value?.name} disabled={disabled} onChange={(id, name) => onChange(id ? { module: m, id, name } : null)} />}</div></div>;
}
export const peopleChoices = (app: App, me = false): Choice[] => [...(me ? [{ value: 'me', label: 'Me (whoever is looking)' }] : []), ...app.people.map((u) => ({ value: u.id, label: u.id === app.user.id ? `${u.name} (you)` : u.name, person: true }))];
export function PersonPicker({ value, onChange, clearable, disabled, small, placeholder = 'Choose a person', autoOpen, onDone, label }: { label?: string; value: any; onChange: (v: any) => void; clearable?: boolean; disabled?: boolean; small?: boolean; placeholder?: string; autoOpen?: boolean; onDone?: () => void }) {
  const app = useApp();
  return <Picker label={label} value={value} options={peopleChoices(app)} labels={value ? { [value]: app.person(value) } : undefined} onChange={onChange} clearable={clearable} disabled={disabled} small={small} placeholder={placeholder} autoOpen={autoOpen} onDone={onDone} />;
}
export const optionsOf = (app: App, f: FieldDef, values: Record<string, any>): Choice[] => {
  if (f.module === 'deals' && f.key === 'stage') { const p = app.pipelines.find((x) => x.name === values.pipeline) ?? app.pipelines.find((x) => x.isDefault) ?? app.pipelines[0]; return (p?.stages ?? []).map((s) => ({ value: s.name, label: s.name, color: s.color })); }
  if (f.module === 'deals' && f.key === 'pipeline') return app.pipelines.map((p) => ({ value: p.name, label: p.name }));
  let list = (f.options.options ?? []).filter((o) => !o.inactive || o.value === values[f.key]);
  if (f.options.dependsOn && f.options.dependency) { const allow = f.options.dependency[values[f.options.dependsOn] ?? '']; if (allow) list = list.filter((o) => allow.includes(o.value)); }
  return list.map((o) => ({ value: o.value, label: o.value, color: o.color }));
};
/** The right control for each kind of field. */
export function FieldInput({ f, values, onChange, refs, autoFocus, disabled, quick, onDone }: { f: FieldDef; values: Record<string, any>; onChange: (v: any, name?: string) => void; refs?: Record<string, string>; autoFocus?: boolean; disabled?: boolean; quick?: boolean; onDone?: () => void }) {
  const app = useApp(), v = values[f.key], o = f.options, common = { disabled, autoFocus };
  switch (f.type) {
    case 'textarea': return <TextArea value={v} onChange={onChange} {...common} rows={3} maxLength={o.maxLength ?? 50000} />;
    case 'number': case 'decimal': case 'currency': case 'percent': return <NumberInput f={f} value={v} onChange={onChange} {...common} symbol={f.type === 'percent' ? '%' : f.type === 'currency' ? values.currency ?? app.org.currency : undefined} />;
    case 'date': return <DateInput value={v} onChange={(x) => onChange(x || null)} {...common} />;
    case 'datetime': return <DateInput time value={toLocal(v, app.fmt.opts.tz)} onChange={(x) => onChange(x || null)} step={300} {...common} />;
    case 'boolean': return <div style={{ height: 34, display: 'flex', alignItems: 'center' }}><Switch label={f.label} checked={!!v} disabled={disabled} onChange={onChange} /></div>;
    case 'picklist': return <Picker value={v} options={optionsOf(app, f, values)} onChange={(x) => onChange(x)} clearable={!f.required && !(f.module === 'deals' && f.key === 'pipeline')} disabled={disabled} autoOpen={quick} onDone={onDone} placeholder={o.dependsOn && !values[o.dependsOn] ? `Choose ${app.field(f.module, o.dependsOn)?.label.toLowerCase() ?? 'the other list'} first` : 'Choose…'} />;
    case 'multipicklist': return <Picker many value={v ?? []} options={optionsOf(app, f, values)} onChange={(x) => onChange(x)} disabled={disabled} autoOpen={quick} onDone={onDone} />;
    case 'lookup': return <RecordPicker module={o.module!} forField={`${f.module}.${f.key}`} value={v} name={refs?.[f.key]} disabled={disabled} autoOpen={quick} onDone={onDone} prefill={o.module === 'contacts' && values.account_id && f.key !== 'account_id' ? { account_id: values.account_id, _refs: { account_id: refs?.account_id } } : undefined} onChange={(id, name) => onChange(id, name)} />;
    case 'user': return <PersonPicker value={v} onChange={onChange} clearable={f.key !== 'owner_id'} disabled={disabled} autoOpen={quick} onDone={onDone} />;
    case 'related': return <RelatedPicker value={values.related ?? null} onChange={onChange} disabled={disabled} />;
    case 'subform': return <Subform f={f} rows={v ?? []} onChange={onChange} disabled={disabled} />;
    case 'file': return <FileInput files={v ?? []} onChange={onChange} disabled={disabled} />;
    default: return <Input value={v} onChange={(x) => onChange(x)} {...common} type={f.type === 'email' ? 'email' : f.type === 'url' ? 'url' : f.type === 'phone' ? 'tel' : 'text'} maxLength={o.maxLength ?? 500} autoComplete="off" />;
  }
}
/** Accepts 1,234.50 as well as 1234.5; shows the plain number while editing. */
export function NumberInput({ value, onChange, f, symbol, ...p }: { value: any; onChange: (v: number | null) => void; f?: FieldDef; symbol?: string; disabled?: boolean; autoFocus?: boolean; min?: number; placeholder?: string; 'aria-label'?: string; className?: string; small?: boolean }) {
  const { fmt } = useApp(), [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === null || value === undefined || value === '' ? '' : fmt.num(value, 6));
  const read = (s: string): number | null | undefined => { let t = s.replace(/[\s'’\u00a0]/g, ''); if (!t) return null; const c = t.lastIndexOf(','), d = t.lastIndexOf('.'); const comma = fmt.num(1.5).includes(','); if (c > -1 && d > -1) t = c > d ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, ''); else if (c > -1) t = comma || !/^-?\d{1,3}(,\d{2,3})+$/.test(t) ? t.replace(',', '.') : t.replace(/,/g, ''); else if (d > -1 && comma && /^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ''); const n = Number(t); return Number.isFinite(n) ? n : undefined; };
  void f;
  return <Input {...p} inputMode="decimal" value={shown} suffix={symbol} style={symbol ? { paddingRight: 18 + symbol.length * 9 } : undefined} onFocus={() => setDraft(value === null || value === undefined ? '' : String(value))} onChange={(s) => { setDraft(s); const n = read(s); if (n !== undefined) onChange(n); }} onBlur={() => { if (draft !== null && read(draft) === undefined) onChange(null); setDraft(null); }} />;
}
export function FileInput({ files, onChange, disabled, many = true }: { files: { id: number; name: string; size: number }[]; onChange: (f: any[]) => void; disabled?: boolean; many?: boolean }) {
  const r = useRef<HTMLInputElement>(null), [p, setP] = useState<number | null>(null), props = useFieldProps();
  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    let all = many ? files : [];
    try { for (const x of [...list]) { setP(0); const f = await upload('/files', x, {}, setP); all = [...all, f]; } onChange(all); } catch (e) { fail(e); }
    setP(null); if (r.current) r.current.value = '';
  };
  return <div className="col g6" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!disabled) add(e.dataTransfer.files); }}>{files.map((x) => <div key={x.id} className="row note-box" style={{ padding: '5px 10px' }}><span className="clip grow">{x.name}</span><span className="faint small">{size(x.size)}</span>{!disabled && <button type="button" aria-label={`Remove ${x.name}`} onClick={() => onChange(files.filter((y) => y.id !== x.id))}><X size={14} /></button>}</div>)}{!disabled && <div><input {...props} ref={r} type="file" multiple={many} className="sr" onChange={(e) => add(e.target.files)} /><Button size="s" icon={<UploadCloud size={14} />} busy={p !== null} onClick={() => r.current?.click()}>{p !== null ? `Uploading ${Math.round(p * 100)}%` : files.length && !many ? 'Replace' : 'Add file'}</Button></div>}</div>;
}
function Subform({ f, rows, onChange, disabled }: { f: FieldDef; rows: any[]; onChange: (r: any[]) => void; disabled?: boolean }) {
  const cols = f.options.columns ?? [], set = (i: number, k: string, v: any) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return <div className="col"><div className="tbl-wrap">{rows.length > 0 && <table className="tbl tight"><thead><tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}<th /></tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.key} style={{ padding: 4, minWidth: 110 }}>{c.type === 'picklist' ? <Select small aria-label={c.label} value={r[c.key]} empty="" options={c.options ?? []} onChange={(v) => set(i, c.key, v)} disabled={disabled} /> : c.type === 'boolean' ? <Switch label={c.label} checked={!!r[c.key]} onChange={(v) => set(i, c.key, v)} disabled={disabled} /> : c.type === 'number' || c.type === 'currency' ? <NumberInput small aria-label={c.label} value={r[c.key]} onChange={(v) => set(i, c.key, v)} disabled={disabled} /> : <Input small aria-label={c.label} type={c.type === 'date' ? 'date' : 'text'} value={r[c.key]} onChange={(v) => set(i, c.key, v)} disabled={disabled} />}</td>)}<td className="acts">{!disabled && <Button size="s" kind="ghost" aria-label="Remove row" icon={<Trash2 size={14} />} onClick={() => onChange(rows.filter((_, j) => j !== i))} />}</td></tr>)}</tbody></table>}</div>{!disabled && <div><Button size="s" icon={<Plus size={14} />} onClick={() => onChange([...rows, {}])}>Add row</Button></div>}</div>;
}
/** Tags with autocomplete; new ones can be typed. */
export function TagPicker({ value, onChange, placeholder = 'Add tags', autoOpen, onDone }: { value: string[]; onChange: (t: string[]) => void; placeholder?: string; autoOpen?: boolean; onDone?: () => void }) {
  const app = useApp();
  return <Picker many value={value} options={app.tags.map((t) => ({ value: t.name, label: t.name, color: t.color }))} onChange={onChange} placeholder={placeholder} autoOpen={autoOpen} onDone={onDone} onCreate={(q) => !value.some((v) => v.toLowerCase() === q.toLowerCase()) && onChange([...value, q.slice(0, 60)])} createLabel={(q) => `New tag “${q}”`} />;
}
export const ModuleIcon = ({ module, size: s = 16 }: { module: string; size?: number }) => { const app = useApp(); return <Icon name={app.mod(module)?.icon ?? 'box'} size={s} />; };

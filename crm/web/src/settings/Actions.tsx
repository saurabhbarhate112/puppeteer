import { ArrowRightLeft, Bell, CalendarPlus, CheckSquare, FilePlus2, GripVertical, ListPlus, Mail, MessageCircle, MessagesSquare, NotebookPen, PencilLine, PhoneCall, Plus, Tags, UserRoundPlus, Webhook, X, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { Action, FieldDef } from '../../../shared/types.ts';
import { useApp, useGet, type App } from '../lib/app.tsx';
import { FieldInput, TagPicker } from '../records/FieldInput.tsx';
import { mergeItems } from '../records/merge.ts';
import { Editor } from '../ui/Editor.tsx';
import { Button, Check, cx, Field, Input, Menu, Segmented, Select, TextArea, useSort } from '../ui/kit.tsx';
import { editable, fieldOptions, TokenPicker } from './common.tsx';

const CRM = 'In the CRM', TELL = 'Tell someone', ELSE = 'More';
export const ACTIONS: { type: Action['type']; label: string; group: string; icon: LucideIcon; make: (m: string) => any; can?: (app: App, m: string) => boolean; plain?: boolean }[] = [
  { type: 'update_field', label: 'Change a field', group: CRM, icon: PencilLine, make: () => ({ field: '', value: null }), plain: true },
  { type: 'create_task', label: 'Add a task', group: CRM, icon: CheckSquare, make: () => ({ subject: '', dueInDays: 1, assignTo: 'owner' }), plain: true }, { type: 'create_call', label: 'Plan a call', group: CRM, icon: PhoneCall, make: () => ({ subject: '', inDays: 1, time: '10:00' }), plain: true }, { type: 'create_meeting', label: 'Plan a meeting', group: CRM, icon: CalendarPlus, make: () => ({ subject: '', inDays: 1, time: '10:00', durationMin: 30 }), plain: true },
  { type: 'assign', label: 'Change the owner', group: CRM, icon: UserRoundPlus, make: () => ({ to: '' }) }, { type: 'add_tags', label: 'Add tags', group: CRM, icon: Tags, make: () => ({ tags: [] }), plain: true }, { type: 'remove_tags', label: 'Remove tags', group: CRM, icon: Tags, make: () => ({ tags: [] }), plain: true }, { type: 'add_note', label: 'Write a note', group: CRM, icon: NotebookPen, make: () => ({ body: '' }), plain: true },
  { type: 'send_email', label: 'Send an email', group: TELL, icon: Mail, make: () => ({ to: ['record'] }), plain: true }, { type: 'notify', label: 'Notify colleagues', group: TELL, icon: Bell, make: () => ({ to: ['owner'], message: '' }) }, { type: 'send_sms', label: 'Send a text message', group: TELL, icon: MessageCircle, make: () => ({ body: '', channel: 'sms' }) }, { type: 'post_chat', label: 'Post in team chat', group: TELL, icon: MessagesSquare, make: () => ({ message: '' }) },
  { type: 'create_record', label: 'Add another record', group: ELSE, icon: FilePlus2, make: () => ({ module: '', values: {} }) }, { type: 'convert_lead', label: 'Convert the lead', group: ELSE, icon: ArrowRightLeft, make: () => ({ createDeal: true }), can: (_a, m) => m === 'leads' }, { type: 'start_cadence', label: 'Start a follow-up sequence', group: ELSE, icon: ListPlus, make: () => ({ cadenceId: 0 }) }, { type: 'webhook', label: 'Call another program (webhook)', group: ELSE, icon: Webhook, make: () => ({ url: 'https://', method: 'POST' }) },
];
const kind = (t: string) => ACTIONS.find((a) => a.type === t);
export const strip = (l: any[] | undefined): Action[] => (l ?? []).map(({ _id, _h, _n, ...a }) => a);
let n = 0;
export const withIds = (l: any[] | undefined): any[] => (l ?? []).map((a) => ({ ...a, _id: a._id ?? ++n }));

/** A list of steps, done one after the other. */
export function ActionList({ module, value, onChange, plain, empty = 'Nothing yet' }: { module: string; value: any[]; onChange: (l: any[]) => void; plain?: boolean; empty?: string }) {
  const app = useApp(), s = useSort(value, onChange), list = ACTIONS.filter((a) => (!plain || a.plain) && (!a.can || a.can(app, module)));
  return (
    <div className="col g8">
      {!value.length && <p className="faint small">{empty}</p>}
      {value.map((a, i) => { const K = kind(a.type); return <div key={a._id ?? i} {...s.item(i)} className={cx('note-box', s.over === i && 'dropping')} style={{ padding: '8px 10px 12px' }}><div className="row g6 mb8"><span {...s.handle(i)}><GripVertical size={14} /></span>{K && <K.icon size={15} className="faint" />}<span className="med grow">{K?.label ?? a.type}</span><Button size="s" kind="ghost" aria-label={`Remove step: ${K?.label}`} icon={<X size={14} />} onClick={() => onChange(value.filter((_, j) => j !== i))} /></div><ActionForm module={module} a={a} set={(x) => onChange(value.map((y, j) => (j === i ? { ...y, ...x } : y)))} /></div>; })}
      <div><Menu align="start" button={(p) => <Button size="s" icon={<Plus size={14} />} {...p}>Add a step</Button>} items={[...new Set(list.map((a) => a.group))].flatMap((g) => [{ head: g }, ...list.filter((a) => a.group === g).map((a) => ({ label: a.label, icon: <a.icon size={15} />, onClick: () => onChange([...value, { type: a.type, ...a.make(module), _id: ++n }]) }))])} /></div>
    </div>
  );
}
function ActionForm({ module, a, set }: { module: string; a: any; set: (x: any) => void }) {
  const app = useApp();
  switch (a.type as Action['type']) {
    case 'update_field': { const f = app.field(module, a.field); return <div className="fields"><Field label="Field"><Select small value={a.field} onChange={(field) => set({ field, value: null, _n: undefined })} options={fieldOptions(app, module, (x) => editable(x) && !['subform', 'file', 'related'].includes(x.type)) as any} /></Field>{f && <Field label="Becomes"><ValueInput f={f} source={module} value={a.value} onChange={(value) => set({ value })} /></Field>}</div>; }
    case 'create_task': return <div className="col g12"><MergeInput label="Subject" module={module} value={a.subject} onChange={(subject) => set({ subject })} /><div className="fields three"><Field label="Due in"><Days value={a.dueInDays} onChange={(dueInDays) => set({ dueInDays })} /></Field><Field label="Priority"><Select small value={a.priority ?? ''} empty="Normal" onChange={(priority) => set({ priority: priority || undefined })} options={(app.field('tasks', 'priority')?.options.options ?? []).map((o) => o.value).filter((x) => x !== 'Normal')} /></Field><Field label="For"><TokenPicker many={false} value={a.assignTo ? [a.assignTo] : []} onChange={([assignTo]) => set({ assignTo })} /></Field></div></div>;
    case 'create_call': case 'create_meeting': return <div className="col g12"><MergeInput label="Subject" module={module} value={a.subject} onChange={(subject) => set({ subject })} /><div className="fields three"><Field label="In"><Days value={a.inDays} onChange={(inDays) => set({ inDays })} /></Field><Field label="At"><Input small type="time" value={a.time} onChange={(time) => set({ time })} /></Field>{a.type === 'create_meeting' && <Field label="Takes"><Select small value={a.durationMin} onChange={(x) => set({ durationMin: Number(x) })} options={[15, 30, 45, 60, 90, 120].map((x) => ({ value: String(x), label: `${x} minutes` }))} /></Field>}</div></div>;
    case 'assign': return <Assign a={a} module={module} set={set} />;
    case 'add_tags': case 'remove_tags': return <TagPicker value={a.tags} onChange={(tags: string[]) => set({ tags })} />;
    case 'add_note': return <MergeInput area label="Note" module={module} value={a.body} onChange={(body) => set({ body })} />;
    case 'notify': return <div className="col g12"><Field label="Who"><TokenPicker value={a.to} onChange={(to) => set({ to })} /></Field><MergeInput label="Message" module={module} value={a.message} onChange={(message) => set({ message })} /></div>;
    case 'post_chat': return <div className="col g8"><MergeInput area label="Message" module={module} value={a.message} onChange={(message) => set({ message })} />{!app.can.chat && <NotReady what="Team chat" />}</div>;
    case 'send_sms': return <div className="col g8"><Segmented label="Channel" value={a.channel ?? 'sms'} onChange={(channel: string) => set({ channel })} options={[{ value: 'sms', label: 'Text message' }, { value: 'whatsapp', label: 'WhatsApp' }]} /><MergeInput area label="Message" module={module} value={a.body} onChange={(body) => set({ body })} />{!app.can.sms && <NotReady what="Text messages" />}</div>;
    case 'send_email': return <EmailAction a={a} module={module} set={set} />;
    case 'create_record': return <NewRecord a={a} module={module} set={set} />;
    case 'convert_lead': return <Check checked={!!a.createDeal} onChange={(createDeal) => set({ createDeal })}>Also make a deal</Check>;
    case 'start_cadence': return <Cadence a={a} module={module} set={set} />;
    case 'webhook': return <Hook a={a} module={module} set={set} />;
    default: return null;
  }
}
const NotReady = ({ what }: { what: string }) => <p className="small" style={{ color: 'var(--warn-text, var(--ink-2))' }}>{what} is not connected yet. Do that under Settings, Connections.</p>;
export const Days = ({ value, onChange }: { value: any; onChange: (n: number) => void }) => <div className="row g6"><Input small type="number" min={0} max={365} aria-label="Days" value={value ?? 0} onChange={(x) => onChange(Math.max(0, Math.round(Number(x) || 0)))} style={{ width: 74 }} /><span className="muted small">{value === 1 ? 'day' : 'days'}</span></div>;
/** Text with “insert a field”. */
export function MergeInput({ label, module, value, onChange, area }: { label: string; module: string; value: string; onChange: (v: string) => void; area?: boolean }) {
  const app = useApp(), items = mergeItems(app, module).map((m) => (m.hint ? { ...m, onClick: () => onChange(`${value ?? ''}${value && !/\s$/.test(value) ? ' ' : ''}${m.hint}`) } : m));
  return <Field label={label}><div className="row top g6"><div className="grow">{area ? <TextArea rows={3} aria-label={label} value={value} onChange={onChange} /> : <Input small aria-label={label} value={value} onChange={onChange} />}</div><Menu button={(p) => <Button size="s" kind="ghost" aria-label="Insert a field" title="Insert a field" icon={<ListPlus size={15} />} {...p} />} items={items} /></div></Field>;
}
/** A fixed value, a date counted from now, or a copy of another field. */
function ValueInput({ f, source, value, onChange }: { f: FieldDef; source: string; value: any; onChange: (v: any) => void }) {
  const app = useApp(), date = f.type === 'date' || f.type === 'datetime', copy = typeof value === 'string' && /^\{\{\s*[a-z0-9_]+\s*\}\}$/.test(value), rel = date && typeof value === 'string' && /^(today|now)/.test(value), person = f.type === 'user' && typeof value === 'string';
  const same = fieldOptions(app, source, (x) => x.type === f.type && x.key !== f.key || (f.type === 'text' && ['email', 'phone', 'url', 'picklist'].includes(x.type))), mode = copy ? 'copy' : rel ? 'rel' : 'fixed', m = /^(?:today|now)(?:([+-]\d+)([dwm])?)?$/.exec(rel ? value : ''), [names, setNames] = useState<Record<string, string>>({});
  const modes = [{ value: 'fixed', label: 'This value' }, ...(date ? [{ value: 'rel', label: 'Counted from today' }] : []), ...(same.length ? [{ value: 'copy', label: 'Copied from another field' }] : [])];
  return <div className="col g6">{modes.length > 1 && <Select small aria-label="How" value={mode} onChange={(k) => onChange(k === 'copy' ? `{{${same[0].value}}}` : k === 'rel' ? 'today' : null)} options={modes} />}
    {mode === 'copy' ? <Select small aria-label="Copy from" value={value.replace(/[{}\s]/g, '')} onChange={(k) => onChange(`{{${k}}}`)} options={same as any} /> : mode === 'rel' ? <div className="row g6"><Input small type="number" aria-label="Number" style={{ width: 74 }} value={Number(m?.[1] ?? 0)} onChange={(x) => { const d = Math.round(Number(x) || 0); onChange(d ? `today${d > 0 ? '+' : ''}${d}${m?.[2] ?? 'd'}` : 'today'); }} /><Select small auto aria-label="Unit" value={m?.[2] ?? 'd'} onChange={(u) => { const d = Number(m?.[1] ?? 0) || 1; onChange(`today${d > 0 ? '+' : ''}${d}${u}`); }} options={[{ value: 'd', label: 'days from now' }, { value: 'w', label: 'weeks from now' }, { value: 'm', label: 'months from now' }]} /></div>
      : f.type === 'user' ? <TokenPicker many={false} value={person ? [value] : value ? [`user:${value}`] : []} onChange={([x]) => onChange(x)} /> : <FieldInput f={{ ...f, options: { ...f.options, dependsOn: undefined } }} values={{ [f.key]: value }} refs={names} onChange={(x, name) => { if (name) setNames({ [f.key]: name }); onChange(x); }} />}</div>;
}
function Assign({ a, module, set }: { a: any; module: string; set: (x: any) => void }) {
  const rules = (useGet<any[]>('/automation/assignment').data ?? []).filter((r) => r.module === module);
  return <div className="col g8">{rules.length > 0 && <Segmented label="How" value={a.ruleId !== undefined ? 'rule' : 'person'} onChange={(x: string) => set(x === 'rule' ? { ruleId: rules[0].id, to: undefined } : { ruleId: undefined, to: '' })} options={[{ value: 'person', label: 'One person' }, { value: 'rule', label: 'By an assignment rule' }]} />}{a.ruleId !== undefined ? <Select small aria-label="Rule" value={a.ruleId} onChange={(x) => set({ ruleId: Number(x) })} options={rules.map((r) => ({ value: String(r.id), label: r.name }))} /> : <TokenPicker many={false} value={a.to ? [a.to] : []} onChange={([to]) => set({ to })} />}</div>;
}
function EmailAction({ a, module, set }: { a: any; module: string; set: (x: any) => void }) {
  const app = useApp(), list = (useGet<any[]>('/templates').data ?? []).filter((t) => !t.module || t.module === module), own = a.templateId === undefined || a.templateId === null, emails = fieldOptions(app, module, (f) => f.type === 'email' && f.key !== 'email');
  return <div className="col g12"><Field label="To"><TokenPicker emails value={a.to ?? []} onChange={(to) => set({ to })} extra={[{ value: 'record', label: module === 'leads' || module === 'contacts' ? 'This person' : 'The customer of this record', group: 'Customer' }, ...emails.map((e) => ({ ...e, group: 'Customer' }))]} /></Field>
    <Field label="Message"><Select small value={own ? '' : a.templateId} empty="Write it here" onChange={(x) => set(x ? { templateId: Number(x), subject: undefined, body: undefined } : { templateId: undefined, subject: '', body: '' })} options={list.map((t) => ({ value: String(t.id), label: t.name, group: 'Templates' }))} /></Field>
    {own && <><MergeInput label="Subject" module={module} value={a.subject ?? ''} onChange={(subject) => set({ subject })} /><Editor value={a.body ?? ''} onChange={(body) => set({ body })} minHeight={120} merge={mergeItems(app, module)} label="Message" /></>}{!app.can.email && <NotReady what="Email" />}</div>;
}
function NewRecord({ a, module, set }: { a: any; module: string; set: (x: any) => void }) {
  const app = useApp(), m = app.mod(a.module), keys = Object.keys(a.values ?? {}), can = (f: FieldDef) => editable(f) && !['subform', 'file', 'related'].includes(f.type), put = (k: string, v: any) => set({ values: { ...a.values, [k]: v } });
  return <div className="col g12"><Field label="Kind of record"><Select small value={a.module} onChange={(x) => { const need = app.mod(x)?.fields.filter((f) => f.required && can(f)) ?? []; set({ module: x, values: Object.fromEntries(need.map((f) => [f.key, f.key === 'name' ? '{{name}}' : f.type === 'date' ? 'today' : f.defaultValue ?? null])) }); }} options={app.modules.map((x) => ({ value: x.key, label: x.label }))} /></Field>
    {m && keys.map((k) => { const f = app.field(a.module, k); return f && <div key={k} className="row top g6"><div className="grow"><Field label={f.label}><ValueInput f={f} source={module} value={a.values[k]} onChange={(v) => put(k, v)} /></Field></div><Button size="s" kind="ghost" aria-label={`Leave out ${f.label}`} icon={<X size={14} />} onClick={() => { const { [k]: _, ...values } = a.values; set({ values }); }} /></div>; })}
    {m && <div className="row"><Select small auto aria-label="Add a field" value="" empty="Fill in another field…" onChange={(k) => k && put(k, null)} options={fieldOptions(app, a.module, (f) => can(f) && !keys.includes(f.key)) as any} /><span className="muted small">It is linked to this record by itself.</span></div>}</div>;
}
function Cadence({ a, module, set }: { a: any; module: string; set: (x: any) => void }) {
  const list = (useGet<any[]>('/cadences').data ?? []).filter((c) => c.module === module);
  return list.length ? <Select small aria-label="Sequence" value={a.cadenceId || ''} onChange={(x) => set({ cadenceId: Number(x) })} options={list.map((c) => ({ value: String(c.id), label: c.name }))} /> : <p className="muted small">Make a follow-up sequence for this module first.</p>;
}
function Hook({ a, module, set }: { a: any; module: string; set: (x: any) => void }) {
  const [more, setMore] = useState(!!a.body || !!a.headers), heads = a._h ?? Object.entries(a.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join('\n');
  return <div className="col g12"><div className="row g6"><Select small auto aria-label="Method" value={a.method ?? 'POST'} onChange={(method) => set({ method })} options={['POST', 'PUT', 'GET']} /><Input small aria-label="Web address" value={a.url} onChange={(url) => set({ url })} /></div>{!more ? <p className="muted small">Sends the whole record as JSON. <button type="button" className="link" onClick={() => setMore(true)}>Change what is sent</button></p> : <><Field label="Headers" hint="One per line, for example  Authorization: Bearer abc"><TextArea rows={2} value={heads} onChange={(t) => set({ _h: t, headers: Object.fromEntries(t.split('\n').map((l) => /^\s*([\w-]+)\s*:\s*(.+?)\s*$/.exec(l)).filter((x) => !!x).map((x) => [x[1], x[2]])) })} /></Field>{a.method !== 'GET' && <MergeInput area label="Body (empty sends the record as JSON)" module={module} value={a.body ?? ''} onChange={(body) => set({ body: body || undefined })} />}</>}</div>;
}
/** One line that says what the steps do. */
export function describeActions(l: any[] | undefined): string { const c = new Map<string, number>(); for (const a of l ?? []) { const t = kind(a.type)?.label.toLowerCase() ?? a.type; c.set(t, (c.get(t) ?? 0) + 1); } return [...c].map(([t, k]) => (k > 1 ? `${t} (${k})` : t)).join(', '); }

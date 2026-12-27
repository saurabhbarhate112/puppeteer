import { useInfiniteQuery } from '@tanstack/react-query';
import { ArrowDownLeft, CalendarClock, CheckSquare, CornerUpLeft, Eye, FileText, Lock, Mail, MessageSquare, MoreHorizontal, MousePointerClick, Pencil, Phone, PhoneIncoming, PhoneMissed, Pin, Settings2, StickyNote, Trash2, Users } from 'lucide-react';
import { Fragment, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'wouter';
import { addDays } from '../../../shared/dates.ts';
import { api, qs, upload } from '../lib/api.ts';
import { localDate, openForm, openMail, touched, useApp, useGet, useToday, type App } from '../lib/app.tsx';
import { actionWords, viaWords } from '../lib/words.ts';
import { Html } from '../ui/Editor.tsx';
import { Act, ask, attempt, Button, Check, cx, DateInput, Empty, fail, Input, Loading, Menu, plural, Popover, Segmented, Select, size, Tag, TextArea, toast } from '../ui/kit.tsx';
import { PersonPicker } from './FieldInput.tsx';

/* ---------- notes ---------- */
/** @[Ada Admin](1) → @Ada Admin, in bold. */
export const NoteText = ({ text }: { text: string }) => <div className="pre">{text.split(/(@\[[^\]]{1,120}\]\(\d+\)|https?:\/\/[^\s<>"]+)/g).map((p, i) => { const m = /^@\[([^\]]+)\]/.exec(p); return m ? <b key={i} style={{ color: 'var(--accent-text)', fontWeight: 550 }}>@{m[1]}</b> : /^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a> : p; })}</div>;
export const plainNote = (t: string) => t.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1');
const tagged = (app: App, t: string) => { let out = t; for (const u of [...app.people].sort((a, b) => b.name.length - a.name.length)) out = out.split(`@${u.name}`).join(`@[${u.name}](${u.id})`); return out; };
/** Text with @name completion. */
export function NoteBox({ value, onChange, onSend, autoFocus, placeholder, rows = 2 }: { value: string; onChange: (v: string) => void; onSend?: () => void; autoFocus?: boolean; placeholder?: string; rows?: number }) {
  const app = useApp(), ref = useRef<HTMLTextAreaElement>(null), [q, setQ] = useState<string | null>(null), [cur, setCur] = useState(0);
  const found = q === null ? [] : app.people.filter((u) => u.name.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  const look = () => { const el = ref.current!, m = /(?:^|\s)@([\p{L}\d .'-]{0,30})$/u.exec(el.value.slice(0, el.selectionStart)); setQ(m && !app.people.some((u) => m[1].startsWith(u.name + ' ')) ? m[1] : null); setCur(0); };
  const put = (u: { name: string }) => { const el = ref.current!, a = el.value.slice(0, el.selectionStart).replace(/@[\p{L}\d .'-]{0,30}$/u, `@${u.name} `), v = a + el.value.slice(el.selectionStart); onChange(v); setQ(null); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a.length, a.length); }); };
  return <>
    <TextArea ref={ref} value={value} rows={rows} autoFocus={autoFocus} placeholder={placeholder} aria-label="Note" maxLength={20000} onChange={onChange} onInput={look} onClick={look} onKeyDown={(e) => {
      if (found.length) { if (e.key === 'ArrowDown') { e.preventDefault(); setCur((cur + 1) % found.length); return; } if (e.key === 'ArrowUp') { e.preventDefault(); setCur((cur + found.length - 1) % found.length); return; } if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); put(found[cur]); return; } if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); setQ(null); return; } }
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && onSend) { e.preventDefault(); onSend(); }
    }} />
    {found.length > 0 && ref.current && <Popover anchor={ref.current} onClose={() => setQ(null)} width={240} label="People" role="listbox"><div className="menu">{found.map((u, i) => <button key={u.id} type="button" className={cx('item', i === cur && 'cur')} onMouseDown={(e) => { e.preventDefault(); put(u); }}>{u.name}</button>)}</div></Popover>}
  </>;
}

/* ---------- adding things ---------- */
type Mode = 'note' | 'task' | 'call' | 'message';
/** Everything you do after talking to someone, in one box. */
export function AddBox({ module, rec, canEdit }: { module: string; rec: any; canEdit: boolean }) {
  const app = useApp(), m = app.mod(module)!, today = useToday(), [mode, setMode] = useState<Mode>('note'), [note, setNote] = useState(''), [open, setOpen] = useState(false), [shared, setShared] = useState(false), file = useRef<HTMLInputElement>(null), [up, setUp] = useState<number | null>(null);
  const portal = app.can.portal && module === 'cases', acts = !!m.features.activities, about = { related: { module, id: rec.id, name: rec.name }, ...(rec.contact_id && app.field(module, 'contact_id') ? { contact_id: rec.contact_id, _refs: { contact_id: rec._refs?.contact_id } } : module === 'contacts' ? { contact_id: rec.id, _refs: { contact_id: rec.name } } : {}) };
  const done = () => { touched(module, rec.id); };
  const addNote = async () => { if (!note.trim()) return; await api.post(`/records/${module}/${rec.id}/notes`, { body: tagged(app, note), internal: !shared }); setNote(''); setOpen(false); done(); };
  const files = async (l: FileList | null) => { if (!l?.length) return; try { setUp(0); await upload(`/records/${module}/${rec.id}/files`, [...l], {}, setUp); toast(plural(l.length, 'file') + ' added'); done(); } catch (e) { fail(e); } setUp(null); if (file.current) file.current.value = ''; };
  const phone = rec.mobile || rec.phone;
  const tabs: [Mode | 'email' | 'meeting' | 'file', string, ReactNode, boolean][] = [['note', 'Note', <StickyNote key="n" size={15} />, true], ['email', 'Email', <Mail key="e" size={15} />, !!m.features.emails], ['task', 'Task', <CheckSquare key="t" size={15} />, acts && app.perms('tasks').create], ['call', 'Log call', <Phone key="c" size={15} />, acts && app.perms('calls').create], ['meeting', 'Meeting', <Users key="m" size={15} />, acts && app.perms('meetings').create], ['message', 'Text message', <MessageSquare key="s" size={15} />, app.can.sms && !!m.features.emails], ['file', up !== null ? `${Math.round(up * 100)}%` : 'File', <FileText key="f" size={15} />, canEdit]];
  return (
    <div className="card" onDragOver={(e) => { if (canEdit && e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (canEdit && e.dataTransfer.files.length) { e.preventDefault(); files(e.dataTransfer.files); } }}>
      <div className="row g2 wrap" style={{ padding: '8px 10px 0' }} role="group" aria-label="Add to this record">
        {tabs.filter((t) => t[3]).map(([k, label, icon]) => <button key={k} type="button" className={cx('btn s ghost', mode === k && k !== 'note' && 'on', k === 'note' && mode === 'note' && 'on')} aria-pressed={mode === k} onClick={() => { if (k === 'email') openMail({ module, recordId: rec.id, name: rec.name, to: rec.email ?? undefined }); else if (k === 'meeting') openForm({ module: 'meetings', values: about, stay: true, onSaved: done }); else if (k === 'file') file.current?.click(); else { setMode(k); setOpen(true); } }}>{icon}{label}</button>)}
        <input ref={file} type="file" multiple className="sr" tabIndex={-1} aria-label="Add files" onChange={(e) => files(e.target.files)} />
      </div>
      <div style={{ padding: 10 }}>
        {mode === 'note' && <div className="col g8" onFocus={() => setOpen(true)}><NoteBox value={note} onChange={setNote} onSend={() => attempt(addNote)} rows={open ? 3 : 1} placeholder={app.people.length > 1 ? 'Write a note. Type @ to tell a colleague.' : 'Write a note'} />{(open || note) && <div className="row end wrap">{portal && <Check checked={shared} onChange={setShared}>Customer can see this</Check>}<span className="grow" /><Button size="s" kind="ghost" onClick={() => { setOpen(false); setNote(''); }}>Cancel</Button><Act size="s" kind="primary" disabled={!note.trim()} run={addNote}>Save note</Act></div>}</div>}
        {mode === 'task' && <NewTask about={about} today={today} close={() => { setMode('note'); setOpen(false); }} done={done} />}
        {mode === 'call' && <LogCall about={about} name={rec.name} close={() => { setMode('note'); setOpen(false); }} done={done} />}
        {mode === 'message' && <Message module={module} rec={rec} phone={phone} close={() => { setMode('note'); setOpen(false); }} done={done} />}
      </div>
    </div>
  );
}
const bare = (a: any) => { const { _refs: _r, ...x } = a; return x; };
function NewTask({ about, today, close, done }: { about: any; today: string; close: () => void; done: () => void }) {
  const app = useApp(), [name, setName] = useState(''), [due, setDue] = useState<string>(addDays(today, 1)), [who, setWho] = useState(app.user.id), [high, setHigh] = useState(false);
  const day = new Date(today + 'T00:00Z').getUTCDay(), monday = addDays(today, ((8 - day) % 7) || 7);
  const save = async () => { if (!name.trim()) return; await api.post('/records/tasks', { values: { ...bare(about), name: name.trim(), due_date: due || null, owner_id: who, priority: high ? 'High' : 'Normal' } }); toast('Task added'); done(); close(); };
  return <form className="col g8" onSubmit={(e) => { e.preventDefault(); attempt(save); }}><Input value={name} onChange={setName} autoFocus aria-label="What needs to be done" placeholder="What needs to be done?" maxLength={250} /><div className="row wrap g6">{[['Today', today], ['Tomorrow', addDays(today, 1)], ['Monday', monday]].map(([l, d]) => <button key={l} type="button" className={cx('btn s', due === d && 'on')} onClick={() => setDue(d)}>{l}</button>)}<div style={{ width: 140 }}><DateInput small aria-label="Due date" value={due} onChange={setDue} /></div><div style={{ width: 170 }}><PersonPicker small value={who} onChange={setWho} /></div><Check checked={high} onChange={setHigh}>Important</Check><span className="grow" /><Button size="s" kind="ghost" onClick={close}>Cancel</Button><Button size="s" kind="primary" type="submit" disabled={!name.trim()}>Add task</Button></div></form>;
}
function LogCall({ about, name, close, done }: { about: any; name: string; close: () => void; done: () => void }) {
  const app = useApp(), f = app.field('calls', 'outcome'), [v, setV] = useState({ direction: 'Outgoing', outcome: '', minutes: '5', text: '' });
  const save = async () => { await api.post('/records/calls', { values: { ...bare(about), name: `${v.direction === 'Incoming' ? 'Call from' : 'Call with'} ${name}`.slice(0, 250), direction: v.direction, status: 'Completed', outcome: v.outcome || null, duration: Number(v.minutes) || 0, start_at: new Date(Date.now() - (Number(v.minutes) || 0) * 60000).toISOString(), description: v.text || null } }); toast('Call logged'); done(); close(); };
  return <form className="col g8" onSubmit={(e) => { e.preventDefault(); attempt(save); }}><div className="row wrap g6"><Segmented label="Direction" value={v.direction} onChange={(direction) => setV({ ...v, direction })} options={[{ value: 'Outgoing', label: 'I called' }, { value: 'Incoming', label: 'They called' }]} /><Select small auto aria-label="How it went" value={v.outcome} empty="How did it go?" onChange={(outcome) => setV({ ...v, outcome })} options={(f?.options.options ?? []).filter((o) => !o.inactive).map((o) => o.value)} /><span className="row g6"><span style={{ width: 62 }}><Input small type="number" min={0} max={600} aria-label="Minutes" value={v.minutes} onChange={(minutes) => setV({ ...v, minutes })} /></span><span className="muted small">minutes</span></span></div><TextArea value={v.text} autoFocus rows={3} aria-label="What was said" placeholder="What was said?" onChange={(text) => setV({ ...v, text })} /><div className="row end"><Button size="s" kind="ghost" onClick={() => { close(); openForm({ module: 'calls', values: about, stay: true, onSaved: done }); }}>Plan a call instead</Button><span className="grow" /><Button size="s" kind="ghost" onClick={close}>Cancel</Button><Button size="s" kind="primary" type="submit">Save call</Button></div></form>;
}
function Message({ module, rec, phone, close, done }: { module: string; rec: any; phone?: string; close: () => void; done: () => void }) {
  const [b, setB] = useState(''), [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms');
  return <div className="col g8"><div className="row"><Segmented label="Channel" value={channel} onChange={setChannel} options={[{ value: 'sms', label: 'Text message' }, { value: 'whatsapp', label: 'WhatsApp' }]} /><span className="muted small">{phone ? `To ${phone}` : 'No phone number on this record'}</span></div><TextArea value={b} onChange={setB} rows={3} autoFocus maxLength={1600} aria-label="Message" placeholder="Your message" /><div className="row end"><span className="faint small grow num">{b.length} / 1600</span><Button size="s" kind="ghost" onClick={close}>Cancel</Button><Act size="s" kind="primary" disabled={!b.trim()} run={async () => { await api.post(`/records/${module}/${rec.id}/message`, { body: b, channel }); toast('Message sent'); done(); close(); }}>Send</Act></div></div>;
}

/* ---------- the stream ---------- */
const KINDS = [['all', 'Everything'], ['note', 'Notes'], ['email', 'Emails'], ['activity', 'Tasks and calls'], ['file', 'Files'], ['change', 'Changes']] as const;
export function Timeline({ module, id, rec, canEdit }: { module: string; id: number; rec: any; canEdit: boolean }) {
  const app = useApp(), [kind, setKind] = useState<string>('all'), today = useToday();
  const { data, error, fetchNextPage, hasNextPage, isFetchingNextPage, refetch, isPlaceholderData } = useInfiniteQuery({ queryKey: ['timeline', id, kind], queryFn: ({ pageParam }) => api.get<any>(`/records/${module}/${id}/timeline` + qs({ kind, before: pageParam })), initialPageParam: '', getNextPageParam: (l: any) => l.next || undefined, placeholderData: (was) => was });
  const items = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]), pinned = data?.pages[0].pinned ?? [], ctx = { module, rec, canEdit };
  // Planned tasks and meetings come first, soonest on top.
  const nowIso = new Date().toISOString(), planned = items.filter((i) => ['task', 'call', 'meeting'].includes(i.kind) && !i.done && (i.kind === 'task' || i.at > nowIso)).sort((a, b) => String(a.due ?? a.start ?? '9').localeCompare(String(b.due ?? b.start ?? '9'))), past = items.filter((i) => !planned.includes(i));
  let day = '';
  return (
    <div>
      <div className="row wrap mb12"><Segmented label="Show" value={kind} onChange={setKind} options={KINDS.filter(([k]) => (k !== 'email' || app.mod(module)?.features.emails) && (k !== 'activity' || app.mod(module)?.features.activities)).map(([value, label]) => ({ value: value as string, label }))} /></div>
      {!data ? <Loading error={error} rows={4} retry={refetch} /> : !items.length ? <Empty title={kind === 'all' ? 'Nothing here yet' : 'None yet'}>Notes, emails, calls and changes are kept here, newest first.</Empty> : (
        <div className={cx('tl', isPlaceholderData && 'reload')}>
          {pinned.length > 0 && kind === 'all' && <div className="col g8 mb16">{pinned.map((n: any) => <div key={n.id} className="bubble pin"><div className="row small muted"><Pin size={13} />Pinned by {n.by}<span className="grow" /><button className="link small" onClick={() => attempt(async () => { await api.patch(`/notes/${n.id}`, { pinned: false }); touched(module, id); })}>Unpin</button></div><NoteText text={n.body} /></div>)}</div>}
          {planned.length > 0 && <><div className="tl-day">Coming up</div>{planned.map((i) => <Item key={i.kind + i.id} i={i} {...ctx} />)}</>}
          {past.map((i) => { const d = localDate(i.at, app.fmt.opts.tz), head = d !== day; day = d; return <Fragment key={i.kind + i.id}>{head && <div className="tl-day">{d === today ? 'Today' : app.fmt.day(d)}</div>}<Item i={i} {...ctx} /></Fragment>; })}
          {hasNextPage && <Button size="s" busy={isFetchingNextPage} onClick={() => fetchNextPage()}>Show older</Button>}
        </div>)}
    </div>
  );
}
const ICONS: Record<string, [ReactNode, string]> = { note: [<StickyNote key="a" size={14} />, 'amber'], email: [<Mail key="b" size={14} />, 'blue'], task: [<CheckSquare key="c" size={14} />, 'green'], call: [<Phone key="d" size={14} />, 'teal'], meeting: [<CalendarClock key="e" size={14} />, 'purple'], file: [<FileText key="f" size={14} />, 'gray'], message: [<MessageSquare key="g" size={14} />, 'teal'], change: [<Settings2 key="h" size={14} />, 'gray'] };
function Item({ i, module, rec, canEdit }: { i: any; module: string; rec: any; canEdit: boolean }) {
  const [icon, color] = i.kind === 'call' && i.direction === 'Incoming' ? [<PhoneIncoming key="i" size={14} />, 'teal'] : i.kind === 'call' && i.direction === 'Missed' ? [<PhoneMissed key="m" size={14} />, 'red'] : i.kind === 'email' && i.direction === 'in' ? [<ArrowDownLeft key="r" size={14} />, 'blue'] : ICONS[i.kind] ?? ICONS.change;
  const body = i.kind === 'note' ? <Note i={i} module={module} rec={rec} canEdit={canEdit} /> : i.kind === 'email' ? <Email i={i} module={module} rec={rec} /> : i.kind === 'file' ? <FileItem i={i} module={module} rec={rec} canEdit={canEdit} /> : i.kind === 'message' ? <><Head i={i}><b className="med">{i.direction === 'out' ? i.by : i.number}</b><span className="muted">{i.direction === 'out' ? `sent a ${i.channel === 'whatsapp' ? 'WhatsApp message' : 'text message'}` : 'wrote'}</span>{i.status === 'failed' && <Tag color="red">Not sent</Tag>}</Head><div className="bubble pre">{i.body}{i.error && <div className="bad small mt4">{i.error}</div>}</div></> : i.kind === 'change' ? <Change i={i} module={module} /> : <Activity i={i} module={module} rec={rec} />;
  return <div className="tl-item"><span className={cx('tl-ic', `c-${color}`)}>{icon}</span><div style={{ minWidth: 0 }}>{body}</div></div>;
}
const Head = ({ i, children }: { i: any; children: ReactNode }) => { const { fmt } = useApp(); return <div className="top-line">{children}<time dateTime={i.at} title={fmt.dateTime(i.at)}>{fmt.time(i.at)}</time></div>; };
function Note({ i, module, rec, canEdit }: { i: any; module: string; rec: any; canEdit: boolean }) {
  const app = useApp(), [edit, setEdit] = useState<string | null>(null), done = () => touched(module, rec.id);
  return (
    <>
      <Head i={i}><b className="med">{i.by}</b><span className="muted">{i.customer ? 'wrote in the portal' : 'wrote a note'}</span>{module === 'cases' && app.can.portal && !i.internal && !i.customer && <Tag color="blue">Customer can see this</Tag>}{i.on && <span className="muted">on <Link href={`/m/${i.on.module}/${i.on.id}`}>{i.on.name}</Link></span>}{i.edited && <span className="faint small">edited</span>}</Head>
      {edit !== null ? <div className="col g8 mt4"><NoteBox value={edit} onChange={setEdit} autoFocus rows={4} /><div className="row end"><Button size="s" onClick={() => setEdit(null)}>Cancel</Button><Act size="s" kind="primary" disabled={!edit.trim()} run={async () => { await api.patch(`/notes/${i.id}`, { body: tagged(app, edit) }); setEdit(null); done(); }}>Save</Act></div></div>
        : <div className={cx('bubble', i.customer && 'cust')}><div className="row top g4"><div className="grow"><NoteText text={i.body} /></div>{!i.on && (i.mine || canEdit) && <Menu label="Note actions" button={(p) => <button {...p} className="faint" aria-label="Note actions"><MoreHorizontal size={15} /></button>} items={[canEdit && { label: i.pinned ? 'Unpin' : 'Pin to the top', icon: <Pin size={15} />, onClick: async () => { await api.patch(`/notes/${i.id}`, { pinned: !i.pinned }); done(); } }, i.mine && { label: 'Edit', icon: <Pencil size={15} />, onClick: () => setEdit(plainNote(i.body)) }, i.mine && { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: async () => { if (await ask({ title: 'Delete this note?', yes: 'Delete', danger: true })) { await api.del(`/notes/${i.id}`); done(); } } }]} />}</div></div>}
    </>
  );
}
function Activity({ i, module, rec }: { i: any; module: string; rec: any }) {
  const app = useApp(), today = useToday(), p = app.perms(i.module), late = !i.done && (i.kind === 'task' ? i.due && i.due < today : i.start && i.start < new Date().toISOString()), done = () => { touched(i.module, i.id); touched(module, rec.id); };
  const when = i.kind === 'task' ? (i.due ? `Due ${app.fmt.day(i.due).replace(/^(Today|Tomorrow|Yesterday)/, (x: string) => x.toLowerCase())}` : 'No date') : i.start ? `${app.fmt.day(localDate(i.start, app.fmt.opts.tz))}, ${app.fmt.time(i.start)}${i.end && i.kind === 'meeting' ? `–${app.fmt.time(i.end)}` : ''}` : '';
  return (
    <>
      <Head i={{ at: i.at }}>{p.edit && ['task', 'call', 'meeting'].includes(i.kind) && <span style={{ alignSelf: 'center' }}><Check aria-label={i.done ? 'Mark as not done' : 'Mark as done'} checked={i.done} onChange={(v) => attempt(async () => { await api.post(`/activities/${i.module}/${i.id}/complete`, { done: v }); done(); })} /></span>}<Link href={`/m/${i.module}/${i.id}`} className="med" style={{ color: 'inherit', textDecoration: i.done && i.kind === 'task' ? 'line-through' : undefined }}>{i.title}</Link>{i.priority === 'High' && !i.done && <Tag color="red">Important</Tag>}{i.outcome && <Tag>{i.outcome}</Tag>}</Head>
      <div className={cx('small', late ? 'bad' : 'muted')}>{[when, i.duration ? plural(i.duration, 'minute') : '', i.location, i.by !== app.user.name || i.kind === 'task' ? i.by : ''].filter(Boolean).join(' · ')}{late && ' · overdue'}</div>
      {i.body && <div className="bubble pre">{i.body}</div>}
      {p.edit && !i.done && <div className="row g12 mt4"><button className="link small" onClick={() => openForm({ module: i.module, id: i.id, stay: true, onSaved: done })}>Edit</button></div>}
    </>
  );
}
function Change({ i, module }: { i: any; module: string }) {
  const app = useApp(), [all, setAll] = useState(false), list = all ? i.changes : i.changes.slice(0, 3);
  const show = (label: string, v: any) => { if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return 'empty'; const f = app.mod(module)?.fields.find((x) => x.label === label); if (f?.type === 'user' && typeof v === 'number') return app.person(v); if (f && ['currency', 'date', 'datetime', 'boolean', 'percent', 'number', 'decimal'].includes(f.type)) return app.fmt.field(f, v); return Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v); };
  const d = i.details && Object.entries(i.details).filter(([k, v]) => !['via', 'changes'].includes(k) && v !== null && typeof v !== 'object').map(([, v]) => String(v)).join(' · ');
  return <><Head i={i}><b className="med">{i.by}</b><span className="muted">{i.changes.length ? (i.changes.length === 1 ? `changed ${i.changes[0].field}` : `changed ${i.changes.length} fields`) : actionWords(i.action)}{viaWords(i.via) && ` through ${viaWords(i.via)}`}</span></Head>{i.changes.length > 0 && <div className="small col g2">{list.map((c: any, n: number) => <div key={n} className="muted" style={{ overflowWrap: 'anywhere' }}>{i.changes.length > 1 && `${c.field}: `}<span className="faint" style={{ textDecoration: 'line-through' }}>{show(c.field, c.from).slice(0, 200)}</span> → <span style={{ color: 'var(--ink)' }}>{show(c.field, c.to).slice(0, 200)}</span></div>)}{i.changes.length > 3 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${i.changes.length}`}</button>}</div>}{d && <div className="small muted clip">{d}</div>}</>;
}
function FileItem({ i, module, rec, canEdit }: { i: any; module: string; rec: any; canEdit: boolean }) {
  const view = /^image\/(png|jpe?g|gif|webp)$/.test(i.mime ?? '');
  return <><Head i={i}><b className="med">{i.by}</b><span className="muted">added a file</span></Head><div className="bubble row g12">{view ? <a href={`/api/files/${i.fileId}`} target="_blank" rel="noopener"><img src={`/api/files/${i.fileId}`} alt="" loading="lazy" style={{ height: 56, maxWidth: 110, objectFit: 'cover', borderRadius: 6, display: 'block' }} /></a> : <FileText size={20} className="faint" />}<div className="grow"><a href={`/api/files/${i.fileId}`} target="_blank" rel="noopener" className="med clip" style={{ display: 'block' }}>{i.name}</a><span className="faint small">{size(i.size)}</span></div><a className="btn s" href={`/api/files/${i.fileId}?download=1`}>Download</a>{canEdit && <Button size="s" kind="ghost" aria-label={`Remove ${i.name}`} icon={<Trash2 size={14} />} onClick={async () => { if (await ask({ title: `Remove “${i.name}”?`, yes: 'Remove', danger: true })) attempt(async () => { await api.del(`/attachments/${i.id}`); touched(module, rec.id); }); }} />}</div></>;
}
/* ---------- email in the stream ---------- */
const STATUS: Record<string, [string, string]> = { queued: ['Sending', 'gray'], scheduled: ['Planned', 'amber'], failed: ['Not sent', 'red'], bounced: ['Bounced', 'red'] };
export const MailState = ({ e }: { e: any }) => <>{STATUS[e.status] && <Tag color={STATUS[e.status][1]}>{STATUS[e.status][0]}</Tag>}{e.direction === 'out' && e.repliedAt ? <Tag color="green"><CornerUpLeft size={12} />Replied</Tag> : e.clicks > 0 ? <Tag color="teal"><MousePointerClick size={12} />Clicked{e.clicks > 1 ? ` ${e.clicks}×` : ''}</Tag> : e.opens > 0 ? <Tag color="blue"><Eye size={12} />Opened{e.opens > 1 ? ` ${e.opens}×` : ''}</Tag> : null}</>;
export const quoteOf = (app: App, e: any) => `<br><blockquote style="border-left:3px solid #ccc;margin:0;padding-left:12px;color:#555">On ${app.fmt.dateTime(e.at)}, ${String(e.from).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)} wrote:<br>${e.html || String(e.text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</blockquote>`;
export const address = (s: string) => /<([^>]+)>/.exec(s)?.[1] ?? s;
export function reply(app: App, e: any, at?: { module: string; id: number; name?: string }, all?: boolean) {
  const mine = e.direction === 'out', to = mine ? e.to : address(e.from), others = all ? [...String(e.to).split(','), ...String(e.cc ?? '').split(',')].map((x) => address(x.trim())).filter((x) => x && x !== app.user.email && !to.includes(x)) : [];
  openMail({ module: at?.module, recordId: at?.id, name: at?.name, to, cc: others.join(', ') || undefined, subject: /^re:/i.test(e.subject) ? e.subject : `Re: ${e.subject}`, quote: quoteOf(app, e), replyTo: e.id });
}
function Email({ i, module, rec }: { i: any; module: string; rec: any }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Head i={i}><b className="med clip">{address(i.by)}</b><span className="muted">{i.direction === 'in' ? 'wrote' : i.status === 'scheduled' ? 'will write' : 'emailed'}</span><MailState e={i} />{i.locked && <Lock size={13} className="faint" />}</Head>
      <div className="bubble"><button type="button" disabled={i.locked} aria-expanded={open} style={{ width: '100%' }} onClick={() => setOpen(!open)}><div className="med">{i.subject || '(no subject)'}</div>{!open && <div className="muted small" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{i.preview}</div>}</button>
        {open && <EmailBody id={i.id} at={{ module, id: rec.id, name: rec.name }} />}
        {i.error && <div className="bad small mt4">{i.error}</div>}
        {i.status === 'scheduled' && <button className="link small mt4" onClick={async () => { if (await ask({ title: 'Cancel this planned email?', yes: 'Cancel email', no: 'Keep it', danger: true })) attempt(async () => { await api.del(`/emails/${i.id}`); touched(module, rec.id); }); }}>Cancel this email</button>}
      </div>
    </>
  );
}
export function EmailBody({ id, at, thread }: { id: number; at?: { module: string; id: number; name?: string }; thread?: boolean }) {
  const app = useApp(), { data: e, error } = useGet<any>(`/emails/${id}`, { stale: 60000 }), [images, setImages] = useState(false);
  if (!e) return <Loading error={error} rows={2} />;
  const remote = !images && e.direction === 'in' && /<img[^>]+src=["']?https?:/i.test(e.html ?? '');
  return (
    <div className="col g8 mt8">
      {!thread && <div className="small muted">To {e.to}{e.cc && `, cc ${e.cc}`}{e.bcc && `, bcc ${e.bcc}`}</div>}
      {remote && <div className="note-box row small"><span className="grow">Pictures from the web are hidden, because they can tell the sender that you read this.</span><button className="link small" onClick={() => setImages(true)}>Show pictures</button></div>}
      {e.html ? <Html html={e.html} images={!remote} /> : <div className="pre">{e.text}</div>}
      {e.attachments?.length > 0 && <div className="row wrap">{e.attachments.map((f: any) => <a key={f.id} className="btn s" href={`/api/files/${f.id}?download=1`}><FileText size={14} />{f.name}<span className="faint">{size(f.size)}</span></a>)}</div>}
      <div className="row"><Button size="s" icon={<CornerUpLeft size={14} />} onClick={() => reply(app, e, at ?? e.links?.[0])}>Reply</Button>{(e.cc || String(e.to).includes(',')) && <Button size="s" onClick={() => reply(app, e, at ?? e.links?.[0], true)}>Reply all</Button>}<Button size="s" onClick={() => openMail({ module: at?.module, recordId: at?.id, subject: `Fwd: ${e.subject}`, quote: quoteOf(app, e) })}>Forward</Button></div>
    </div>
  );
}


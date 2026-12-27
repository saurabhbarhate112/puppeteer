import { CalendarPlus, ChevronLeft, ChevronRight, Phone } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { addDays, addMonths, periodStart, timeIn } from '../../../shared/dates.ts';
import { api, qs } from '../lib/api.ts';
import { localDate, openForm, touched, useApp, useGet, useToday } from '../lib/app.tsx';
import { saved } from '../lib/store.ts';
import { DOW, monthName } from '../records/ListCalendar.tsx';
import { peopleChoices } from '../records/FieldInput.tsx';
import { attempt, Button, Check, CopyField, cx, Empty, LinkBtn, Picker, Pop, Popover, Segmented, Skeleton, Tag, toast, useTitle } from '../ui/kit.tsx';

type Mode = 'day' | 'week' | 'month' | 'agenda';
const prefs = saved<{ mode: Mode; kinds: string[]; users: number[] }>('calendar', { mode: 'week', kinds: ['tasks', 'meetings', 'calls'], users: [] });
const COLOR: Record<string, string> = { meetings: 'purple', calls: 'teal', tasks: 'green' };
const PX = 48;
/** Meetings, calls and tasks of one or more people. Drag to move. */
export default function CalendarPage() {
  const app = useApp(), today = useToday(), p = prefs.use(), [at, setAt] = useState(today), narrow = innerWidth < 760, mode: Mode = narrow && p.mode === 'week' ? 'day' : p.mode, tz = app.fmt.opts.tz;
  useTitle('Calendar');
  const ctx = { tz: 'UTC', weekStart: app.org.weekStart }, users = p.users.length ? p.users : [app.user.id];
  const [from, to] = useMemo(() => { if (mode === 'day') return [at, at]; if (mode === 'week') { const a = periodStart(at, 'week', ctx); return [a, addDays(a, 6)]; } if (mode === 'agenda') return [at, addDays(at, 29)]; const a = periodStart(at.slice(0, 8) + '01', 'week', ctx); let b = addDays(a, 6); while (addDays(b, 1) < addMonths(at.slice(0, 8) + '01', 1)) b = addDays(b, 7); return [a, b]; }, [mode, at]);
  const { data, isPlaceholderData, error } = useGet<any[]>('/calendar' + qs({ from, to, users: users.join(','), kinds: p.kinds.join(',') }), { key: ['calendar', from, to, users.join(), p.kinds.join()], keep: true });
  const days = useMemo(() => { const out: string[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; }, [from, to]);
  const by = useMemo(() => { const m = new Map<string, any[]>(); for (const e of data ?? []) { const a = e.allDay ? e.start.slice(0, 10) : localDate(e.start, tz), b = e.end && !e.allDay ? localDate(new Date(Date.parse(e.end) - 1).toISOString(), tz) : e.end ? e.end.slice(0, 10) : a; for (let d = a < from ? from : a, i = 0; d <= b && d <= to && i < 45; d = addDays(d, 1), i++) m.set(d, [...(m.get(d) ?? []), e]); } return m; }, [data, from, to]);
  const step = (n: number) => setAt(mode === 'month' ? addMonths(at.slice(0, 8) + '01', n) : addDays(at, n * (mode === 'day' ? 1 : mode === 'week' ? 7 : 30)));
  const move = (e: any, day: string, minutes?: number) => attempt(async () => {
    if (e.virtual) return toast('This is a repeat of an earlier one. Change that one instead.', { bad: true });
    if (e.module === 'tasks') await api.patch(`/records/tasks/${e.id}`, { values: { due_date: day } });
    else { const time = minutes === undefined ? timeIn(e.start, tz) : `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, start = `${day}T${time}`, len = e.end ? Date.parse(e.end) - Date.parse(e.start) : 0; const end = len ? new Date(Date.parse(start + 'Z') + len).toISOString().slice(0, 16) : null; await api.patch(`/records/${e.module}/${e.id}`, { values: { start_at: start, ...(end && e.module === 'meetings' ? { end_at: end } : {}) } }); }
    touched(e.module, e.id); toast('Moved', { action: { label: 'Undo', run: async () => { await api.patch(`/records/${e.module}/${e.id}`, { values: e.module === 'tasks' ? { due_date: e.start.slice(0, 10) } : { start_at: e.start, ...(e.module === 'meetings' && e.end ? { end_at: e.end } : {}) } }); touched(e.module, e.id); } } });
  });
  const add = (day: string, minutes = 540, module = 'meetings') => { const t = (m: number) => `${day}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; openForm({ module, stay: true, values: { start_at: t(minutes), ...(module === 'meetings' ? { end_at: t(Math.min(1439, minutes + 30)) } : {}) } }); };
  const title = mode === 'month' ? monthName(at) : mode === 'day' ? app.fmt.day(at) : `${app.fmt.date(from)} – ${app.fmt.date(to)}`;
  return (
    <div className="page">
      <div className="page-head">
        <h1 className="grow">{title}</h1>
        <div className="row g4"><Button size="s" onClick={() => setAt(today)}>Today</Button><Button size="s" kind="ghost" aria-label="Earlier" icon={<ChevronLeft size={16} />} onClick={() => step(-1)} /><Button size="s" kind="ghost" aria-label="Later" icon={<ChevronRight size={16} />} onClick={() => step(1)} /></div>
        <Segmented label="Show" value={mode} onChange={(m) => prefs.set({ ...p, mode: m })} options={(narrow ? ['day', 'month', 'agenda'] : ['day', 'week', 'month', 'agenda']).map((m) => ({ value: m as Mode, label: m[0].toUpperCase() + m.slice(1) }))} />
        {app.people.length > 1 && <div style={{ width: 210 }}><Picker many small label="People" value={users} options={peopleChoices(app)} onChange={(u) => prefs.set({ ...p, users: u })} /></div>}
        <Pop align="end" width={320} label="Calendar options" button={(b) => <Button size="s" {...b}>Options</Button>}>{() => <div style={{ padding: 14 }} className="col g12">{[['meetings', 'Meetings'], ['calls', 'Phone calls'], ['tasks', 'Tasks']].map(([k, l]) => <Check key={k} checked={p.kinds.includes(k)} onChange={(on) => prefs.set({ ...p, kinds: on ? [...p.kinds, k] : p.kinds.filter((x) => x !== k) })}><span className="row g6"><span className={`dot c-${COLOR[k]}`} />{l}</span></Check>)}<hr /><Subscribe /><LinkBtn size="s" to="/settings/booking">Let customers book a time</LinkBtn></div>}</Pop>
        <Button kind="primary" icon={<CalendarPlus size={16} />} onClick={() => add(at < today && mode !== 'day' ? today : at, Math.min(1380, (Number(timeIn(new Date().toISOString(), tz).slice(0, 2)) + 1) * 60))}>New meeting</Button>
      </div>
      <div className={cx('card', isPlaceholderData && 'reload')} style={{ overflow: 'hidden' }}>
        {!data ? (error ? <Empty title="The calendar could not be loaded">{(error as Error).message}</Empty> : <Skeleton rows={10} />) : mode === 'month' ? <Month days={days} month={at} by={by} today={today} move={move} add={add} open={(d) => { setAt(d); prefs.set({ ...p, mode: 'day' }); }} /> : mode === 'agenda' ? <Agenda days={days} by={by} /> : <Week key={from} days={days} by={by} today={today} move={move} add={add} many={users.length > 1} />}
      </div>
    </div>
  );
}
function Subscribe() {
  const [url, setUrl] = useState('');
  return url ? <div className="col g6"><CopyField value={url} /><span className="faint small">Add this address in Google Calendar, Outlook or Apple Calendar. Keep it to yourself: anyone who has it can see your calendar.</span></div> : <Button size="s" onClick={() => attempt(async () => setUrl((await api.post('/me/calendar-link', {})).url))}>Show it in my phone or Outlook</Button>;
}
const label = (e: any, app: ReturnType<typeof useApp>) => `${e.title}${e.related?.name ? `, ${e.related.name}` : ''}, ${e.allDay || e.module === 'tasks' ? app.fmt.date(e.start) : app.fmt.dateTime(e.start)}`;
function Ev({ e, drag, time }: { e: any; drag: (x: any) => void; time?: boolean }) {
  const app = useApp(), [el, setEl] = useState<HTMLElement | null>(null);
  return <><button type="button" className={cx('ev', `c-${e.done ? 'gray' : COLOR[e.module]}`, e.done && 'done')} title={label(e, app)} draggable={!e.virtual && app.perms(e.module).edit} onDragStart={(x) => { x.dataTransfer.setData('text/plain', e.title); x.dataTransfer.effectAllowed = 'move'; drag(e); }} onClick={(x) => { x.stopPropagation(); setEl(x.currentTarget); }}>{time && !e.allDay && e.module !== 'tasks' && <span className="num">{app.fmt.time(e.start)}</span>}<span className="clip">{e.title}</span></button>{el && <Card el={el} e={e} close={() => setEl(null)} />}</>;
}
function Card({ el, e, close }: { el: HTMLElement; e: any; close: () => void }) {
  const app = useApp(), [, go] = useLocation(), edit = app.perms(e.module).edit;
  return <Popover anchor={el} onClose={close} width={300} label={e.title}><div style={{ padding: 14 }} className="col g8"><div className="row top"><span className={`dot c-${COLOR[e.module]}`} style={{ marginTop: 6 }} /><span className="strong grow">{e.title}</span>{e.status && <Tag>{e.status}</Tag>}</div><div className="muted small">{e.module === 'tasks' ? `Due ${app.fmt.date(e.start)}` : e.allDay ? app.fmt.date(e.start) : `${app.fmt.dateTime(e.start)}${e.end ? `–${app.fmt.time(e.end)}` : ''}`}{e.repeat && `, repeats ${e.repeat.toLowerCase()}`}</div>{e.location && <div className="small">{/^https?:/.test(e.location) ? <a href={e.location} target="_blank" rel="noopener noreferrer">Join meeting</a> : e.location}</div>}{e.related && <div className="small"><Link href={`/m/${e.related.module}/${e.related.id}`}>{e.related.name || 'Linked record'}</Link></div>}<div className="muted small">{app.person(e.ownerId)}</div><div className="row mt4"><Button size="s" onClick={() => { close(); go(`/m/${e.module}/${e.id}`); }}>Open</Button>{edit && !e.virtual && <Button size="s" onClick={() => { close(); openForm({ module: e.module, id: e.id, stay: true }); }}>Edit</Button>}{edit && !e.done && !e.virtual && <Button size="s" kind="soft" onClick={() => attempt(async () => { await api.post(`/activities/${e.module}/${e.id}/complete`, { done: true }); touched(e.module, e.id); close(); }, 'Done')}>Mark as done</Button>}</div></div></Popover>;
}
function Month({ days, month, by, today, move, add, open }: { days: string[]; month: string; by: Map<string, any[]>; today: string; move: (e: any, d: string) => void; add: (d: string) => void; open: (d: string) => void }) {
  const drag = useRef<any>(null), sort = (a: any, b: any) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start);
  return <div className="cal-m">{days.slice(0, 7).map((d) => <div key={d} className="dow">{DOW[new Date(d + 'T00:00Z').getUTCDay()]}</div>)}{days.map((d) => { const l = [...(by.get(d) ?? [])].sort(sort); return <div key={d} className={cx('cell', d.slice(0, 7) !== month.slice(0, 7) && 'off')} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag.current) move(drag.current, d); drag.current = null; }} onClick={(e) => { if (e.target === e.currentTarget) add(d); }}><button className={cx('dn', d === today && 'today')} aria-label={`Open ${d}`} onClick={() => open(d)}>{Number(d.slice(8))}</button>{l.slice(0, 4).map((e, i) => <Ev key={`${e.module}${e.id}${i}`} e={e} time drag={(x) => { drag.current = x; }} />)}{l.length > 4 && <button className="link small" style={{ paddingLeft: 6 }} onClick={() => open(d)}>{l.length - 4} more</button>}</div>; })}</div>;
}
function Week({ days, by, today, move, add, many }: { days: string[]; by: Map<string, any[]>; today: string; move: (e: any, d: string, m?: number) => void; add: (d: string, m?: number) => void; many: boolean }) {
  const app = useApp(), tz = app.fmt.opts.tz, box = useRef<HTMLDivElement>(null), drag = useRef<{ e: any; off: number } | null>(null), [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => { box.current?.scrollTo({ top: 7.5 * PX }); const t = setInterval(() => setNow(new Date().toISOString()), 60000); return () => clearInterval(t); }, []);
  const twelve = /[ap]m$/.test(app.fmt.time(now)), mins = (iso: string) => { const [h, m] = timeIn(iso, tz).split(':').map(Number); return h * 60 + m; };
  const timed = (d: string) => (by.get(d) ?? []).filter((e) => !e.allDay && e.module !== 'tasks'), whole = (d: string) => (by.get(d) ?? []).filter((e) => e.allDay || e.module === 'tasks');
  return (
    <>
      <div className="cal-w" style={{ '--days': days.length, borderBottom: '1px solid var(--line)' } as any}><div />{days.map((d) => <div key={d} style={{ padding: '8px 6px', borderLeft: '1px solid var(--line)', minWidth: 0 }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (drag.current) move(drag.current.e, d); drag.current = null; }}><div className="row g6 mb8"><span className="muted small">{DOW[new Date(d + 'T00:00Z').getUTCDay()]}</span><span className={cx('dn', d === today && 'today')}>{Number(d.slice(8))}</span></div><div className="col g2">{whole(d).slice(0, 5).map((e, i) => <Ev key={`${e.module}${e.id}${i}`} e={e} drag={(x) => { drag.current = { e: x, off: 0 }; }} />)}{whole(d).length > 5 && <span className="faint small">{whole(d).length - 5} more</span>}</div></div>)}</div>
      <div ref={box} style={{ overflow: 'auto', height: 'calc(100dvh - 290px)', minHeight: 360 }}>
        <div className="cal-w" style={{ '--days': days.length, paddingTop: 8 } as any}>
          <div>{Array.from({ length: 24 }, (_, h) => <div key={h} className="hr">{h ? (twelve ? `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}` : `${String(h).padStart(2, '0')}:00`) : ''}</div>)}</div>
          {days.map((d) => { const list = lanes(timed(d).map((e) => { const a = localDate(e.start, tz) < d ? 0 : mins(e.start), b = !e.end ? a + 30 : localDate(e.end, tz) > d ? 1440 : mins(e.end); return { e, a, b: Math.max(a + 25, b) }; })); return (
            <div key={d} className="day" style={{ height: 24 * PX }} onDragOver={(e) => e.preventDefault()} onDrop={(x) => { x.preventDefault(); const y = x.clientY - x.currentTarget.getBoundingClientRect().top; const g = drag.current; drag.current = null; if (g) move(g.e, d, g.e.module === 'tasks' ? undefined : Math.max(0, Math.min(1425, Math.round((y / PX) * 4 - g.off / 15) * 15))); }} onClick={(e) => { if (e.target === e.currentTarget) add(d, Math.floor(((e.clientY - e.currentTarget.getBoundingClientRect().top) / PX) * 2) * 30); }}>
              {d === today && <div className="nowline" style={{ top: (mins(now) / 60) * PX }} />}
              {list.map(({ e, a, b, col, cols }, i) => <Block key={`${e.module}${e.id}${i}`} e={e} style={{ top: (a / 60) * PX + 1, height: ((b - a) / 60) * PX - 2, left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 5px)` }} short={b - a < 40} many={many} onDrag={(y) => { drag.current = { e, off: (y / PX) * 60 }; }} />)}
            </div>); })}
        </div>
      </div>
    </>
  );
}
function Block({ e, style, short, many, onDrag }: { e: any; style: any; short: boolean; many: boolean; onDrag: (y: number) => void }) {
  const app = useApp(), [el, setEl] = useState<HTMLElement | null>(null);
  return <><button type="button" className={cx('ev', `c-${e.done ? 'gray' : COLOR[e.module]}`, e.done && 'done')} style={{ ...style, minHeight: 0, ...(short ? { flexDirection: 'row', gap: 6 } : {}) }} title={label(e, app)} draggable={!e.virtual && app.perms(e.module).edit} onDragStart={(x) => { x.dataTransfer.setData('text/plain', e.title); onDrag(x.clientY - x.currentTarget.getBoundingClientRect().top); }} onClick={(x) => { x.stopPropagation(); setEl(x.currentTarget); }}><span className="med clip" style={{ maxWidth: '100%', flex: 'none' }}>{e.module === 'calls' && <Phone size={11} style={{ display: 'inline', marginRight: 4 }} />}{e.title}</span><span className="num clip" style={{ maxWidth: '100%', flex: 'none' }}>{app.fmt.time(e.start)}{many && ` ${app.person(e.ownerId)}`}</span></button>{el && <Card el={el} e={e} close={() => setEl(null)} />}</>;
}
/** Overlapping entries sit side by side. */
function lanes(list: { e: any; a: number; b: number }[]) {
  const out: { e: any; a: number; b: number; col: number; cols: number }[] = [];
  let group: typeof out = [], end = -1;
  const flush = () => { const n = Math.max(1, ...group.map((g) => g.col + 1)); for (const g of group) g.cols = n; out.push(...group); group = []; };
  for (const x of [...list].sort((p, q) => p.a - q.a || q.b - p.b)) { if (x.a >= end) { flush(); end = -1; } const used = new Set(group.filter((g) => g.b > x.a).map((g) => g.col)); let col = 0; while (used.has(col)) col++; group.push({ ...x, col, cols: 1 }); end = Math.max(end, x.b); }
  flush();
  return out;
}
function Agenda({ days, by }: { days: string[]; by: Map<string, any[]> }) {
  const app = useApp(), full = days.filter((d) => by.get(d)?.length);
  if (!full.length) return <Empty title="Nothing planned">The next 30 days are free.</Empty>;
  return <div>{full.map((d) => <section key={d} style={{ padding: '12px 16px 4px', borderBottom: '1px solid var(--line)' }}><h3>{app.fmt.day(d)}</h3><div className="rows flush">{by.get(d)!.map((e, i) => <Link key={i} href={`/m/${e.module}/${e.id}`}><span className="num small muted" style={{ width: 70 }}>{e.allDay || e.module === 'tasks' ? 'All day' : app.fmt.time(e.start)}</span><span className={`dot c-${COLOR[e.module]}`} /><span className={cx('grow clip', e.done && 'faint')}>{e.title}{e.related?.name && <span className="muted"> · {e.related.name}</span>}</span><span className="muted small">{app.person(e.ownerId)}</span></Link>)}</div></section>)}</div>;
}

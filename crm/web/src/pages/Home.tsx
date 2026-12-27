import { CalendarClock, Check as Tick, CheckCircle2, Phone, Plus, Users, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import { api } from '../lib/api.ts';
import { localDate, openForm, reboot, touched, useApp, useGet, useToday } from '../lib/app.tsx';
import { actionWords } from '../lib/words.ts';
import { Decision } from '../records/Steps.tsx';
import { attempt, Avatar, Button, Card, Check, cx, Empty, Loading, plural, Tag, toast, useTitle } from '../ui/kit.tsx';

/** What needs you today. */
export default function Home() {
  const app = useApp(), today = useToday(), { data: h, error, refetch } = useGet<any>('/home', { key: ['home'], stale: 15000 }), [gone, setGone] = useState<number[]>([]);
  useTitle('Home');
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: app.fmt.opts.tz }).format(new Date())), hello = hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  if (!h) return <div className="page mid"><h1 className="mb16">{hello}, {app.user.name.split(' ')[0]}</h1><Loading error={error} rows={7} retry={refetch} /></div>;
  const tasks = h.tasks.filter((t: any) => !gone.includes(t.id)), late = tasks.filter((t: any) => t.overdue).length, due = tasks.filter((t: any) => t.due && t.due <= today).length, meet = h.agenda.filter((e: any) => localDate(e.start, app.fmt.opts.tz) === today).length;
  const line = [due ? `${plural(due, 'task')} due${late ? `, ${late} of them late` : ''}` : 'no tasks due', meet ? plural(meet, 'meeting or call', 'meetings and calls') + ' today' : 'nothing on the calendar today'].join(' and ');
  const steps = h.steps && !app.user.prefs.stepsDone ? [['Add your contacts or leads', h.steps.contacts, '/m/leads/import', 'Import a spreadsheet or type them in'], ['Create your first deal', h.steps.deal, '/m/deals', 'See what you are about to win'], ['Connect your email', h.steps.email, '/settings/mailboxes', 'Send and receive from here'], ['Invite your team', h.steps.team, '/settings/people', 'Give everyone their own sign-in'], ['Add your logo', h.steps.logo, '/settings/company', 'For quotes and invoices']] as [string, boolean, string, string][] : null;
  const left = steps?.filter((s) => !s[1]).length ?? 0;
  return (
    <div className="page mid">
      <div className="page-head"><div className="grow"><h1>{hello}, {app.user.name.split(' ')[0]}</h1><div className="sub">You have {line}.</div></div><Button icon={<Plus size={15} />} onClick={() => openForm({ module: 'tasks', stay: true })}>Task</Button><Button icon={<Plus size={15} />} onClick={() => openForm({ module: 'meetings', stay: true })}>Meeting</Button></div>
      {steps && left > 0 && <section className="card mb16"><div className="card-head"><h2 className="grow">Get set up</h2><span className="muted small num">{steps.length - left} of {steps.length} done</span><Button size="s" kind="ghost" aria-label="Hide this list" icon={<X size={15} />} onClick={() => attempt(async () => { await api.patch('/me/prefs', { stepsDone: true }); await reboot(); })} /></div><div className="card-body tiles" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>{steps.map(([t, ok, to, sub]) => ok ? <div key={t} className="tile" style={{ opacity: .6 }}><CheckCircle2 size={17} /><span className="med" style={{ textDecoration: 'line-through' }}>{t}</span></div> : <Link key={t} href={to} className="tile"><span style={{ width: 17, height: 17, borderRadius: '50%', border: '1.5px solid var(--line-2)', flex: 'none', marginTop: 2 }} /><span><span className="med">{t}</span><p>{sub}</p></span></Link>)}</div></section>}
      {h.approvals.length > 0 && <Card title="Waiting for your approval" className="mb16"><div className="rows flush">{h.approvals.map((a: any) => <div key={a.id} className="wrap"><span className="grow"><Link href={`/m/${a.module}/${a.recordId}`} className="med">{a.name}</Link><span className="muted small" style={{ display: 'block' }}>{app.mod(a.module)?.label}, asked by {a.requestedBy} {app.fmt.ago(a.at)}</span></span><Decision id={a.id} mine done={() => { touched(a.module, a.recordId); reboot(); }} /></div>)}</div></Card>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', gap: 16, alignItems: 'start' }}>
        <div className="col g16">
          <Card title={due || !tasks.length ? 'Your tasks' : 'Coming up'} actions={<Link href="/m/tasks" className="small">All tasks</Link>}>
            {!tasks.length ? <Empty icon={<Tick size={24} />} title="All done">No open tasks. Enjoy the quiet.</Empty> : <div className="rows flush">{tasks.map((t: any) => <div key={t.id}><Check aria-label={`Done: ${t.name}`} checked={false} onChange={() => attempt(async () => { setGone([...gone, t.id]); await api.post(`/activities/tasks/${t.id}/complete`, { done: true }); touched('tasks', t.id); toast('Task done', { action: { label: 'Undo', run: async () => { await api.post(`/activities/tasks/${t.id}/complete`, { done: false }); setGone((g) => g.filter((x) => x !== t.id)); touched('tasks', t.id); } } }); })} /><span className="grow"><Link href={`/m/tasks/${t.id}`} style={{ color: 'inherit' }} className="med">{t.name}</Link>{t.related && <span className="small" style={{ display: 'block' }}><Link href={`/m/${t.related.module}/${t.related.id}`}>{t.related.name}</Link></span>}</span>{t.priority === 'High' && <Tag color="red">Important</Tag>}<span className={cx('small nowrap', t.overdue ? 'bad' : 'muted')}>{t.due ? (t.due === today ? 'Today' : app.fmt.day(t.due).replace(/^\w+day, /, '')) : ''}</span></div>)}</div>}
          </Card>
          <Card title="Calendar" actions={<Link href="/calendar" className="small">Open calendar</Link>}>
            {!h.agenda.length ? <p className="muted">Nothing planned today or tomorrow.</p> : <div className="rows flush">{h.agenda.map((e: any) => { const d = localDate(e.start, app.fmt.opts.tz); return <Link key={`${e.module}${e.id}${e.start}`} href={`/m/${e.module}/${e.id}`}><span className="num small" style={{ width: 92, flex: 'none' }}><span className={d === today ? 'med' : 'muted'}>{d === today ? 'Today' : 'Tomorrow'}</span><br /><span className="muted">{e.allDay ? 'All day' : app.fmt.time(e.start)}</span></span>{e.module === 'calls' ? <Phone size={15} className="faint" /> : <Users size={15} className="faint" />}<span className="grow"><span className="med">{e.title}</span><span className="muted small" style={{ display: 'block' }}>{[e.related?.name, e.location].filter(Boolean).join(' · ')}</span></span></Link>; })}</div>}
          </Card>
        </div>
        <div className="col g16">
          {h.pipeline && <Card title="Your sales this month"><div className="row wrap g24 top"><div className="grow"><div className="muted small">Won</div><div className="kpi">{app.fmt.money(h.won.amount)}</div><div className="muted small">{plural(h.won.n, 'deal')}</div></div><div className="grow"><div className="muted small">Still open</div><div className="kpi">{app.fmt.money(h.pipeline.amount)}</div><div className="muted small">{plural(h.pipeline.n, 'deal')}</div></div></div>{h.target ? <div className="mt16"><div className="row between small mb8"><span className="muted">Target {app.fmt.money(h.target)}</span><span className="num med">{Math.round((h.won.amount / h.target) * 100)}%</span></div><div className="bar"><i style={{ width: `${Math.min(100, (h.won.amount / h.target) * 100)}%` }} /></div></div> : null}</Card>}
          {h.attention.length > 0 && <Card title="Worth a look"><div className="rows flush">{h.attention.map((a: any) => <Link key={a.id} href={`/m/${a.module}/${a.id}`}><CalendarClock size={16} className="faint" /><span className="grow"><span className="med">{a.name}</span><span className="muted small" style={{ display: 'block' }}>{a.reason}</span></span></Link>)}</div></Card>}
          <Feed />
        </div>
      </div>
    </div>
  );
}
function Feed() {
  const app = useApp(), { data } = useGet<any>('/feed', { key: ['home', 'feed'], stale: 15000 }), [n, setN] = useState(8);
  if (!data?.rows.length) return null;
  return <Card title="What the team did"><div className="rows flush">{data.rows.slice(0, n).map((r: any) => <div key={r.id} style={{ alignItems: 'flex-start' }}><Avatar name={r.by} /><span className="grow small"><b className="med">{r.by}</b> <span className="muted">{r.changes.length ? `changed ${r.changes[0].field.toLowerCase()} of` : actionWords(r.action).replace('this record', '').replace('this', '')}</span> <Link href={`/m/${r.module}/${r.recordId}`}>{r.name}</Link>{r.changes[0] && ['string', 'number'].includes(typeof r.changes[0].to) && <span className="muted"> to {r.changes[0].field === 'Owner' ? app.person(r.changes[0].to) : r.changes[0].field === 'Amount' ? app.fmt.money(r.changes[0].to) : r.changes[0].to}</span>}</span><span className="faint small nowrap">{app.fmt.ago(r.at)}</span></div>)}</div>{data.rows.length > n && <button className="link small" onClick={() => setN(n + 12)}>Show more</button>}</Card>;
}

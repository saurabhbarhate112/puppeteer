import { AlarmClock, ArrowRight, CalendarClock, Check as Tick, CheckCircle2, FileText, Hourglass, Mail, Phone, PhoneMissed, Plus, ThumbsUp, UserPlus, Users, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'wouter';
import { addDays } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { localDate, openForm, openMail, reboot, touched, useApp, useGet, useToday } from '../lib/app.tsx';
import { actionWords } from '../lib/words.ts';
import { Decision } from '../records/Steps.tsx';
import { Act, attempt, Avatar, Button, Card, cx, Loading, Menu, plural, toast, useTitle } from '../ui/kit.tsx';

const KIND: Record<string, any> = { task: CheckCircle2, deal: CalendarClock, lead: UserPlus, invoice: FileText };
const rings = (s: any) => s.kind !== 'task' || /^(call|phone|ring|telephone)\b/i.test(s.name), first = (n: string) => n.split(' ')[0];
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/** What to do for one thing in the queue, in words. */
function headline(s: any, today: string): string {
  const who = s.person ? first(s.person.name) : s.company || s.about?.name;
  if (s.kind === 'deal') return s.closes && s.closes < today ? `Ask ${who} for a new date` : `Get back to ${who}`;
  if (s.kind === 'lead') return `Say hello to ${s.person?.name ?? s.name}`;
  if (s.kind === 'invoice') return `Remind ${who} to pay ${s.number || 'the invoice'}`;
  return s.name;
}
function facts(s: any, today: string, app: ReturnType<typeof useApp>): [string, string][] {
  const out: [string, string][] = [], date = (d: string) => { const n = days(today, d); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n < 0 ? `${plural(-n, 'day')} late` : app.fmt.date(d); };
  if (s.kind === 'invoice' && s.due) out.push([date(s.due), 'since it should have been paid']);
  else if (s.closes) out.push([date(s.closes), s.closes < today ? 'past the expected closing date' : 'is the expected closing date']);
  else if (s.due) out.push([date(s.due), s.due < today ? 'past the due date' : 'is when this is due']);
  if (s.opens > 0) out.push([s.opens === 1 ? 'Once' : s.opens === 2 ? 'Twice' : `${s.opens} times`, 'your last email was opened']);
  if (s.amount) out.push([app.fmt.money(s.amount), s.kind === 'invoice' ? 'still to be paid' : s.chance != null ? `with a chance of ${Math.round(s.chance)}%` : 'is what this is worth']);
  if (out.length < 3 && s.since) { const n = days(localDate(s.since, app.fmt.opts.tz), today); if (n > 0) out.push([plural(n, 'day'), s.kind === 'lead' ? 'waiting for a first reply' : 'since anything happened']); }
  if (out.length < 3 && s.source) out.push([s.source, 'is how they found you']);
  return out.slice(0, 3);
}

/** What needs you today, one thing at a time. */
export default function Home() {
  const app = useApp(), today = useToday(), { data: h, error, refetch } = useGet<any>('/home', { key: ['home'], stale: 15000 }), [gone, setGone] = useState<string[]>([]), [pick, setPick] = useState<string | null>(null), [all, setAll] = useState(false);
  useTitle('Home');
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: app.fmt.opts.tz }).format(new Date())), hello = `${hour < 5 ? 'Good evening' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}, ${first(app.user.name)}`;
  // Fresh data knows best what is left.
  useEffect(() => { setGone([]); }, [h]);
  if (!h) return <div className="page mid"><h1 className="hello mb16">{hello}</h1><Loading error={error} rows={7} retry={refetch} /></div>;
  const items = h.queue.items.filter((s: any) => !gone.includes(s.key)) as any[], now = items.find((s) => s.key === pick) ?? items[0], rest = items.filter((s) => s !== now);
  const total = h.queue.total - gone.length, done = h.queue.done + gone.length, sum = done + total, more = total - items.length;
  const steps = h.steps && !app.user.prefs.stepsDone ? [['Add your contacts or leads', h.steps.contacts, '/m/leads/import', 'Import a spreadsheet or type them in'], ['Create your first deal', h.steps.deal, '/m/deals', 'See what you are about to win'], ['Connect your email', h.steps.email, '/settings/mailboxes', 'Send and receive from here'], ['Invite your team', h.steps.team, '/settings/people', 'Give everyone their own sign-in'], ['Add your logo', h.steps.logo, '/settings/company', 'For quotes and invoices']] as [string, boolean, string, string][] : null;
  const left = steps?.filter((s) => !s[1]).length ?? 0, coming = h.tasks.filter((t: any) => !t.due || t.due > today);
  const setup = steps && left > 0 && <section className={cx('card', now ? 'mt24' : 'mb16')}><div className="card-head"><h2 className="grow">Get set up</h2><span className="muted small num">{steps.length - left} of {steps.length} done</span><Button size="s" kind="ghost" aria-label="Hide this list" icon={<X size={15} />} onClick={() => attempt(async () => { await api.patch('/me/prefs', { stepsDone: true }); await reboot(); })} /></div><div className="card-body tiles" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>{steps.map(([t, ok, to, sub]) => ok ? <div key={t} className="tile" style={{ opacity: .6 }}><CheckCircle2 size={17} /><span className="med" style={{ textDecoration: 'line-through' }}>{t}</span></div> : <Link key={t} href={to} className="tile"><span style={{ width: 17, height: 17, borderRadius: '50%', border: '1.5px solid var(--line-2)', flex: 'none', marginTop: 2 }} /><span><span className="med">{t}</span><p>{sub}</p></span></Link>)}</div></section>;
  return (
    <div className="page mid home">
      <div className="page-head home-head"><h1 className="hello grow">{hello}</h1>
        {sum > 0 && <div className="done-bar"><div aria-hidden>{Array.from({ length: Math.min(sum, 10) }, (_, i) => { const d = Math.round((done / sum) * Math.min(sum, 10)); return <i key={i} className={cx(i < d ? 'ok' : i === d && !!now && 'cur')} />; })}</div><span>{done} of {sum} done today</span></div>}
      </div>
      {!now && setup}
      <div className="nx-row">
        {now ? <Now key={now.key} s={now} today={today} onGone={() => { setGone((g) => [...g, now.key]); setPick(null); }} onBack={() => setGone((g) => g.filter((k) => k !== now.key))} /> : <section className="nx rest" aria-label="Next up"><CheckCircle2 size={44} strokeWidth={1.6} /><h2>{done > 0 ? 'All done for today' : 'Nothing waiting for you'}</h2><p>{done > 0 ? `You finished ${plural(done, 'thing')}. Enjoy the quiet, or plan something for tomorrow.` : 'Tasks, quiet deals, new leads and late invoices show up here, one at a time.'}</p><div className="row wrap g8"><Button size="l" kind="primary" icon={<Plus size={17} />} onClick={() => openForm({ module: 'tasks', stay: true })}>Add a task</Button><Link className="btn l" href="/m/deals">Look at your deals</Link></div></section>}
        <div className="after">
          {(rest.length > 0 || coming.length > 0) && <section><div className="row between"><h2>{rest.length ? 'After this' : 'Coming up'}</h2><Link href="/m/tasks" className="small">All tasks</Link></div>
            {rest.length ? <ul>{rest.slice(0, all ? undefined : 4).map((s) => { const I = rings(s) && s.person?.phone ? Phone : KIND[s.kind] ?? Tick; return <li key={s.key}><button className="up" onClick={() => { setPick(s.key); document.querySelector('.nx')?.scrollIntoView({ block: 'nearest' }); }}><span className="ic"><I size={19} /></span><span className="grow"><b className="clip">{headline(s, today)}</b><span className={cx('clip', s.due && s.due < today && 'bad')}>{s.due && s.due < today && s.kind === 'task' ? `${plural(days(s.due, today), 'day')} late${s.company || s.about ? ', ' : ''}` : ''}{s.company || s.about?.name || ''}</span></span>{s.amount > 0 && <span className="num strong">{app.fmt.money(s.amount)}</span>}</button></li>; })}</ul>
              : <ul>{coming.slice(0, 4).map((t: any) => <li key={t.id}><Link href={`/m/tasks/${t.id}`} className="up"><span className="ic"><CheckCircle2 size={19} /></span><span className="grow"><b className="clip">{t.name}</b><span className="clip">{[t.due && app.fmt.day(t.due), t.related?.name].filter(Boolean).join(', ')}</span></span></Link></li>)}</ul>}
            {!all && rest.length > 4 ? <button className="link" onClick={() => setAll(true)}>Show {rest.length - 4} more</button> : more > 0 && rest.length > 0 && <Link href="/m/tasks">And {more} more in your tasks</Link>}
          </section>}
          <section><div className="row between"><h2>Calendar</h2><Link href="/calendar" className="small">Open calendar</Link></div>
            {!h.agenda.length ? <p className="muted">Nothing planned today or tomorrow.</p> : <div className="agenda">{h.agenda.slice(0, 4).map((e: any) => <Link key={`${e.module}${e.id}${e.start}`} href={`/m/${e.module}/${e.id}`}><span className="when num">{e.allDay ? 'All day' : app.fmt.time(e.start)}{localDate(e.start, app.fmt.opts.tz) !== today && <small>Tomorrow</small>}</span><span className="grow"><b>{e.title}</b><span>{[e.related?.name, e.location].filter(Boolean).join(', ')}</span></span>{e.module === 'calls' ? <Phone size={17} /> : <Users size={17} />}</Link>)}</div>}
          </section>
        </div>
      </div>
      {now && setup}
      {h.approvals.length > 0 && <Card title="Waiting for your approval" className="mt16"><div className="rows flush">{h.approvals.map((a: any) => <div key={a.id} className="wrap"><span className="grow"><Link href={`/m/${a.module}/${a.recordId}`} className="med">{a.name}</Link><span className="muted small" style={{ display: 'block' }}>{app.mod(a.module)?.label}, asked by {a.requestedBy} {app.fmt.ago(a.at)}</span></span><Decision id={a.id} mine done={() => { touched(a.module, a.recordId); reboot(); }} /></div>)}</div></Card>}
      <div className="below">
        {h.pipeline && <Card title="Your sales this month"><div className="row wrap g24 top"><div className="grow"><div className="muted small">Won</div><div className="kpi">{app.fmt.money(h.won.amount)}</div><div className="muted small">{plural(h.won.n, 'deal')}</div></div><div className="grow"><div className="muted small">Still open</div><div className="kpi">{app.fmt.money(h.pipeline.amount)}</div><div className="muted small">{plural(h.pipeline.n, 'deal')}</div></div></div>{h.target ? <div className="mt16"><div className="row between small mb8"><span className="muted">Target {app.fmt.money(h.target)}</span><span className="num med">{Math.round((h.won.amount / h.target) * 100)}%</span></div><div className="bar"><i style={{ width: `${Math.min(100, (h.won.amount / h.target) * 100)}%` }} /></div></div> : null}</Card>}
        <Feed />
      </div>
    </div>
  );
}

/** The one thing to do now. */
function Now({ s, today, onGone, onBack }: { s: any; today: string; onGone: () => void; onBack: () => void }) {
  const app = useApp(), [, go] = useLocation(), [asked, setAsked] = useState(false), who = s.person, task = s.kind === 'task', name = who ? first(who.name) : '', shown = facts(s, today, app);
  const canTask = app.perms('tasks').create, canCall = app.perms('calls').create, call = !!who?.phone && rings(s), open = `/m/${s.about?.module ?? s.module}/${s.about?.id ?? s.id}`;
  const link = s.about ? { module: s.about.module, id: s.about.id } : null, contact = who?.module === 'contacts' ? who.id : null;
  const refresh = () => { touched('tasks', s.id); if (link) touched(link.module, link.id); };
  /** Takes it off today's list: the task gets a new date, or a new task is made. */
  const move = async (n: number) => {
    const due = addDays(today, n);
    if (task) { await api.patch(`/records/tasks/${s.id}`, { values: { due_date: due } }); return () => api.patch(`/records/tasks/${s.id}`, { values: { due_date: s.due } }); }
    const t = await api.post('/records/tasks', { values: { name: headline(s, today), due_date: due, related: link, contact_id: contact } }); return () => api.del(`/records/tasks/${t.id}`);
  };
  const act = (text: string, job: () => Promise<null | (() => Promise<any>)>) => attempt(async () => { const undo = await job(); onGone(); refresh(); toast(text, undo ? { action: { label: 'Undo', run: async () => { await undo(); onBack(); refresh(); } } } : undefined); });
  const later = (n: number, when: string) => act(`Moved to ${when}`, () => move(n));
  const finish = () => act('Done', async () => { await api.post(`/activities/tasks/${s.id}/complete`, { done: true }); return () => api.post(`/activities/tasks/${s.id}/complete`, { done: false }); });
  const spoke = (outcome: string, text: string, again: number) => act(text, async () => {
    if (canCall) await api.post('/records/calls', { values: { name: `Call with ${who.name}`, direction: 'Outgoing', status: 'Completed', outcome, start_at: new Date().toISOString(), related: link ?? { module: who.module, id: who.id }, contact_id: contact } });
    if (again) await move(again); else if (task) await api.post(`/activities/tasks/${s.id}/complete`, { done: true });
    return null;
  });
  const ring = async () => { if (app.can.sms) { await api.post(`/records/${who.module}/${who.id}/call`, {}); toast('Calling. Pick up your phone.'); } else location.href = `tel:${who.phone.replace(/[^\d+*#]/g, '')}`; setAsked(true); };
  const write = () => openMail({ module: s.about?.module ?? who.module, recordId: s.about?.id ?? who.id, name: s.about?.name ?? who.name, to: who.email || undefined, ...(s.kind === 'invoice' ? { attachPdf: true } : {}) });
  const big = (kind: 'primary' | undefined, icon: ReactNode, text: string, run: () => any) => <Act key={text} kind={kind} className="big" icon={icon} run={run}>{text}</Act>;
  const acts = [call && ['phone', <Phone size={21} />, `Call ${name}`, ring], task && !(call && canCall && canTask) && ['tick', <Tick size={21} />, 'Mark as done', finish], who?.email && ['mail', <Mail size={20} />, call ? 'Write instead' : `Write to ${name}`, write]].filter(Boolean) as [string, ReactNode, string, () => any][];
  if (!acts.length) acts.push(['open', <ArrowRight size={20} />, 'Open it', () => go(open)]);
    return (
    <section className="nx" aria-label="Next up">
      <div><div className="who"><span className={cx('face', `f${(s.id % 4) + 1}`)} aria-hidden>{who ? who.name.split(/\s+/).map((x: string) => x[0]).slice(0, 2).join('') : <Tick size={34} />}</span><h2>{headline(s, today)}</h2></div>
      {(who || s.about || s.company) && <p className="sub">{who && <Link href={`/m/${who.module}/${who.id}`}>{who.name}</Link>}{who && (s.title || s.company) && `, ${[s.title, s.company].filter(Boolean).join(' at ')}`}{!who && s.company}{s.about && s.about.id !== who?.id && <>{who || s.company ? '. ' : ''}{app.mod(s.about.module)?.label}: <Link href={open}>{s.about.name}</Link></>}</p>}</div>
      {shown.length > 0 && <div className="why">{shown.map(([a, b]) => <div key={b}><b className="num">{a}</b>{b}</div>)}</div>}
      {s.last && <blockquote><b>{s.last.what === 'call' ? 'Last call' : 'Last note'}, {app.fmt.ago(s.last.at)}:</b> {s.last.text}</blockquote>}
      <div className="acts">{acts.map(([k, icon, text, run], i) => <span key={k}>{big(i === 0 ? 'primary' : undefined, icon, text, run)}</span>)}
        {(task || canTask) && <Menu label="Later" align="start" items={[{ label: 'Tomorrow', onClick: () => later(1, 'tomorrow') }, { label: 'In 3 days', onClick: () => later(3, app.fmt.day(addDays(today, 3))) }, { label: 'Next week', onClick: () => later(7, app.fmt.day(addDays(today, 7))) }, { label: 'In a month', onClick: () => later(30, app.fmt.date(addDays(today, 30))) }]} button={(p) => <Button className="big" icon={<AlarmClock size={20} />} {...p}>Later</Button>} />}
      </div>
      {who && canCall && canTask && <div className={cx('spoke', asked && 'ask')} role="group" aria-label="How did it go?"><span>{asked ? `How did it go with ${name}?` : `Already spoke to ${name}?`}</span>
        <Act icon={<ThumbsUp size={16} />} run={() => spoke('Interested', 'Good. The call is saved.', 0)}>It went well</Act>
        <Act icon={<Hourglass size={16} />} run={() => spoke('Call back', 'Saved. It comes back in 3 days.', 3)}>Needs time</Act>
        <Act icon={<PhoneMissed size={16} />} run={() => spoke('No answer', 'Saved. Try again tomorrow.', 1)}>No answer</Act>
      </div>}
    </section>
  );
}
function Feed() {
  const app = useApp(), { data } = useGet<any>('/feed', { key: ['home', 'feed'], stale: 15000 }), [n, setN] = useState(6);
  if (!data?.rows.length) return null;
  return <Card title="What the team did"><div className="rows flush">{data.rows.slice(0, n).map((r: any) => <div key={r.id} style={{ alignItems: 'flex-start' }}><Avatar name={r.by} /><span className="grow small"><b className="med">{r.by}</b> <span className="muted">{r.changes.length ? `changed ${r.changes[0].field.toLowerCase()} of` : actionWords(r.action).replace('this record', '').replace('this', '')}</span> <Link href={`/m/${r.module}/${r.recordId}`}>{r.name}</Link>{r.changes[0] && ['string', 'number'].includes(typeof r.changes[0].to) && <span className="muted"> to {r.changes[0].field === 'Owner' ? app.person(r.changes[0].to) : r.changes[0].field === 'Amount' ? app.fmt.money(r.changes[0].to) : r.changes[0].to}</span>}</span><span className="faint small nowrap">{app.fmt.ago(r.at)}</span></div>)}</div>{data.rows.length > n && <button className="link small" onClick={() => setN(n + 12)}>Show more</button>}</Card>;
}

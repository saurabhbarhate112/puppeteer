import { AlarmClock, BarChart3, Bell, Calendar, CheckCheck, ChevronDown, FolderOpen, Gauge, HelpCircle, Home, Keyboard, Laptop, LogOut, Mail, Menu as MenuIcon, Moon, PanelLeft, Plus, Search, Settings, ShieldCheck, Sun, TrendingUp, UserRound } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import { api } from '../lib/api.ts';
import { closeForm, forms, mails, openForm, reboot, useApp, useGet } from '../lib/app.tsx';
import { arrived, progress, useLive } from '../lib/live.ts';
import { saved } from '../lib/store.ts';
import { setTheme, theme } from '../lib/theme.ts';
import { Guard } from '../main.tsx';
import { Icon } from '../ui/icons.tsx';
import { attempt, Avatar, Button, cx, Dialog, Empty, Menu, Pop, Skeleton, toast, type MenuItem } from '../ui/kit.tsx';
import { LostReason } from '../records/Lost.tsx';
import { signOut } from './Auth.tsx';
import { Find, finder } from './Find.tsx';

const RecordForm = lazy(() => import('../records/RecordForm.tsx'));
const Compose = lazy(() => import('../records/Compose.tsx'));
const HomePage = lazy(() => import('../pages/Home.tsx'));
const ListPage = lazy(() => import('../records/ListPage.tsx'));
const RecordPage = lazy(() => import('../records/RecordPage.tsx'));
const CalendarPage = lazy(() => import('../pages/Calendar.tsx'));
const MailPage = lazy(() => import('../pages/Mail.tsx'));
const MailingsPage = lazy(() => import('../pages/Mailings.tsx'));
const ReportsPage = lazy(() => import('../pages/Reports.tsx'));
const ReportPage = lazy(() => import('../pages/ReportBuilder.tsx'));
const DashPage = lazy(() => import('../pages/Dashboards.tsx'));
const ForecastPage = lazy(() => import('../pages/Forecast.tsx'));
const ApprovalsPage = lazy(() => import('../pages/Approvals.tsx'));
const LibraryPage = lazy(() => import('../pages/Library.tsx'));
const ImportPage = lazy(() => import('../pages/Import.tsx'));
const DuplicatesPage = lazy(() => import('../pages/Duplicates.tsx'));
const WebTab = lazy(() => import('../pages/WebTab.tsx'));
const HelpPage = lazy(() => import('../pages/Help.tsx'));
const SettingsPage = lazy(() => import('../settings/Settings.tsx'));
const MicrosoftReturn = lazy(() => import('../settings/You.tsx').then((m) => ({ default: m.MicrosoftReturn })));

const slim = saved('slim', false), folded = saved<string[]>('folded', ['Activities', 'Marketing', 'Quotes & billing', 'Support', 'Insights', 'More']);
export const TOOLS = [['/home', 'Home', Home], ['/calendar', 'Calendar', Calendar], ['/mail', 'Email', Mail]] as const;

export default function Shell() {
  const app = useApp(), [path, go] = useLocation(), [open, setOpen] = useState(false), isSlim = slim.use(), list = forms.use(), mail = mails.use(), prog = progress.use(), [keys, setKeys] = useState(false);
  useLive(app.user.id);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { document.getElementById('main')?.focus({ preventScroll: true }); }, [path.split('/').slice(0, 3).join('/')]);
  useShortcuts(go, () => setKeys(true));
  useArrivals();
  return (
    <div className={cx('app', isSlim && 'slim', open && 'open')}>
      <a className="skip" href="#main">Skip to content</a>
      <Side />
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <header className="topbar">
          <Button kind="ghost" className="burger" aria-label="Menu" icon={<MenuIcon size={19} />} onClick={() => setOpen(!open)} />
          <div className="grow"><button className="find" onClick={() => finder.set(true)}><Search size={18} /><span className="clip">Find anyone or anything</span><kbd>{/Mac|iP/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd></button></div>
          <NewMenu />
          <Bells />
          <Me onKeys={() => setKeys(true)} />
        </header>
        {prog && <div className="banner" role="status"><span className="spin s" />{prog.label}: {prog.done.toLocaleString()} of {prog.total.toLocaleString()}<div className="bar grow" style={{ maxWidth: 260 }}><i style={{ width: `${(prog.done / Math.max(1, prog.total)) * 100}%` }} /></div></div>}
        <main id="main" tabIndex={-1} style={{ flex: 1, minWidth: 0 }}>
          <Guard reset={path}><Suspense fallback={<div className="page"><Skeleton rows={7} /></div>}>
            <Switch>
              <Route path="/"><HomePage /></Route>
              <Route path="/home"><HomePage /></Route>
              <Route path="/m/:module">{(p) => <ListPage key={p.module} module={p.module} />}</Route>
              <Route path="/m/:module/duplicates">{(p) => <DuplicatesPage module={p.module} />}</Route>
              <Route path="/m/:module/import">{(p) => <ImportPage module={p.module} />}</Route>
              <Route path="/m/:module/:id">{(p) => <RecordPage key={p.id} module={p.module} id={Number(p.id)} />}</Route>
              <Route path="/calendar"><CalendarPage /></Route>
              <Route path="/mail/:id?">{(p) => <MailPage id={p.id ? Number(p.id) : undefined} />}</Route>
              <Route path="/mailings/:id?">{(p) => <MailingsPage id={p.id} />}</Route>
              <Route path="/reports"><ReportsPage /></Route>
              <Route path="/reports/:id">{(p) => <ReportPage key={p.id} id={p.id} />}</Route>
              <Route path="/dashboards/:id?">{(p) => <DashPage id={p.id ? Number(p.id) : undefined} />}</Route>
              <Route path="/forecast"><ForecastPage /></Route>
              <Route path="/approvals"><ApprovalsPage /></Route>
              <Route path="/documents"><LibraryPage /></Route>
              <Route path="/tab/:id">{(p) => <WebTab id={Number(p.id)} />}</Route>
              <Route path="/help"><HelpPage /></Route>
              <Route path="/settings/*?"><SettingsPage /></Route>
              <Route path="/oauth/microsoft"><MicrosoftReturn /></Route>
              <Route><div className="page"><Empty title="There is nothing at this address" action={<Link className="btn primary" href="/">Go home</Link>}>The link may be old, or the page has moved.</Empty></div></Route>
            </Switch>
          </Suspense></Guard>
        </main>
      </div>
      <Find onKeys={() => setKeys(true)} />
      <Suspense>{list.map((r) => <RecordForm key={r.key} req={r} onClose={() => closeForm(r.key)} />)}{mail && <Compose key={mail.key} req={mail} onClose={() => mails.set(null)} />}</Suspense>
      <LostReason />
      {keys && <Shortcuts onClose={() => setKeys(false)} />}
    </div>
  );
}

function Side() {
  const app = useApp(), [path] = useLocation(), isSlim = slim.use(), shut = folded.use();
  const groups = [...new Set(app.modules.filter((m) => !m.hidden).map((m) => m.group))].filter((g) => g !== 'Insights');
  const item = (to: string, icon: ReactNode, label: string, badge?: number) => { const on = to === '/home' ? path === '/' || path === '/home' : path === to || path.startsWith(to + '/'); return <Link key={to} href={to} className={cx('nav', on && 'on')} aria-current={on ? 'page' : undefined} title={isSlim ? label : undefined}>{icon}<span className="clip">{label}</span>{!!badge && <span className="badge">{badge > 99 ? '99+' : badge}</span>}</Link>; };
  const group = (name: string, items: ReactNode[]) => { const all = items.filter(Boolean); return all.length > 0 && <div key={name}><button className="grp" aria-expanded={!shut.includes(name)} onClick={() => folded.set(shut.includes(name) ? shut.filter((x) => x !== name) : [...shut, name])}>{name}<ChevronDown size={13} /></button>{!shut.includes(name) || isSlim ? all : all.filter((x: any) => x?.props?.['aria-current'])}</div>; };
  const can = (m: string) => app.mod(m) && !app.mod(m)!.hidden;
  const section = (g: string) => group(g, [...app.modules.filter((m) => m.group === g && !m.hidden).map((m) => item(`/m/${m.key}`, <Icon name={m.icon} />, m.plural)), g === 'Marketing' && item('/mailings', <Mail size={19} strokeWidth={1.9} />, 'Mass email')]), nav = useRef<HTMLElement>(null);
  useEffect(() => { nav.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); }, [path]);
  return (
    <aside className="side">
      <div className="side-top"><img src={app.org.logo ? '/logo' : '/icon.svg'} alt="" /><span className="name clip">{app.org.company}</span></div>
      <nav aria-label="Main" ref={nav}>
        {TOOLS.map(([to, label, I]) => item(to, <I size={19} strokeWidth={1.9} aria-hidden />, label))}
        {app.approvals > 0 && item('/approvals', <ShieldCheck size={19} strokeWidth={1.9} />, 'Approvals', app.approvals)}
        {groups.slice(0, 2).map(section)}
        {group('Insights', [item('/dashboards', <Gauge size={19} strokeWidth={1.9} />, 'Dashboards'), item('/reports', <BarChart3 size={19} strokeWidth={1.9} />, 'Reports'), can('deals') && item('/forecast', <TrendingUp size={19} strokeWidth={1.9} />, 'Forecast')])}
        {groups.slice(2).map(section)}
        {group('More', [item('/documents', <FolderOpen size={19} strokeWidth={1.9} />, 'Documents'), !app.approvals && item('/approvals', <ShieldCheck size={19} strokeWidth={1.9} />, 'Approvals'), ...app.webTabs.map((t) => item(`/tab/${t.id}`, <Icon name={t.icon || 'globe'} />, t.name))])}
      </nav>
      <div className="side-foot">
        {item('/settings', <Settings size={19} strokeWidth={1.9} />, 'Settings')}
        <button className="nav hide-s" style={{ width: '100%' }} onClick={() => slim.set(!isSlim)} aria-label={isSlim ? 'Expand menu' : 'Collapse menu'} title={isSlim ? 'Expand menu' : undefined}><PanelLeft size={19} strokeWidth={1.9} /><span>Collapse</span></button>
      </div>
    </aside>
  );
}
function NewMenu() {
  const app = useApp();
  const mods = app.modules.filter((m) => m.perms?.create && !m.hidden);
  const order = ['leads', 'contacts', 'accounts', 'deals', 'tasks', 'meetings', 'calls'];
  const first = order.map((k) => mods.find((m) => m.key === k)).filter(Boolean) as typeof mods, rest = mods.filter((m) => !order.includes(m.key));
  const one = (m: (typeof mods)[number]): MenuItem => ({ label: m.label, icon: <Icon name={m.icon} size={16} />, onClick: () => openForm({ module: m.key }) });
  if (!mods.length) return null;
  return <Menu label="Create" items={[...first.map(one), rest.length > 0 && first.length > 0 && { sep: true }, ...rest.map(one)]} button={(p) => <Button kind="primary" icon={<Plus size={16} />} aria-label="New" {...p}><span className="lbl">New</span></Button>} />;
}
function Me({ onKeys }: { onKeys: () => void }) {
  const app = useApp(), t = theme.use();
  return <Menu label="Your account" button={(p) => <button {...p} aria-label="Your account" style={{ borderRadius: '50%' }}><Avatar name={app.user.name} /></button>} items={[
    { head: app.user.email }, { label: 'Your profile', icon: <UserRound size={16} />, to: '/settings/profile' },
    { label: app.user.available ? 'Set yourself as away' : 'You are away. Come back', icon: <AlarmClock size={16} />, onClick: async () => { await api.patch('/me', { available: !app.user.available }); await reboot(); toast(app.user.available ? 'You are away: new leads go to your colleagues' : 'Welcome back'); } },
    { sep: true }, { head: 'Theme' }, { label: 'Same as my computer', icon: <Laptop size={16} />, on: t === 'system', onClick: () => setTheme('system') }, { label: 'Light', icon: <Sun size={16} />, on: t === 'light', onClick: () => setTheme('light') }, { label: 'Dark', icon: <Moon size={16} />, on: t === 'dark', onClick: () => setTheme('dark') },
    { sep: true }, { label: 'Help', icon: <HelpCircle size={16} />, to: '/help' }, { label: 'Keyboard shortcuts', icon: <Keyboard size={16} />, hint: '?', onClick: onKeys }, { label: 'Sign out', icon: <LogOut size={16} />, onClick: signOut },
  ]} />;
}

/* ---------- notifications ---------- */
export const noteLink = (n: any) => (n.module === 'approvals' ? '/approvals' : n.module === 'imports' ? `/settings/imports/${n.record_id}` : n.module === 'emails' ? `/mail/${n.record_id}` : n.module && n.record_id ? `/m/${n.module}/${n.record_id}` : n.type === 'approval' ? '/approvals' : null);
function Bells() {
  const app = useApp();
  return <Pop align="end" width={380} label="Notifications" button={(p) => <Button kind="ghost" {...p} aria-label={app.unread ? `Notifications, ${app.unread} new` : 'Notifications'} className="bell" icon={<span style={{ position: 'relative' }}><Bell size={18} />{app.unread > 0 && <span className="badge" style={{ position: 'absolute', left: 8, top: -8, transform: 'scale(.85)' }}>{app.unread > 99 ? '99+' : app.unread}</span>}</span>} />}>{(close) => <NoteList close={close} />}</Pop>;
}
function NoteList({ close }: { close: () => void }) {
  const app = useApp(), [, go] = useLocation(), { data } = useGet<any[]>('/notifications', { key: ['notifications'], stale: 0 });
  const read = (ids?: number[]) => attempt(async () => { await api.post('/notifications/read', ids ? { ids } : {}); await reboot(); });
  return (
    <div>
      <div className="row" style={{ padding: '10px 14px', borderBottom: '1px solid var(--line)', position: 'sticky', top: 0, background: 'var(--surface)' }}><h2 className="grow">Notifications</h2>{app.unread > 0 && <Button size="s" kind="ghost" icon={<CheckCheck size={14} />} onClick={() => read()}>Mark all read</Button>}<Link className="btn ghost s icon" href="/settings/notifications" aria-label="Choose notifications" onClick={close}><Settings size={15} /></Link></div>
      {!data ? <Skeleton rows={4} /> : !data.length ? <Empty icon={<Bell size={24} />} title="All quiet">Assignments, reminders and mentions show up here.</Empty> : <div className="rows">{data.map((n) => { const to = noteLink(n); return <button key={n.id} onClick={() => { if (!n.read) read([n.id]); close(); if (to) go(to); }} style={{ alignItems: 'flex-start' }}><span className="dot" style={{ marginTop: 6, background: n.read ? 'transparent' : 'var(--accent-text)' }} /><span className="grow"><span className={n.read ? '' : 'med'} style={{ display: 'block' }}>{n.title}</span>{n.body && <span className="muted small clip" style={{ display: 'block' }}>{n.body}</span>}<span className="faint small">{app.fmt.ago(n.at)}</span></span></button>; })}</div>}
    </div>
  );
}
function useArrivals() {
  const [, go] = useLocation();
  const n = arrived.use();
  useEffect(() => {
    if (!n) return;
    arrived.set(null);
    const to = noteLink(n);
    toast(n.title, to ? { action: { label: 'Open', run: () => go(to) } } : {});
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') { const x = new Notification(n.title, { body: n.body, icon: '/icon.svg', tag: String(n.id) }); x.onclick = () => { window.focus(); if (to) go(to); }; }
  }, [n]);
}

/* ---------- keyboard ---------- */
const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement; return t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName); };
function useShortcuts(go: (p: string) => void, help: () => void) {
  const app = useApp();
  useEffect(() => {
    let first = '', timer: any;
    const down = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); finder.set(true); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e) || document.querySelector('dialog[open], .pop')) return;
      const k = e.key.toLowerCase();
      const made = (m: string) => { if (app.perms(m).create) { e.preventDefault(); openForm({ module: m }); } };
      if (first === 'g') { const to = ({ h: '/home', l: '/m/leads', c: '/m/contacts', a: '/m/accounts', d: '/m/deals', t: '/m/tasks', k: '/calendar', e: '/mail', r: '/reports', b: '/dashboards', s: '/settings' } as any)[k]; first = ''; if (to) { e.preventDefault(); go(to); } return; }
      if (first === 'n') { const m = ({ l: 'leads', c: 'contacts', a: 'accounts', d: 'deals', t: 'tasks', m: 'meetings', p: 'calls' } as any)[k]; first = ''; if (m) made(m); return; }
      if (k === 'g' || k === 'n') { first = k; clearTimeout(timer); timer = setTimeout(() => { first = ''; }, 1200); return; }
      if (k === '/') { e.preventDefault(); finder.set(true); } else if (k === '?') help();
    };
    addEventListener('keydown', down);
    return () => { removeEventListener('keydown', down); clearTimeout(timer); };
  }, [app, go]);
}
export const KEYS = [['Search and jump', 'Ctrl K  or  /'], ['Go to home, leads, contacts, companies', 'G then H, L, C, A'], ['Go to deals, tasks, calendar, email', 'G then D, T, K, E'], ['Go to reports, dashboards, settings', 'G then R, B, S'], ['New lead, contact, company, deal', 'N then L, C, A, D'], ['New task, meeting, phone call', 'N then T, M, P'], ['On a record: edit', 'E'], ['On a record: previous / next', 'K / J'], ['Save a form', 'Ctrl Enter'], ['Close a window', 'Esc'], ['Show this list', '?']];
const Shortcuts = ({ onClose }: { onClose: () => void }) => <Dialog title="Keyboard shortcuts" wide="s" onClose={onClose}><dl className="col g12">{KEYS.map(([a, b]) => <div key={a} className="row between"><dt className="muted">{a}</dt><dd className="nowrap"><kbd>{b}</kbd></dd></div>)}</dl></Dialog>;


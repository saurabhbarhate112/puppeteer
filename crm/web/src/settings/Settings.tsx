import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react';
import { Link, Redirect, useLocation, useParams } from 'wouter';
import { useApp } from '../lib/app.tsx';
import { cx, Empty, SearchBox, Select, Skeleton, useTitle } from '../ui/kit.tsx';
import { SECTIONS } from './sections.ts';

const from = (load: () => Promise<any>, name: string) => lazy(async () => ({ default: (await load())[name] as ComponentType<{ rest?: string }> }));
const you = () => import('./You.tsx'), company = () => import('./Company.tsx'), team = () => import('./Team.tsx'), shape = () => import('./Shape.tsx'), auto = () => import('./Automation.tsx'), cust = () => import('./Customers.tsx'), sys = () => import('./System.tsx');
const PAGES: Record<string, ComponentType<{ rest?: string }>> = {
  profile: from(you, 'Profile'), security: from(you, 'Security'), notifications: from(you, 'Notifications'), mailboxes: from(you, 'Mailboxes'), keys: from(you, 'Keys'),
  company: from(company, 'Company'), currencies: from(company, 'Currencies'), documents: from(company, 'Documents'), portal: from(company, 'PortalSettings'), integrations: from(company, 'Integrations'),
  people: from(team, 'People'), profiles: from(team, 'Profiles'), roles: from(team, 'Roles'), sharing: from(team, 'Sharing'), territories: from(team, 'Territories'),
  modules: from(shape, 'Modules'), pipelines: from(shape, 'Pipelines'), lists: from(shape, 'Lists'), tabs: from(shape, 'Tabs'),
  workflows: from(auto, 'Workflows'), cadences: from(auto, 'Cadences'), assignment: from(auto, 'Assignment'), scoring: from(auto, 'Scoring'), blueprints: from(auto, 'Blueprints'), approvals: from(auto, 'ApprovalRules'), buttons: from(auto, 'Buttons'), activity: from(auto, 'Activity'),
  templates: from(cust, 'Templates'), webforms: from(cust, 'WebForms'), booking: from(cust, 'Booking'), unsubscribes: from(cust, 'Unsubscribes'),
  imports: from(sys, 'Imports'), bin: from(sys, 'Bin'), backups: from(sys, 'Backups'), policy: from(sys, 'Policy'), audit: from(sys, 'Audit'), system: from(sys, 'System'),
};
export default function Settings() {
  const app = useApp(), [, go] = useLocation(), path = (useParams() as any)['*'] ?? '', [key, ...rest] = path.split('/'), [q, setQ] = useState('');
  const mine = SECTIONS.filter((s) => !s.admin || app.admin(s.admin)), s = mine.find((x) => x.key === key), found = q ? mine.filter((x) => `${x.label} ${x.words ?? ''} ${x.help}`.toLowerCase().includes(q.toLowerCase())) : mine, groups = [...new Set(found.map((x) => x.group))];
  useTitle('Settings');
  const nav = useRef<HTMLElement>(null);
  useEffect(() => { const n = nav.current, on = n?.querySelector<HTMLElement>('.on'); if (n && on && (on.offsetTop < n.scrollTop || on.offsetTop + on.offsetHeight > n.scrollTop + n.clientHeight)) n.scrollTop = on.offsetTop - n.clientHeight / 2; }, [key]);
  if (!key && innerWidth > 760) return <Redirect to="/settings/profile" replace />;
  const View = s && PAGES[s.key], wide = ['modules', 'blueprints', 'audit'].includes(key);
  return (
    <div className="page">
      <div className={cx('sets', key && 'inner')} style={{ maxWidth: wide ? undefined : 1080, margin: '0 auto' }}>
        <nav aria-label="Settings" ref={nav}><div style={{ padding: '0 0 6px' }}><SearchBox small value={q} onChange={setQ} placeholder="Find a setting" delay={0} /></div>{groups.map((g) => <div key={g}><div className="grp">{g}</div>{found.filter((x) => x.group === g).map((x) => <Link key={x.key} href={`/settings/${x.key}`} className={cx(x.key === key && 'on')} aria-current={x.key === key ? 'page' : undefined} title={x.help}>{x.label}</Link>)}</div>)}{!found.length && <p className="muted small" style={{ padding: 8 }}>Nothing by that name</p>}</nav>
        <div style={{ minWidth: 0 }}>
          {key && <div className="only-s mb12"><Select aria-label="Settings page" value={key} onChange={(k) => go(`/settings/${k}`)} options={mine.map((x) => ({ value: x.key, label: x.label, group: x.group }))} /></div>}
          {!key ? null : View ? <Suspense key={key} fallback={<Skeleton rows={7} />}><View rest={rest.join('/')} /></Suspense> : <div className="card"><Empty title="This page is not available to you">{SECTIONS.some((x) => x.key === key) ? 'It needs administration rights. Ask your administrator.' : 'It may have moved. Choose one from the menu.'}</Empty></div>}
        </div>
      </div>
    </div>
  );
}

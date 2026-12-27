import { ArrowRight, Clock, Plus, Search } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { api, qs } from '../lib/api.ts';
import { openForm, useApp, useGet } from '../lib/app.tsx';
import { store } from '../lib/store.ts';
import { Icon } from '../ui/icons.tsx';
import { cx, Dialog, useDebounced } from '../ui/kit.tsx';
import { SECTIONS } from '../settings/sections.ts';

export const finder = store(false);
interface Hit { key: string; label: ReactNode; sub?: ReactNode; icon: ReactNode; run: () => void; group: string; all?: string }
/** One box for everything: records, pages, settings and “new …”. */
export function Find({ onKeys }: { onKeys: () => void }) { return finder.use() ? <Box onKeys={onKeys} /> : null; }
function Box({ onKeys }: { onKeys: () => void }) {
  const app = useApp(), [, go] = useLocation(), [q, setQ] = useState(''), d = useDebounced(q.trim(), 130), [cur, setCur] = useState(0), box = useRef<HTMLDivElement>(null), [only, setOnly] = useState('');
  const { data: recents } = useGet<any[]>('/recents', { key: ['recents'], stale: 0 });
  const { data, isFetching } = useQuery({ queryKey: ['search', d, only], queryFn: ({ signal }) => api.get<{ groups: any[] }>('/search' + qs({ q: d, module: only }), signal), enabled: d.length > 1, placeholderData: (w) => w, staleTime: 5000 });
  const close = () => finder.set(false), open = (to: string) => () => { close(); go(to); };
  const hits = useMemo<Hit[]>(() => {
    const out: Hit[] = [], n = q.trim().toLowerCase(), word = (s: string) => s.toLowerCase().split(/[\s&]+/).some((w) => w.startsWith(n)) || s.toLowerCase().includes(n);
    if (!n) for (const r of recents ?? []) out.push({ key: `r${r.id}`, label: r.name, sub: app.mod(r.module)?.label, icon: <Icon name={app.mod(r.module)?.icon ?? 'box'} />, run: open(`/m/${r.module}/${r.id}`), group: 'Recently viewed' });
    if (n.length > 1) for (const g of [...(data?.groups ?? [])].sort((a, b) => app.modules.findIndex((m) => m.key === a.module) - app.modules.findIndex((m) => m.key === b.module))) { const m = app.mod(g.module); if (m) for (const r of g.rows) out.push({ key: `s${r.id}`, label: r.name, sub: describe(app, g.module, r), icon: <Icon name={m.icon} />, run: open(`/m/${g.module}/${r.id}`), group: m.plural, all: g.total > g.rows.length ? g.module : undefined }); }
    const pages: [string, string, ReactNode][] = [...app.modules.filter((m) => !m.hidden).map((m): [string, string, ReactNode] => [m.plural, `/m/${m.key}`, <Icon key={m.key} name={m.icon} />]), ...[['Home', '/home'], ['Calendar', '/calendar'], ['Email', '/mail'], ['Mass email', '/mailings'], ['Dashboards', '/dashboards'], ['Reports', '/reports'], ['Forecast', '/forecast'], ['Documents', '/documents'], ['Approvals', '/approvals'], ['Help', '/help']].map(([a, b]): [string, string, ReactNode] => [a, b, <ArrowRight key={b} size={16} />])];
    if (n) for (const [label, to, icon] of pages) if (word(label)) out.push({ key: to, label, icon, run: open(to), group: 'Go to' });
    for (const m of app.modules) if (m.perms?.create && !m.hidden && (n ? word(m.label) || word('new ' + m.label) : ['leads', 'contacts', 'deals', 'tasks'].includes(m.key))) out.push({ key: `n${m.key}`, label: `New ${m.label.toLowerCase()}`, icon: <Plus size={16} />, run: () => { close(); openForm({ module: m.key }); }, group: 'Create' });
    if (n) for (const s of SECTIONS) if ((!s.admin || app.admin(s.admin)) && (word(s.label) || s.words?.split(' ').some((w) => w.startsWith(n)))) out.push({ key: `set-${s.key}`, label: s.label, sub: s.group, icon: <Icon name="wrench" />, run: open(`/settings/${s.key}`), group: 'Settings' });
    if (n && 'keyboard shortcuts'.includes(n)) out.push({ key: 'keys', label: 'Keyboard shortcuts', icon: <ArrowRight size={16} />, run: () => { close(); onKeys(); }, group: 'Go to' });
    return out;
  }, [q, data, recents, app]);
  useEffect(() => setCur(0), [q, data]);
  useEffect(() => { box.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  return (
    <Dialog label="Search" onClose={close} wide="m">
      <div style={{ margin: '0 -20px -20px' }} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setCur(Math.min(hits.length - 1, cur + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setCur(Math.max(0, cur - 1)); } else if (e.key === 'Enter' && hits[cur]) { e.preventDefault(); hits[cur].run(); } }}>
        <div className="row" style={{ padding: '10px 18px 12px', borderBottom: '1px solid var(--line)' }}><Search size={18} className="faint" /><input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setOnly(''); }} placeholder="Search names, emails, phone numbers, or type a page" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="find-hits" aria-activedescendant={hits[cur] ? `find-${cur}` : undefined} style={{ flex: 1, border: 0, outline: 0, background: 'none', fontSize: 16, height: 30 }} />{isFetching && <span className="spin s faint" />}</div>
        <div className="menu" id="find-hits" role="listbox" ref={box} style={{ height: 'min(56vh, 440px)', overflow: 'auto', padding: 8 }}>
          {hits.map((h, i) => <div key={h.key}>{h.group !== hits[i - 1]?.group && <div className="head">{h.group === 'Recently viewed' && <Clock size={12} style={{ display: 'inline', marginRight: 5, verticalAlign: -2 }} />}{h.group}</div>}<button type="button" role="option" aria-selected={i === cur} id={`find-${i}`} tabIndex={-1} className={cx('item', i === cur && 'cur')} onMouseMove={() => i !== cur && setCur(i)} onClick={h.run}>{h.icon}<span className="clip">{h.label}</span>{h.sub && <span className="faint small clip grow">{h.sub}</span>}</button>{h.all && hits[i + 1]?.group !== h.group && !only && <button className="link small" style={{ padding: '2px 35px 6px' }} onClick={() => setOnly(h.all!)}>Show more {h.group.toLowerCase()}</button>}</div>)}
          {!hits.length && <p className="muted center" style={{ padding: 30 }}>{isFetching ? 'Searching…' : q.trim().length > 1 ? `Nothing matches “${q.trim()}”` : 'Type at least two letters'}</p>}
        </div>
      </div>
    </Dialog>
  );
}
function describe(app: ReturnType<typeof useApp>, module: string, r: any): string {
  const f = app.fmt;
  return [r.number, r._refs?.account_id ?? r.company, r.title, r.email, r.phone ?? r.mobile, r.stage ?? r.status, r.amount || r.total ? f.money(r.amount ?? r.total, r.currency) : null, r.start_at ? f.dateTime(r.start_at) : r.due_date ? f.date(r.due_date) : null].filter(Boolean).slice(0, 3).join(' · ');
}

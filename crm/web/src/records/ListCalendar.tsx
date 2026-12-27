import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import { addDays, addMonths, periodStart } from '../../../shared/dates.ts';
import { localDate, openForm, useApp, useToday } from '../lib/app.tsx';
import { Button, cx, Loading } from '../ui/kit.tsx';
import { useRows } from './ListPage.tsx';
import { optionColor } from './values.tsx';

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const monthName = (d: string) => new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00Z'));
/** Records on a month, by one of their dates. */
export default function ListCalendar({ module, query, field }: { module: string; query: any; field: string }) {
  const app = useApp(), today = useToday(), [m, setM] = useState(today.slice(0, 8) + '01'), ctx = { tz: 'UTC', weekStart: app.org.weekStart };
  const from = periodStart(m, 'week', ctx), weeks = Math.ceil((Date.parse(addMonths(m, 1)) - Date.parse(from)) / 864e5 / 7), to = addDays(from, weeks * 7 - 1);
  const f = app.field(module, field), color = module === 'deals' ? 'stage' : app.field(module, 'status') ? 'status' : null;
  const rule = { field, op: 'date_between', value: from, value2: to };
  const { data, error } = useRows(module, { ...query, columns: ['name', field, ...(color ? [color] : [])], filter: { logic: 'and', rules: [...(query.filter ? [query.filter] : []), rule] }, sort: [{ field, dir: 'asc' }], pageSize: 500 });
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(from, i)), by = new Map<string, any[]>();
  for (const r of data?.rows ?? []) { const d = f?.type === 'datetime' ? localDate(r[field], app.fmt.opts.tz) : r[field]; by.set(d, [...(by.get(d) ?? []), r]); }
  if (!data && error) return <Loading error={error} />;
  return (
    <div>
      <div className="row" style={{ padding: '10px 14px' }}><h2 className="grow">{monthName(m)}</h2><Button size="s" onClick={() => setM(today.slice(0, 8) + '01')}>Today</Button><Button size="s" kind="ghost" aria-label="Previous month" icon={<ChevronLeft size={16} />} onClick={() => setM(addMonths(m, -1))} /><Button size="s" kind="ghost" aria-label="Next month" icon={<ChevronRight size={16} />} onClick={() => setM(addMonths(m, 1))} /></div>
      <div className="cal-m">{days.slice(0, 7).map((d) => <div key={d} className="dow">{DOW[new Date(d + 'T00:00Z').getUTCDay()]}</div>)}{days.map((d) => { const l = by.get(d) ?? []; return <div key={d} className={cx('cell', d.slice(0, 7) !== m.slice(0, 7) && 'off')} onDoubleClick={() => app.perms(module).create && openForm({ module, values: { [field]: f?.type === 'datetime' ? `${d}T09:00` : d } })}><span className={cx('dn', d === today && 'today')}>{Number(d.slice(8))}</span>{l.slice(0, 4).map((r) => <Link key={r.id} href={`/m/${module}/${r.id}`} className={`ev c-${(color && optionColor(app, app.field(module, color)!, r[color])) || 'blue'}`} title={r.name}><span className="clip">{r.name}</span></Link>)}{l.length > 4 && <span className="faint small" style={{ paddingLeft: 6 }}>{l.length - 4} more</span>}</div>; })}</div>
      {data?.hasMore && <p className="muted small" style={{ padding: 12 }}>Only the first 500 are shown. Add a filter to narrow it down.</p>}
    </div>
  );
}

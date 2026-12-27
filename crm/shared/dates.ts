/** Small, dependency-free time-zone-aware date maths. Dates are 'YYYY-MM-DD'; date-times are ISO UTC strings. */

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      f = fmt('UTC');
    }
    fmtCache.set(tz, f);
  }
  return f;
}

export interface Parts { y: number; m: number; d: number; h: number; mi: number; s: number }
export function partsIn(date: Date, tz: string): Parts {
  const p: any = {};
  for (const x of fmt(tz).formatToParts(date)) p[x.type] = Number(x.value);
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}
export function offsetMinutes(date: Date, tz: string): number {
  const p = partsIn(date, tz);
  return Math.round((Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000) / 60000);
}
const pad = (n: number, l = 2) => String(n).padStart(l, '0');

/** Local wall-clock time in a zone → UTC ISO string. */
export function zonedToUtc(date: string, time: string, tz: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = (time || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let off = offsetMinutes(new Date(guess), tz);
  let t = guess - off * 60000;
  const off2 = offsetMinutes(new Date(t), tz);
  if (off2 !== off) t = guess - off2 * 60000;
  return new Date(t).toISOString();
}
export function dateIn(date: Date | string, tz: string): string {
  const p = partsIn(typeof date === 'string' ? new Date(date) : date, tz);
  return `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`;
}
export function timeIn(date: Date | string, tz: string): string {
  const p = partsIn(typeof date === 'string' ? new Date(date) : date, tz);
  return `${pad(p.h)}:${pad(p.mi)}`;
}
export const today = (tz: string) => dateIn(new Date(), tz);

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
export function addMonths(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${pad(first.getUTCFullYear(), 4)}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(d, last))}`;
}
export const diffDays = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000);
export const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay();
export const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

export interface DateCtx { tz: string; weekStart?: number; fiscalStart?: number }

export const RELATIVE = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['tomorrow', 'Tomorrow'],
  ['this_week', 'This week'], ['last_week', 'Last week'], ['next_week', 'Next week'],
  ['this_month', 'This month'], ['last_month', 'Last month'], ['next_month', 'Next month'],
  ['this_quarter', 'This quarter'], ['last_quarter', 'Last quarter'], ['next_quarter', 'Next quarter'],
  ['this_year', 'This year'], ['last_year', 'Last year'], ['next_year', 'Next year'],
  ['overdue', 'Before today'], ['future', 'After today'],
] as const;

export function periodStart(date: string, unit: 'day' | 'week' | 'month' | 'quarter' | 'year', c: DateCtx): string {
  const [y, m] = date.split('-').map(Number);
  if (unit === 'day') return date;
  if (unit === 'week') return addDays(date, -((weekday(date) - (c.weekStart ?? 1) + 7) % 7));
  if (unit === 'month') return `${pad(y, 4)}-${pad(m)}-01`;
  const fs = c.fiscalStart ?? 1;
  const since = (m - fs + 12) % 12;
  const back = unit === 'quarter' ? since % 3 : since;
  return addMonths(`${pad(y, 4)}-${pad(m)}-01`, -back);
}
export function shiftPeriod(start: string, unit: 'day' | 'week' | 'month' | 'quarter' | 'year', n: number): string {
  if (unit === 'day') return addDays(start, n);
  if (unit === 'week') return addDays(start, 7 * n);
  return addMonths(start, n * (unit === 'month' ? 1 : unit === 'quarter' ? 3 : 12));
}

/** Half-open local-date range [from, to) for a relative period; null bound = unbounded. */
export function relativeRange(name: string, c: DateCtx, base = today(c.tz)): [string | null, string | null] {
  if (name === 'today') return [base, addDays(base, 1)];
  if (name === 'yesterday') return [addDays(base, -1), base];
  if (name === 'tomorrow') return [addDays(base, 1), addDays(base, 2)];
  if (name === 'overdue') return [null, base];
  if (name === 'future') return [addDays(base, 1), null];
  const m = /^(this|last|next)_(week|month|quarter|year)$/.exec(name);
  if (!m) return [base, addDays(base, 1)];
  const unit = m[2] as 'week';
  const s = periodStart(base, unit, c);
  const k = m[1] === 'this' ? 0 : m[1] === 'last' ? -1 : 1;
  return [shiftPeriod(s, unit, k), shiftPeriod(s, unit, k + 1)];
}

/** Resolve any date rule to a half-open range of local dates. */
export function dateRange(op: string, value: any, value2: any, c: DateCtx): [string | null, string | null] | null {
  const n = Math.max(0, Number(value) || 0);
  const base = today(c.tz);
  switch (op) {
    case 'on': return isDate(value) ? [value, addDays(value, 1)] : null;
    case 'before': return isDate(value) ? [null, value] : null;
    case 'after': return isDate(value) ? [addDays(value, 1), null] : null;
    case 'date_between': return isDate(value) && isDate(value2) ? [value, addDays(value2, 1)] : null;
    case 'relative': return relativeRange(String(value), c, base);
    case 'last_n': return [addDays(base, -n), addDays(base, 1)];
    case 'next_n': return [base, addDays(base, n + 1)];
    case 'older_n': return [null, addDays(base, -n)];
    case 'later_n': return [addDays(base, n + 1), null];
    default: return null;
  }
}

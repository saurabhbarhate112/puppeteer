/** One calendar across tasks, meetings and calls, plus a private feed for Google / Outlook / Apple Calendar. */
import { addDays, dateIn, zonedToUtc } from '../../shared/dates.ts';
import { db, now } from '../db/index.ts';
import { getField, table } from '../meta/service.ts';
import { can, ctxFor, visibility, type Ctx } from '../core/access.ts';
import { marks } from '../db/index.ts';
import { org } from '../core/settings.ts';
import { fold, icsFor, nextDate, nextTime } from './activities.ts';

export interface CalEvent { id: number; module: string; title: string; start: string; end: string | null; allDay: boolean; done: boolean; status: string; ownerId: number; related: { module: string; id: number; name: string } | null; location: string; repeat: string | null; virtual?: boolean; priority?: string }

export function events(ctx: Ctx, from: string, to: string, users: number[] | null, kinds: string[] = ['tasks', 'meetings', 'calls']): CalEvent[] {
  const out: CalEvent[] = [];
  const a = zonedToUtc(from, '00:00', ctx.tz), b = zonedToUtc(addDays(to, 1), '00:00', ctx.tz);
  const rel = (r: any) => (r.related_id ? { module: r.related_module, id: r.related_id, name: '' } : null);
  for (const m of ['tasks', 'meetings', 'calls']) {
    if (!kinds.includes(m) || !can(ctx, m, 'read')) continue;
    const v = visibility(ctx, m, 'read');
    const own = users?.length ? ` AND t.owner_id IN (${marks(users.length)})` : '';
    const args = [...v.params, ...(users?.length ? users : [])];
    const rep = getField(m, 'repeat') ? 'repeat' : 'NULL AS repeat';
    if (m === 'tasks') {
      const rows = db.all(`SELECT id, name, due_date, status, priority, owner_id, related_module, related_id, ${rep} FROM ${table(m)} t WHERE t.deleted_at IS NULL AND ${v.sql}${own} AND ((due_date >= ? AND due_date <= ?) OR (repeat IS NOT NULL AND repeat <> '' AND due_date < ?)) LIMIT 3000`, [...args, from, to, from]);
      for (const r of rows) {
        const e = (d: string, virtual = false): CalEvent => ({ id: r.id, module: m, title: r.name, start: d, end: null, allDay: true, done: r.status === 'Completed', status: r.status, ownerId: r.owner_id, related: rel(r), location: '', repeat: r.repeat || null, virtual, priority: r.priority });
        if (r.due_date >= from) out.push(e(r.due_date));
        if (r.repeat && r.status !== 'Completed') for (let d = nextDate(r.due_date, r.repeat), i = 0; d <= to && i < 400; d = nextDate(d, r.repeat), i++) if (d >= from) out.push(e(d, true));
      }
    } else {
      const end = m === 'meetings' ? 'end_at' : 'NULL';
      const rows = db.all(`SELECT id, name, start_at, ${end} AS end_at, status, owner_id, related_module, related_id, ${rep}, ${m === 'meetings' ? 'all_day, location' : '0 AS all_day, \'\' AS location, duration'} FROM ${table(m)} t WHERE t.deleted_at IS NULL AND ${v.sql}${own} AND ((start_at < ? AND COALESCE(${end}, start_at) >= ?)${m === 'meetings' ? " OR (repeat IS NOT NULL AND repeat <> '' AND start_at < ?)" : ''}) LIMIT 3000`, [...args, b, a, ...(m === 'meetings' ? [a] : [])]);
      for (const r of rows) {
        const finish = r.end_at ?? new Date(Date.parse(r.start_at) + (r.duration || 15) * 6e4).toISOString();
        const e = (s: string, f: string, virtual = false): CalEvent => ({ id: r.id, module: m, title: r.name, start: s, end: f, allDay: !!r.all_day, done: ['Held', 'Completed', 'Cancelled'].includes(r.status), status: r.status, ownerId: r.owner_id, related: rel(r), location: r.location ?? '', repeat: r.repeat || null, virtual });
        if (finish >= a) out.push(e(r.start_at, finish));
        if (r.repeat) { const len = Date.parse(finish) - Date.parse(r.start_at); for (let s = nextTime(r.start_at, r.repeat, ctx.tz), i = 0; s < b && i < 400; s = nextTime(s, r.repeat, ctx.tz), i++) if (s >= a) out.push(e(s, new Date(Date.parse(s) + len).toISOString(), true)); }
      }
    }
  }
  const byMod = new Map<string, Set<number>>();
  for (const e of out) if (e.related) { let s = byMod.get(e.related.module); if (!s) byMod.set(e.related.module, (s = new Set())); s.add(e.related.id); }
  for (const [m, ids] of byMod) {
    if (!can(ctx, m, 'read')) continue;
    const names = new Map(db.all(`SELECT id, name FROM ${table(m)} WHERE id IN (SELECT value FROM json_each(?))`, [JSON.stringify([...ids])]).map((r) => [r.id, r.name]));
    for (const e of out) if (e.related?.module === m) e.related.name = names.get(e.related.id) ?? '';
  }
  return out.sort((x, y) => x.start.localeCompare(y.start));
}

/** iCalendar feed of someone's own activities: 60 days back, a year ahead. */
export function icsFeed(token: string): string | null {
  const u = token.length > 20 ? db.get('SELECT id, name FROM users WHERE calendar_token = ? AND active = 1', [token]) : null;
  if (!u) return null;
  const ctx = ctxFor(u.id);
  const t = dateIn(new Date(), ctx.tz);
  const list = events(ctx, addDays(t, -60), addDays(t, 365), [u.id]);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hearth CRM//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${org().company} – ${u.name}`];
  const esc = (s: string) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  for (const e of list) {
    if (e.module === 'tasks') {
      lines.push('BEGIN:VEVENT', `UID:hearth-${e.id}-${e.start}@hearth`, `DTSTAMP:${now().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${e.start.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(e.start, 1).replace(/-/g, '')}`, `SUMMARY:${esc((e.done ? '✓ ' : '') + e.title)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT');
    } else {
      const block = icsFor({ id: `${e.id}-${e.start.slice(0, 10)}`, name: e.module === 'calls' ? `Call: ${e.title}` : e.title, start_at: e.start, end_at: e.end, location: e.location, status: e.status, description: e.related?.name ?? '' }).replace(/\r\n[ \t]/g, '').split('\r\n');
      lines.push(...block.slice(block.indexOf('BEGIN:VEVENT'), block.indexOf('END:VEVENT') + 1));
    }
  }
  lines.push('END:VCALENDAR');
  return fold(lines);
}

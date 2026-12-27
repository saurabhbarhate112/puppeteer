/** Tasks, meetings and calls: reminders, repeats, invitations and “last activity”. */
import { addDays, addMonths, dateIn, timeIn, zonedToUtc } from '../../shared/dates.ts';
import { db, now } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { systemCtx, usersById, type Ctx } from '../core/access.ts';
import { hooks } from '../core/hooks.ts';
import { escapeHtml, formatOptions } from '../core/merge.ts';
import { notify } from '../core/notify.ts';
import { createRecord, load, updateRecord } from '../core/records.ts';
import { isEmail } from '../core/values.ts';
import { org } from '../core/settings.ts';
import { dateTime } from '../../shared/format.ts';
import { stopCadences } from '../automation/cadences.ts';
import { touch } from '../automation/scoring.ts';
import { systemEmail, systemMailReady } from '../mail/send.ts';

export const ACTIVITIES = ['tasks', 'meetings', 'calls'];
const DONE: Record<string, string> = { tasks: 'Completed', meetings: 'Held', calls: 'Completed' };

/** Mark a record – and the company behind a contact – as recently worked on. */
export function markActive(module: string, id: number, at = now()): void {
  if (!hasModule(module)) return;
  db.run(`UPDATE ${table(module)} SET last_activity_at = MAX(COALESCE(last_activity_at, ''), ?) WHERE id = ?`, [at, id]);
  if (getField(module, 'account_id')) {
    const acc = db.value(`SELECT account_id FROM ${table(module)} WHERE id = ?`, [id]);
    if (acc) db.run('UPDATE m_accounts SET last_activity_at = MAX(COALESCE(last_activity_at, \'\'), ?) WHERE id = ?', [at, acc]);
  }
}
const subjects = (r: any): { module: string; id: number }[] => {
  const out: { module: string; id: number }[] = [];
  if (r.related?.id) out.push(r.related);
  if (r.contact_id && r.contact_id !== r.related?.id) out.push({ module: 'contacts', id: r.contact_id });
  return out;
};

export function nextDate(date: string, repeat: string): string {
  switch (repeat) {
    case 'Daily': return addDays(date, 1);
    case 'Weekly': return addDays(date, 7);
    case 'Every 2 weeks': return addDays(date, 14);
    case 'Monthly': return addMonths(date, 1);
    case 'Quarterly': return addMonths(date, 3);
    default: return addMonths(date, 12);
  }
}
/** Same wall-clock time on the next date, so repeats survive daylight-saving changes. */
export function nextTime(iso: string, repeat: string, tz: string): string { return zonedToUtc(nextDate(dateIn(iso, tz), repeat), timeIn(iso, tz), tz); }

function repeatActivity(module: string, rec: any): void {
  const ctx = systemCtx(rec.owner_id);
  const tz = usersById().get(rec.owner_id)?.timezone || org().timezone;
  const copy: any = {};
  for (const fd of getModule(module).fields) if (!fd.readonly && !['status', 'outcome', 'duration', 'recording_url'].includes(fd.key)) copy[fd.key] = rec[fd.key];
  if (module === 'tasks') { copy.due_date = nextDate(rec.due_date ?? dateIn(new Date(), tz), rec.repeat); if (rec.remind_at) copy.remind_at = nextTime(rec.remind_at, rec.repeat, tz); } else {
    copy.start_at = nextTime(rec.start_at, rec.repeat, tz);
    if (rec.end_at) copy.end_at = new Date(Date.parse(copy.start_at) + Date.parse(rec.end_at) - Date.parse(rec.start_at)).toISOString();
    if (rec.remind_at) copy.remind_at = new Date(Date.parse(copy.start_at) - (Date.parse(rec.start_at) - Date.parse(rec.remind_at))).toISOString();
  }
  // The newest copy carries the series forward.
  db.run(`UPDATE ${table(module)} SET repeat = NULL WHERE id = ?`, [rec.id]);
  createRecord(ctx, module, copy, { loose: true });
}

export function icsFor(rec: any, method: 'REQUEST' | 'PUBLISH' = 'PUBLISH', organizer?: { name: string; email: string }, attendees: string[] = []): string {
  const t = (s: string) => s.replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = (s: string) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Hearth CRM//EN', `METHOD:${method}`, ...eventLines(rec, organizer, attendees), 'END:VCALENDAR'];
  function eventLines(r: any, o?: { name: string; email: string }, at: string[] = []): string[] {
    return ['BEGIN:VEVENT', `UID:hearth-${r.id}@${(org().email || 'hearth.local').split('@').pop()}`, `DTSTAMP:${t(r.modified_at ?? now())}`, `SEQUENCE:${Math.floor(Date.parse(r.modified_at ?? now()) / 1000) % 1e8}`, `DTSTART:${t(r.start_at)}`, `DTEND:${t(r.end_at ?? r.start_at)}`, `SUMMARY:${esc(r.name)}`,
      ...(r.location || r.meeting_url ? [`LOCATION:${esc(r.location || r.meeting_url)}`] : []), ...(r.description ? [`DESCRIPTION:${esc(r.description)}`] : []), ...(r.meeting_url ? [`URL:${r.meeting_url}`] : []), ...(r.status === 'Cancelled' ? ['STATUS:CANCELLED'] : []),
      ...(o ? [`ORGANIZER;CN="${o.name.replace(/"/g, '')}":mailto:${o.email}`] : []), ...at.map((a) => `ATTENDEE;ROLE=REQ-PARTICIPANT;RSVP=TRUE:mailto:${a}`), 'END:VEVENT'];
  }
  return fold(lines);
}
/** RFC 5545 line folding at 75 octets. */
export function fold(lines: string[]): string {
  return lines.flatMap((l) => { const out: string[] = []; let cur = ''; for (const ch of l) { if (Buffer.byteLength(cur + ch) > (out.length ? 74 : 75)) { out.push(cur); cur = ''; } cur += ch; } out.push(cur); return out.map((x, i) => (i ? ' ' + x : x)); }).join('\r\n') + '\r\n';
}

export function registerActivities(): void {
  hooks.afterSave.push((ctx, e) => {
    if (!ACTIVITIES.includes(e.module)) return;
    const r = e.rec;
    const closed = r.status === DONE[e.module] || r.status === 'Cancelled' || r.status === 'No show';
    if (e.kind === 'create' || e.changed.some((k) => ['remind_at', 'status', 'owner_id'].includes(k))) {
      db.run('DELETE FROM reminders WHERE record_id = ? AND sent = 0', [e.id]);
      if (r.remind_at && !closed && r.remind_at > now() && r.owner_id) db.insert('reminders', { user_id: r.owner_id, module: e.module, record_id: e.id, at: r.remind_at });
    }
    const finished = r.status === DONE[e.module] && e.old?.status !== r.status;
    if (e.kind === 'create' || finished) for (const s of subjects(r)) markActive(s.module, s.id);
    if (finished) {
      for (const s of subjects(r)) if (s.module === 'leads' || s.module === 'contacts') {
        if (e.module === 'calls') touch(ctx, s.module, s.id, 'call_completed');
        if (e.module === 'meetings') { touch(ctx, s.module, s.id, 'meeting_held'); stopCadences(ctx, s.id, 'meeting'); }
      }
      if (r.repeat && e.module === 'tasks') repeatActivity('tasks', load('tasks', e.id)!);
    }
    if (e.module === 'meetings' && r.attendees && systemMailReady() && (e.kind === 'create' || e.changed.some((k) => ['attendees', 'start_at', 'end_at', 'location', 'meeting_url', 'status'].includes(k)))) invite(e.id);
  });
}

function invite(id: number): void {
  const r = load('meetings', id)!;
  const owner = usersById().get(r.owner_id);
  const to = String(r.attendees).split(/[,;\s]+/).filter(isEmail).slice(0, 50);
  if (!owner || !to.length) return;
  const cancelled = r.status === 'Cancelled';
  systemEmail(to, `${cancelled ? 'Cancelled: ' : 'Invitation: '}${r.name}`, `<p>${escapeHtml(owner.name)} ${cancelled ? 'cancelled' : 'invited you to'} <b>${escapeHtml(r.name)}</b>.</p><p>${escapeHtml(dateTime(r.start_at, formatOptions()))} (${escapeHtml(org().timezone)})${r.location ? '<br>' + escapeHtml(r.location) : ''}${r.meeting_url ? `<br><a href="${escapeHtml(r.meeting_url)}">Join online</a>` : ''}</p>${r.description ? `<p>${escapeHtml(r.description).replace(/\n/g, '<br>')}</p>` : ''}`, { ics: icsFor(r, 'REQUEST', owner, to) });
}

/** Called every minute. */
export function runReminders(): void {
  for (const r of db.all('SELECT * FROM reminders WHERE sent = 0 AND at <= ? LIMIT 200', [now()])) {
    db.run('UPDATE reminders SET sent = 1 WHERE id = ?', [r.id]);
    const rec = load(r.module, r.record_id);
    if (!rec) continue;
    const f = formatOptions(usersById().get(r.user_id)?.timezone || org().timezone);
    notify([r.user_id], 'reminder', `${getModule(r.module).label}: ${rec.name}`, { body: rec.start_at ? dateTime(rec.start_at, f) : rec.due_date ? `Due ${rec.due_date}` : '', module: r.module, recordId: r.record_id });
  }
  // Repeating meetings and calls roll forward once they have started.
  for (const m of ['meetings', 'calls']) {
    if (!getField(m, 'repeat')) continue;
    for (const r of db.all(`SELECT id FROM ${table(m)} WHERE repeat IS NOT NULL AND repeat <> '' AND deleted_at IS NULL AND start_at <= ? LIMIT 50`, [now()])) repeatActivity(m, load(m, r.id)!);
  }
}

export function completeActivity(ctx: Ctx, module: string, id: number, done = true): void {
  updateRecord(ctx, module, id, { status: done ? DONE[module] : module === 'tasks' ? 'Not started' : module === 'calls' ? 'Planned' : 'Scheduled' });
}

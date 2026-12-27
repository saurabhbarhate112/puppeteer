/** Cadences: a planned series of follow-ups that stops by itself when the person answers. */
import type { Filter } from '../../shared/types.ts';
import { addDays, dateIn, weekday, zonedToUtc } from '../../shared/dates.ts';
import { db, json, now } from '../db/index.ts';
import { hasModule } from '../meta/service.ts';
import { systemCtx, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { hooks } from '../core/hooks.ts';
import { load, meets } from '../core/records.ts';
import { org } from '../core/settings.ts';
import { runActions } from './actions.ts';

export interface CadenceStep { waitDays: number; type: 'email' | 'task' | 'call' | 'sms'; templateId?: number; subject?: string; body?: string; time?: string }

function when(waitDays: number, time: string | undefined, first: boolean): string {
  const o = org();
  if (!waitDays && first && !time) return now();
  let d = addDays(dateIn(new Date(), o.timezone), waitDays);
  for (let i = 0; i < 10 && o.businessHours.days.length && (!o.businessHours.days.includes(weekday(d)) || o.holidays.includes(d)); i++) d = addDays(d, 1);
  const t = zonedToUtc(d, time || o.businessHours.start, o.timezone);
  return t < now() ? (waitDays ? zonedToUtc(addDays(d, 1), time || o.businessHours.start, o.timezone) : now()) : t;
}

export function enrol(ctx: Ctx, cadenceId: number, module: string, id: number): boolean {
  const c = db.get('SELECT * FROM cadences WHERE id = ? AND module = ? AND active = 1', [cadenceId, module]);
  if (!c || db.get("SELECT 1 FROM cadence_enrollments WHERE cadence_id = ? AND record_id = ? AND status = 'active'", [cadenceId, id])) return false;
  const steps = json<CadenceStep[]>(c.steps, []);
  if (!steps.length) return false;
  db.insert('cadence_enrollments', { cadence_id: cadenceId, module, record_id: id, step: 0, next_at: when(steps[0].waitDays, steps[0].time, true), user_id: ctx.user.id, created_at: now() });
  audit(ctx, 'cadence.start', { module, recordId: id, details: { cadence: c.name } });
  return true;
}

export function stopCadences(ctx: Ctx, id: number, reason: string, only?: number): number {
  const rows = db.all(`SELECT e.id, e.module, c.name, c.exit_on FROM cadence_enrollments e JOIN cadences c ON c.id = e.cadence_id WHERE e.record_id = ? AND e.status = 'active'${only ? ' AND e.cadence_id = ?' : ''}`, only ? [id, only] : [id]);
  let n = 0;
  for (const r of rows) {
    if (['replied', 'converted', 'meeting'].includes(reason) && !json<string[]>(r.exit_on, []).includes(reason)) continue;
    db.run("UPDATE cadence_enrollments SET status = 'stopped', ended_at = ?, reason = ? WHERE id = ?", [now(), reason, r.id]);
    audit(ctx, 'cadence.stop', { module: r.module, recordId: id, details: { cadence: r.name, reason } });
    n++;
  }
  return n;
}

export function runCadences(): void {
  for (const e of db.all("SELECT * FROM cadence_enrollments WHERE status = 'active' AND next_at <= ? ORDER BY next_at LIMIT 200", [now()])) {
    db.tx(() => {
      const c = db.get('SELECT * FROM cadences WHERE id = ?', [e.cadence_id]);
      const rec = hasModule(e.module) ? load(e.module, e.record_id) : null;
      const steps = json<CadenceStep[]>(c?.steps, []);
      const s = steps[e.step];
      const finish = (status: string, reason: string) => db.run('UPDATE cadence_enrollments SET status = ?, reason = ?, ended_at = ? WHERE id = ?', [status, reason, now(), e.id]);
      if (!c || !rec || !s) return finish('stopped', 'Record or cadence removed');
      if (!c.active) return void db.run('UPDATE cadence_enrollments SET next_at = ? WHERE id = ?', [new Date(Date.now() + 36e5).toISOString(), e.id]);
      if (rec.converted) return finish('stopped', 'converted');
      const ctx = systemCtx(rec.owner_id ?? e.user_id);
      const info = { source: `cadence:${c.name}` };
      try {
        if (s.type === 'email') runActions(ctx, e.module, e.record_id, [{ type: 'send_email', to: ['record'], templateId: s.templateId, subject: s.subject, body: s.body }], info);
        else if (s.type === 'sms') runActions(ctx, e.module, e.record_id, [{ type: 'send_sms', body: s.body ?? '' }], info);
        else if (s.type === 'call') runActions(ctx, e.module, e.record_id, [{ type: 'create_call', subject: s.subject || 'Follow-up call', inDays: 0, time: '16:00' }], info);
        else runActions(ctx, e.module, e.record_id, [{ type: 'create_task', subject: s.subject || 'Follow up', description: s.body, dueInDays: 0 }], info);
      } catch (err) { audit(ctx, 'cadence.error', { module: e.module, recordId: e.record_id, details: { cadence: c.name, error: (err as Error).message } }); }
      const next = steps[e.step + 1];
      if (next) db.run('UPDATE cadence_enrollments SET step = step + 1, next_at = ? WHERE id = ?', [when(next.waitDays, next.time, false), e.id]);
      else finish('finished', 'All steps done');
    });
  }
}

export function registerCadences(): void {
  hooks.automate.push((ctx, e) => {
    if (e.kind !== 'create' && !e.changed.length) return;
    for (const c of db.all('SELECT id, enrol FROM cadences WHERE module = ? AND active = 1 AND enrol IS NOT NULL', [e.module])) {
      const f = json<Filter | null>(c.enrol, null);
      if (!f?.rules?.length || db.get('SELECT 1 FROM cadence_enrollments WHERE cadence_id = ? AND record_id = ?', [c.id, e.id])) continue;
      if (meets(ctx, e.module, e.rec, f)) enrol(ctx, c.id, e.module, e.id);
    }
  });
  hooks.deleted.push((ctx, _m, recs) => { for (const r of recs) stopCadences(ctx, r.id, 'deleted'); });
}

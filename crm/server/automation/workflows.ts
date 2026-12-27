/** Workflow rules: when something happens → if conditions match → do these things now, and these later. */
import type { Action, Filter } from '../../shared/types.ts';
import { addDays, addMonths, dateIn, today, zonedToUtc } from '../../shared/dates.ts';
import { db, json, now, q } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { systemCtx, type Ctx } from '../core/access.ts';
import { compileFilter } from '../core/query.ts';
import { hooks } from '../core/hooks.ts';
import { load, meets } from '../core/records.ts';
import { org } from '../core/settings.ts';
import { runActions } from './actions.ts';
import { cancelJobs, enqueue, onJob } from './jobs.ts';

export type Trigger =
  | { on: 'create' | 'delete' | 'note' | 'email_opened' | 'email_clicked' | 'email_replied' | 'form' }
  | { on: 'update' | 'create_update'; repeat?: boolean }
  | { on: 'field'; fields: string[]; to?: any; repeat?: boolean }
  | { on: 'date'; field: string; offset: number; unit: 'days' | 'hours'; when: 'before' | 'after' | 'on'; time?: string; every?: 'once' | 'month' | 'year' }
  | { on: 'score'; atLeast: number };
export interface Delayed { amount: number; unit: 'minutes' | 'hours' | 'days'; field?: string; actions: Action[] }
export interface Branch { when: 'all' | 'match' | 'else'; filter?: Filter; actions: Action[]; delayed?: Delayed[] }
export interface Workflow { id: number; module: string; name: string; active: boolean; trigger: Trigger; branches: Branch[] }

let cache: Map<string, Workflow[]> | null = null;
export const invalidateWorkflows = () => { cache = null; };
function rulesFor(module: string): Workflow[] {
  if (!cache) {
    cache = new Map();
    for (const w of db.all('SELECT * FROM workflows WHERE active = 1 ORDER BY position, id')) {
      const x: Workflow = { id: w.id, module: w.module, name: w.name, active: true, trigger: json(w.trigger_def, { on: 'create' }), branches: json(w.branches, []) };
      cache.set(w.module, [...(cache.get(w.module) ?? []), x]);
    }
  }
  return cache.get(module) ?? [];
}

const MAX_DEPTH = 4;

/** Something happened to a record outside a normal save (note added, email opened, form submitted…). */
export function fireEvent(ctx: Ctx, module: string, id: number, on: Trigger['on'], rec?: any): void {
  if (ctx.depth >= MAX_DEPTH) return;
  for (const w of rulesFor(module)) if (w.trigger.on === on) { const r = rec ?? load(module, id); if (r) run(ctx, w, r, null, on === 'delete' ? r : undefined); }
}

function run(ctx: Ctx, w: Workflow, rec: any, key: string | null, gone?: any): void {
  if (key) {
    if (!db.run('INSERT OR IGNORE INTO workflow_runs (workflow_id, record_id, at, key, status) VALUES (?, ?, ?, ?, ?)', [w.id, rec.id, now(), key, 'claimed']).changes) return;
  }
  let status = 'skipped', detail = 'No condition matched';
  const branch = w.branches.findIndex((b) => b.when !== 'match' || meets(ctx, w.module, rec, b.filter));
  if (branch >= 0) {
    const b = w.branches[branch];
    try {
      const log = db.tx(() => runActions(ctx, w.module, rec.id, b.actions, { source: `workflow:${w.name}` }, gone));
      (b.delayed ?? []).forEach((d, i) => {
        const jobKey = `wf:${w.id}:${rec.id}:${branch}:${i}`;
        const base = d.field ? rec[d.field] : now();
        if (!base || gone) return;
        const from = /^\d{4}-\d{2}-\d{2}$/.test(base) ? zonedToUtc(base, '09:00', ctx.tz) : base;
        cancelJobs(jobKey);
        enqueue('workflow.delayed', { workflowId: w.id, branch, index: i, recordId: rec.id, module: w.module, userId: ctx.user.id }, { runAt: new Date(Date.parse(from) + d.amount * { minutes: 6e4, hours: 36e5, days: 864e5 }[d.unit]), key: jobKey, recordId: rec.id });
        log.push(`Scheduled ${d.actions.length} action(s) for later`);
      });
      status = 'done';
      detail = log.join('; ');
    } catch (e) { status = 'failed'; detail = (e as Error).message; }
  }
  if (key) db.run('UPDATE workflow_runs SET status = ?, detail = ? WHERE workflow_id = ? AND record_id = ? AND key = ?', [status, detail.slice(0, 1000), w.id, rec.id, key]);
  else if (status !== 'skipped') db.insert('workflow_runs', { workflow_id: w.id, record_id: rec.id, at: now(), status, detail: detail.slice(0, 1000) });
  if (status !== 'skipped') db.run('UPDATE workflows SET runs = runs + 1, last_run_at = ? WHERE id = ?', [now(), w.id]);
}

const eq = (a: any, b: any) => String(a ?? '') === String(b ?? '');

export function registerWorkflows(): void {
  hooks.automate.push((ctx, e) => {
    if (ctx.depth >= MAX_DEPTH) return;
    for (const w of rulesFor(e.module)) {
      const t = w.trigger;
      let hit = false;
      if (t.on === 'create') hit = e.kind === 'create';
      else if (t.on === 'update') hit = e.kind === 'update';
      else if (t.on === 'create_update') hit = true;
      else if (t.on === 'field') hit = e.kind === 'update' && t.fields.some((f) => e.changed.includes(f)) && (t.to === undefined || t.to === '' || t.to === null || [t.to].flat().some((v) => t.fields.some((f) => e.changed.includes(f) && eq(e.rec[f], v))));
      if (!hit) continue;
      // Without “repeat”, an update rule fires once per record – and only once its conditions are met.
      const once = (t.on === 'update' || t.on === 'create_update') && !t.repeat;
      const rec = load(e.module, e.id);
      if (!rec) return;
      if (once && !w.branches.some((b) => b.when !== 'match' || meets(ctx, w.module, rec, b.filter))) continue;
      run(ctx, w, rec, once ? 'once' : null);
    }
  });
  hooks.deleted.push((ctx, module, recs) => {
    for (const r of recs) {
      fireEvent(ctx, module, r.id, 'delete', r);
      db.run("UPDATE jobs SET status = 'cancelled', done_at = ? WHERE record_id = ? AND status = 'pending' AND type = 'workflow.delayed'", [now(), r.id]);
    }
  });
  onJob('workflow.delayed', (p) => {
    const row = db.get('SELECT * FROM workflows WHERE id = ? AND active = 1', [p.workflowId]);
    const rec = row && load(p.module, p.recordId);
    if (!row || !rec) return;
    const b = json<Branch[]>(row.branches, [])[p.branch];
    const d = b?.delayed?.[p.index];
    const ctx = systemCtx(p.userId);
    // Conditions are checked again: if the record no longer qualifies, the follow-up is dropped.
    if (!d || (b.when === 'match' && !meets(ctx, p.module, rec, b.filter))) return;
    const log = db.tx(() => runActions(ctx, p.module, p.recordId, d.actions, { source: `workflow:${row.name}` }));
    db.insert('workflow_runs', { workflow_id: row.id, record_id: p.recordId, at: now(), status: 'done', detail: `Later: ${log.join('; ')}`.slice(0, 1000) });
  });
}

/** Date-based rules: “7 days before Contract end”, “every year on Birthday”. Called every minute. */
export function runDateWorkflows(at = new Date()): void {
  const tz = org().timezone;
  for (const w of [...hasRules()]) {
    const t = w.trigger as Extract<Trigger, { on: 'date' }>;
    const fd = hasModule(w.module) ? getField(w.module, t.field) : undefined;
    if (!fd) continue;
    const isDate = fd.type === 'date' || (fd.type === 'formula' && fd.options.result === 'date');
    const sign = t.when === 'before' ? 1 : t.when === 'after' ? -1 : 0;
    const f = compileFilter(w.module, null, systemCtx());
    const c = `t.${q(t.field)}`;
    let rows: any[] = [];
    if (t.unit === 'hours' && !isDate) {
      const target = at.getTime() + sign * t.offset * 36e5;
      rows = db.all(`SELECT t.id, ${c} AS v FROM ${table(w.module)} t WHERE t.deleted_at IS NULL AND ${c} > ? AND ${c} <= ? AND ${f.sql} LIMIT 5000`, [new Date(target - 24 * 36e5).toISOString(), new Date(target).toISOString()]);
      if (sign === 1) rows = rows.filter((r) => r.v > at.toISOString() || t.offset === 0);
    } else {
      const local = dateIn(at, tz);
      const time = t.time || '09:00';
      if (at.toISOString() < zonedToUtc(local, time, tz)) continue;
      const day = addDays(local, sign * (t.unit === 'hours' ? Math.round(t.offset / 24) : t.offset));
      const val = isDate ? c : `substr(datetime(${c}, '${offsetMod(at, tz)}'), 1, 10)`;
      if (t.every === 'year' || t.every === 'month') {
        const from = t.every === 'year' ? 6 : 9;
        const days = [day.slice(from - 1)];
        // 29 Feb birthdays are remembered on 28 Feb; month-ends roll back to the last day.
        const end = addDays(addMonths(day.slice(0, 8) + '01', 1), -1);
        if (day === end) for (let d = Number(day.slice(8)) + 1; d <= 31; d++) days.push(t.every === 'year' ? `${day.slice(5, 8)}${d}` : String(d));
        rows = db.all(`SELECT t.id, ? AS v FROM ${table(w.module)} t WHERE t.deleted_at IS NULL AND ${c} IS NOT NULL AND substr(${val}, ${from}) IN (${days.map(() => '?').join(',')}) LIMIT 5000`, [day, ...days]);
      } else rows = db.all(`SELECT t.id, ${c} AS v FROM ${table(w.module)} t WHERE t.deleted_at IS NULL AND ${isDate ? `${c} = ?` : `${val} = ?`} LIMIT 5000`, [day]);
    }
    for (const r of rows) {
      const key = `date:${r.v}`;
      if (db.get('SELECT 1 FROM workflow_runs WHERE workflow_id = ? AND record_id = ? AND key = ?', [w.id, r.id, key])) continue;
      const rec = load(w.module, r.id);
      if (rec && (rec.owner_id || true)) run(systemCtx(rec.owner_id), w, rec, key);
    }
  }
}
function* hasRules(): Generator<Workflow> {
  rulesFor('');
  for (const list of cache!.values()) for (const w of list) if (w.trigger.on === 'date') yield w;
}
function offsetMod(at: Date, tz: string): string {
  const m = Math.round((Date.parse(zonedToUtc(dateIn(at, tz), '12:00', 'UTC')) - Date.parse(zonedToUtc(dateIn(at, tz), '12:00', tz))) / 6e4);
  return `${m >= 0 ? '+' : ''}${m} minutes`;
}
export { today, getModule };

/** Called when a record's score changes. */
export function scoreChanged(ctx: Ctx, module: string, id: number, before: number, after: number): void {
  if (ctx.depth >= MAX_DEPTH) return;
  for (const w of rulesFor(module)) {
    if (w.trigger.on === 'score' && before < w.trigger.atLeast && after >= w.trigger.atLeast) { const rec = load(module, id); if (rec) run(ctx, w, rec, null); }
  }
}

/** Blueprints: a guarded process. The status only moves along defined transitions, and each can demand information first. */
import type { Action, Filter } from '../../shared/types.ts';
import { db, json, now } from '../db/index.ts';
import { findStage, getField } from '../meta/service.ts';
import { expandPeople, isAdmin, needRecord, systemCtx, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, forbidden } from '../core/errors.ts';
import { hooks } from '../core/hooks.ts';
import { assertUnlocked, load, meets, updateRecord } from '../core/records.ts';
import { people, runActions } from './actions.ts';
import { notify } from '../core/notify.ts';

export interface Transition {
  id: string; name: string; from: string[]; to: string; color?: string;
  /** Who may use it. Empty = anyone who can edit the record. */ who?: { type: string; id?: number }[];
  filter?: Filter; required: string[]; optional?: string[]; checklist?: string[]; message?: string; needNote?: boolean; actions?: Action[];
}
export interface Sla { state: string; hours: number; notify?: string[]; actions?: Action[]; moveTo?: string }
export interface Blueprint { id: number; module: string; name: string; field: string; active: boolean; cond: Filter | null; pipelineId: number | null; transitions: Transition[]; slas: Sla[] }

let cache: Blueprint[] | null = null;
export const invalidateBlueprints = () => { cache = null; };
export function blueprints(): Blueprint[] {
  return (cache ??= db.all('SELECT * FROM blueprints ORDER BY id').map((b): Blueprint => ({ id: b.id, module: b.module, name: b.name, field: b.field, active: !!b.active, cond: json(b.cond, null), pipelineId: b.pipeline_id, transitions: json(b.transitions, []), slas: json(b.slas, []) })));
}
export function blueprintFor(ctx: Ctx, module: string, rec: any): Blueprint | null {
  return blueprints().find((b) => b.active && b.module === module && (!b.pipelineId || findStage(rec.pipeline, null).pipeline.id === b.pipelineId) && meets(ctx, module, rec, b.cond)) ?? null;
}

const allowed = (ctx: Ctx, t: Transition, rec: any): boolean => !t.who?.length || isAdmin(ctx) || t.who.some((w) => (w.type === 'owner' ? rec.owner_id === ctx.user.id : expandPeople([w as any]).includes(ctx.user.id)));

/** Buttons to show on a record right now. */
export function availableTransitions(ctx: Ctx, module: string, rec: any): { blueprint: { id: number; name: string; field: string }; transitions: Transition[]; due: string | null } | null {
  const b = blueprintFor(ctx, module, rec);
  if (!b) return null;
  return {
    blueprint: { id: b.id, name: b.name, field: b.field },
    transitions: b.transitions.filter((t) => (!t.from.length || t.from.includes(rec[b.field])) && allowed(ctx, t, rec) && meets(ctx, module, rec, t.filter)).map(({ actions: _a, ...t }) => t as Transition),
    due: db.value('SELECT due_at FROM sla_timers WHERE record_id = ? AND blueprint_id = ? AND fired = 0 ORDER BY due_at LIMIT 1', [rec.id, b.id]) ?? null,
  };
}

export function runTransition(ctx: Ctx, module: string, id: number, transitionId: string, input: { values?: any; note?: string; checked?: string[] }): void {
  needRecord(ctx, module, id, 'edit');
  const rec = load(module, id)!;
  assertUnlocked(ctx, module, rec);
  const b = blueprintFor(ctx, module, rec);
  const t = b?.transitions.find((x) => x.id === transitionId);
  if (!b || !t || (t.from.length && !t.from.includes(rec[b.field]))) throw bad('That step is no longer available. Reload the record.');
  if (!allowed(ctx, t, rec)) throw forbidden('You are not allowed to perform this step');
  if (!meets(ctx, module, rec, t.filter)) throw bad('This record does not meet the conditions for that step');
  const values: any = {};
  for (const k of [...t.required, ...(t.optional ?? [])]) if (input.values && k in input.values) values[k] = input.values[k];
  const errors: Record<string, string> = {};
  for (const k of t.required) {
    const v = k in values ? values[k] : rec[k];
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) errors[k] = 'Required for this step';
  }
  if (Object.keys(errors).length) throw bad(`Fill in ${getField(module, Object.keys(errors)[0])?.label ?? 'the required fields'} to continue`, errors);
  const missing = (t.checklist ?? []).filter((c) => !input.checked?.includes(c));
  if (missing.length) throw bad(`Tick off “${missing[0]}” to continue`);
  if (t.needNote && !input.note?.trim()) throw bad('Add a note to continue', { note: 'Required for this step' });
  db.tx(() => {
    updateRecord(ctx, module, id, { ...values, [b.field]: t.to }, { transition: true });
    if (input.note?.trim()) db.insert('notes', { module, record_id: id, user_id: ctx.user.id, body: input.note.trim().slice(0, 20000), created_at: now() });
    audit(ctx, 'blueprint.step', { module, recordId: id, name: rec.name, details: { step: t.name, from: rec[b.field], to: t.to, checklist: t.checklist } });
    if (t.actions?.length) runActions(ctx, module, id, t.actions, { source: `blueprint:${b.name}` });
  });
}

function setTimers(module: string, id: number, rec: any, ctx: Ctx): void {
  db.run('DELETE FROM sla_timers WHERE record_id = ?', [id]);
  const b = blueprintFor(ctx, module, rec);
  for (const s of b?.slas ?? []) if (s.state === rec[b!.field] && s.hours > 0) db.insert('sla_timers', { blueprint_id: b!.id, record_id: id, state: s.state, due_at: new Date(Date.now() + s.hours * 36e5).toISOString() });
}

export function registerBlueprints(): void {
  hooks.beforeSave.push((ctx, e) => {
    if (e.kind !== 'update' || ctx.system || e.opts.transition) return;
    const b = blueprintFor(ctx, e.module, e.old);
    if (b && e.changed.has(b.field)) throw bad(`This record follows the “${b.name}” process. Use the step buttons at the top to change ${getField(e.module, b.field)?.label.toLowerCase()}.`, { [b.field]: 'Use the step buttons' });
  });
  hooks.afterSave.push((ctx, e) => {
    if (!blueprints().some((b) => b.active && b.module === e.module)) return;
    if (e.kind === 'create' || blueprints().some((b) => b.module === e.module && e.changed.includes(b.field))) setTimers(e.module, e.id, e.rec, ctx);
  });
}

/** Overdue steps: alert people, run the follow-up, or move the record on automatically. Called every minute. */
export function runSlas(): void {
  for (const s of db.all('SELECT * FROM sla_timers WHERE fired = 0 AND due_at <= ? LIMIT 200', [now()])) {
    db.run('UPDATE sla_timers SET fired = 1 WHERE id = ?', [s.id]);
    const b = blueprints().find((x) => x.id === s.blueprint_id && x.active);
    const rec = b && load(b.module, s.record_id);
    if (!b || !rec || rec[b.field] !== s.state) continue;
    const def = b.slas.find((x) => x.state === s.state);
    if (!def) continue;
    const ctx = systemCtx(rec.owner_id);
    notify(people(def.notify?.length ? def.notify : ['owner'], rec, ctx), 'automation', `${rec.name} has been in “${s.state}” for more than ${def.hours} h`, { module: b.module, recordId: rec.id });
    if (def.actions?.length) runActions(ctx, b.module, rec.id, def.actions, { source: `blueprint:${b.name}` });
    if (def.moveTo) updateRecord(ctx, b.module, rec.id, { [b.field]: def.moveTo }, { transition: true });
  }
}

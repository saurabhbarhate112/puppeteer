/** Assignment rules: who gets a new record. Fixed person, round-robin, or whoever has the fewest open records. */
import type { Filter } from '../../shared/types.ts';
import { db, json, marks } from '../db/index.ts';
import { table } from '../meta/service.ts';
import { expandPeople, usersById, type Ctx } from '../core/access.ts';
import { hooks } from '../core/hooks.ts';
import { meets } from '../core/records.ts';

export interface AssignEntry { filter?: Filter; mode: 'person' | 'round_robin' | 'least_busy'; people: { type: string; id: number }[]; onlyAvailable?: boolean; maxOpen?: number; task?: { subject: string; dueInDays: number } | null }

const OPEN: Record<string, string> = { leads: 'converted_at IS NULL', deals: 'closed_at IS NULL', cases: 'closed_at IS NULL', tasks: 'completed_at IS NULL' };
export const openCount = (module: string, userId: number) => Number(db.value(`SELECT COUNT(*) FROM ${table(module)} WHERE owner_id = ? AND deleted_at IS NULL AND ${OPEN[module] ?? '1'}`, [userId]));

export function assignByRule(ctx: Ctx, module: string, rec: any, ruleId?: number): { userId: number; task?: AssignEntry['task'] } | null {
  const rules = db.all(`SELECT * FROM assignment_rules WHERE module = ? AND ${ruleId ? 'id = ?' : 'active = 1'} ORDER BY id`, ruleId ? [module, ruleId] : [module]);
  for (const r of rules) {
    const state = json<Record<string, number>>(r.state, {});
    const entries = json<AssignEntry[]>(r.entries, []);
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!meets(ctx, module, rec, e.filter)) continue;
      const ids = expandPeople(e.people);
      const free = ids.length ? new Set(db.all(`SELECT id FROM users WHERE active = 1 ${e.onlyAvailable ? 'AND available = 1' : ''} AND id IN (${marks(ids.length)})`, ids).map((x) => x.id)) : new Set();
      let pool = ids.filter((x) => free.has(x));
      if (e.maxOpen) pool = pool.filter((x) => openCount(module, x) < e.maxOpen!);
      if (!pool.length) continue;
      let pick = pool[0];
      if (e.mode === 'round_robin') {
        // Continue after whoever was last, even if people were added or are away.
        const last = ids.indexOf(state[i] ?? -1);
        pick = ids.slice(last + 1).concat(ids.slice(0, last + 1)).find((x) => pool.includes(x))!;
        db.run('UPDATE assignment_rules SET state = ? WHERE id = ?', [JSON.stringify({ ...state, [i]: pick }), r.id]);
      } else if (e.mode === 'least_busy') pick = pool.map((x) => [x, openCount(module, x)]).sort((a, b) => a[1] - b[1])[0][0];
      return { userId: pick, task: e.task };
    }
    if (r.fallback_id && usersById().get(r.fallback_id)?.active) return { userId: r.fallback_id };
  }
  return null;
}

/** Follow-up tasks promised by a rule, created once the record exists. */
export const followUps = new WeakMap<object, NonNullable<AssignEntry['task']>>();
const AUTO_SOURCES = new Set(['webform', 'import', 'api', 'email', 'portal', 'booking']);

export function registerAssignment(): void {
  hooks.beforeSave.push((ctx, e) => {
    if (e.kind !== 'create' || e.rec.owner_id || !(AUTO_SOURCES.has(ctx.source) || e.opts.assign)) return;
    const hit = assignByRule(ctx, e.module, e.rec);
    if (!hit) return;
    e.rec.owner_id = hit.userId;
    if (hit.task?.subject) followUps.set(e.rec, hit.task);
  });
}

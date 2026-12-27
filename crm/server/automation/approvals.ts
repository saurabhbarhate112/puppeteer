/** Approval processes: records matching a rule wait for one or more people to say yes. */
import type { Action, Filter } from '../../shared/types.ts';
import { db, json, now } from '../db/index.ts';
import { getModule, hasModule, table } from '../meta/service.ts';
import { expandPeople, isAdmin, managerOf, systemCtx, userName, usersById, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { hooks } from '../core/hooks.ts';
import { notify } from '../core/notify.ts';
import { load, meets } from '../core/records.ts';
import { runActions } from './actions.ts';

export interface ApprovalStep { name?: string; who: { type: string; id?: number }[]; mode: 'any' | 'all' }

let cache: any[] | null = null;
export const invalidateApprovals = () => { cache = null; };
const processes = () => (cache ??= db.all('SELECT * FROM approval_processes WHERE active = 1 ORDER BY position, id').map((p) => ({ ...p, cond: json<Filter | null>(p.cond, null), steps: json<ApprovalStep[]>(p.steps, []), onApprove: json<Action[]>(p.on_approve, []), onReject: json<Action[]>(p.on_reject, []) })));

function resolve(step: ApprovalStep, rec: any): number[] {
  const ids = step.who.flatMap((w) => (w.type === 'manager' ? [managerOf(rec.owner_id) ?? 0] : w.type === 'owner' ? [rec.owner_id] : expandPeople([w as any])));
  const active = [...new Set(ids)].filter((id) => usersById().get(id)?.active);
  // Nobody left to ask? Administrators decide, so a record can never be stuck.
  return active.length ? active : db.all("SELECT u.id FROM users u JOIN profiles p ON p.id = u.profile_id WHERE u.active = 1 AND json_extract(p.perms, '$.admin.setup') = 1").map((u) => u.id);
}
const fieldsIn = (f: Filter | null): string[] => (f?.rules ?? []).flatMap((r: any) => (r.rules ? fieldsIn(r) : [r.field.split('.')[0]]));

function begin(ctx: Ctx, p: any, rec: any): void {
  const approvers = resolve(p.steps[0], rec);
  const id = db.insert('approvals', { process_id: p.id, module: p.module, record_id: rec.id, name: rec.name, approvers: JSON.stringify(approvers), requested_by: ctx.user.id, created_at: now() });
  if (p.lock_record) db.run(`UPDATE ${table(p.module)} SET locked = 1 WHERE id = ?`, [rec.id]);
  audit(ctx, 'approval.requested', { module: p.module, recordId: rec.id, name: rec.name, details: { process: p.name } });
  notify(approvers, 'approval', `${getModule(p.module).label} “${rec.name}” needs your approval`, { body: p.name, module: p.module, recordId: rec.id });
  void id;
}

export function submitForApproval(ctx: Ctx, module: string, id: number, processId?: number): void {
  const rec = load(module, id);
  if (!rec) throw notFound();
  if (db.get("SELECT 1 FROM approvals WHERE record_id = ? AND status = 'pending'", [id])) throw bad('This record is already waiting for approval');
  const p = processes().find((x) => x.module === module && (processId ? x.id === processId : meets(ctx, module, rec, x.cond)));
  if (!p) throw bad('No approval process applies to this record');
  db.tx(() => begin(ctx, p, rec));
}

export function registerApprovals(): void {
  hooks.automate.push((ctx, e) => {
    for (const p of processes()) {
      if (p.module !== e.module || (p.run_on === 'create' && e.kind !== 'create') || (p.run_on === 'edit' && e.kind !== 'update') || p.run_on === 'manual') continue;
      const rec = load(e.module, e.id);
      if (!rec || !meets(ctx, e.module, rec, p.cond)) continue;
      if (db.get("SELECT 1 FROM approvals WHERE record_id = ? AND status = 'pending'", [e.id])) continue;
      const past = db.get('SELECT status FROM approvals WHERE record_id = ? AND process_id = ? ORDER BY id DESC LIMIT 1', [e.id, p.id]);
      // Already decided: only ask again when something the rule looks at has changed.
      if (past && !fieldsIn(p.cond).some((f) => e.changed.includes(f))) continue;
      begin(ctx, p, rec);
      return;
    }
  });
  hooks.deleted.push((_c, _m, recs) => { for (const r of recs) db.run("UPDATE approvals SET status = 'cancelled', done_at = ? WHERE record_id = ? AND status = 'pending'", [now(), r.id]); });
}

export function decide(ctx: Ctx, approvalId: number, decision: 'approve' | 'reject' | 'delegate' | 'recall', comment = '', delegateTo?: number): void {
  const a = db.get('SELECT * FROM approvals WHERE id = ?', [approvalId]);
  if (!a || !hasModule(a.module)) throw notFound('That approval no longer exists');
  if (a.status !== 'pending') throw bad('This has already been decided');
  const approvers = json<number[]>(a.approvers, []);
  const decisions = json<any[]>(a.decisions, []);
  const rec = load(a.module, a.record_id);
  if (!rec) throw notFound('That record no longer exists');
  const p = db.get('SELECT * FROM approval_processes WHERE id = ?', [a.process_id]);
  const steps = json<ApprovalStep[]>(p?.steps, []);
  const step = steps[a.step];
  if (decision === 'recall') {
    if (a.requested_by !== ctx.user.id && rec.owner_id !== ctx.user.id && !isAdmin(ctx)) throw forbidden('Only the person who asked can withdraw this');
  } else if (!approvers.includes(ctx.user.id) && !isAdmin(ctx)) throw forbidden('You are not an approver for this record');
  if (decision === 'reject' && !comment.trim()) throw bad('Say why, so the owner knows what to fix', { comment: 'Required when rejecting' });
  const entry = { by: ctx.user.id, at: now(), decision, comment: comment.trim().slice(0, 2000), step: a.step, ...(delegateTo ? { to: delegateTo } : {}) };
  decisions.push(entry);
  db.tx(() => {
    const sys = systemCtx(ctx.user.id, { depth: ctx.depth, ip: ctx.ip });
    const end = (status: string) => {
      db.run('UPDATE approvals SET status = ?, decisions = ?, done_at = ? WHERE id = ?', [status, JSON.stringify(decisions), now(), a.id]);
      db.run(`UPDATE ${table(a.module)} SET locked = 0 WHERE id = ?`, [a.record_id]);
    };
    if (decision === 'delegate') {
      if (!delegateTo || !usersById().get(delegateTo)?.active) throw bad('Choose who to pass this to');
      const next = [...new Set([...approvers.filter((x) => x !== ctx.user.id), delegateTo])];
      db.run('UPDATE approvals SET approvers = ?, decisions = ? WHERE id = ?', [JSON.stringify(next), JSON.stringify(decisions), a.id]);
      notify([delegateTo], 'approval', `${ctx.user.name} passed you an approval: ${rec.name}`, { body: comment, module: a.module, recordId: a.record_id });
    } else if (decision === 'recall') end('recalled');
    else if (decision === 'reject') {
      end('rejected');
      runActions(sys, a.module, a.record_id, json(p?.on_reject, []), { source: `approval:${p?.name}` });
      notify([a.requested_by, rec.owner_id], 'approval', `Not approved: ${rec.name}`, { body: comment, module: a.module, recordId: a.record_id, except: ctx.user.id });
    } else {
      const yes = new Set(decisions.filter((d) => d.step === a.step && d.decision === 'approve').map((d) => d.by));
      const done = !step || step.mode === 'any' || isAdmin(ctx) && !approvers.includes(ctx.user.id) || approvers.every((u) => yes.has(u));
      if (!done) db.run('UPDATE approvals SET decisions = ? WHERE id = ?', [JSON.stringify(decisions), a.id]);
      else if (steps[a.step + 1]) {
        const next = resolve(steps[a.step + 1], rec);
        db.run('UPDATE approvals SET step = step + 1, approvers = ?, decisions = ? WHERE id = ?', [JSON.stringify(next), JSON.stringify(decisions), a.id]);
        notify(next, 'approval', `${getModule(a.module).label} “${rec.name}” needs your approval`, { body: p?.name, module: a.module, recordId: a.record_id });
      } else {
        end('approved');
        runActions(sys, a.module, a.record_id, json(p?.on_approve, []), { source: `approval:${p?.name}` });
        notify([a.requested_by, rec.owner_id], 'approval', `Approved: ${rec.name}`, { body: comment, module: a.module, recordId: a.record_id, except: ctx.user.id });
      }
    }
    audit(ctx, `approval.${decision}`, { module: a.module, recordId: a.record_id, name: rec.name, details: { process: p?.name, comment: entry.comment || undefined, to: delegateTo ? userName(delegateTo) : undefined } });
  });
}

/** Setting up automation: workflows, processes, approvals, assignment, scoring, cadences, buttons. */
import type { FastifyInstance } from 'fastify';
import type { Action } from '../../shared/types.ts';
import { db, json, now } from '../db/index.ts';
import { getField, getModule, pipelines, table } from '../meta/service.ts';
import { can, canRecord, fieldAccess, isAdmin, need, requireAdmin, systemCtx, userName, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { compileFilter, countRecords } from '../core/query.ts';
import { load, meets } from '../core/records.ts';
import { checkActions, runActions } from '../automation/actions.ts';
import { invalidateApprovals } from '../automation/approvals.ts';
import { invalidateBlueprints } from '../automation/blueprint.ts';
import { SIGNALS } from '../automation/scoring.ts';
import { invalidateWorkflows } from '../automation/workflows.ts';
import { enqueue } from '../automation/jobs.ts';
import { checkUrl } from '../security/net.ts';
import { filter, id, maybeFilter, maybeId, name, num, parse, people, text, z } from '../http.ts';

const actions = z.array(z.looseObject({ type: z.string().max(40) })).max(25);
const key = z.string().max(60);
const fieldKey = z.string().max(80);

/** Filters are compiled once when saved, so a broken rule is refused here instead of failing silently later. */
const okFilter = (ctx: Ctx, module: string, f: any) => { if (f) compileFilter(module, f, systemCtx(ctx.user.id)); return f; };
function okActions(module: string, list: any[]): Action[] { const a = checkActions(module, list as Action[]); for (const x of a) if (x.type === 'webhook') checkUrl(x.url.replace(/\{\{[^}]*\}\}/g, 'x')); return a; }

export default async function automation(api: FastifyInstance): Promise<void> {
  const admin = (req: any): Ctx => { requireAdmin(req.ctx, 'automation'); return req.ctx; };
  const row = (tbl: string, rid: number) => { const r = db.get(`SELECT * FROM ${tbl} WHERE id = ?`, [rid]); if (!r) throw notFound(); return r; };
  const log = (ctx: Ctx, what: string, x: { module?: string | null; name: string }) => audit(ctx, what, { module: x.module ?? undefined, name: x.name });

  /* ---------- workflows ---------- */
  const trigger = z.discriminatedUnion('on', [
    z.object({ on: z.enum(['create', 'delete', 'note', 'email_opened', 'email_clicked', 'email_replied', 'form']) }),
    z.object({ on: z.enum(['update', 'create_update']), repeat: z.boolean().optional() }),
    z.object({ on: z.literal('field'), fields: z.array(fieldKey).min(1).max(20), to: z.any().optional(), repeat: z.boolean().optional() }),
    z.object({ on: z.literal('date'), field: fieldKey, offset: z.number().int().min(0).max(3650), unit: z.enum(['days', 'hours']), when: z.enum(['before', 'after', 'on']), time: z.string().regex(/^\d{2}:\d{2}$/).optional(), every: z.enum(['once', 'month', 'year']).optional() }),
    z.object({ on: z.literal('score'), atLeast: z.number() }),
  ]);
  const branch = z.object({ when: z.enum(['all', 'match', 'else']), filter: filter.nullish(), actions, delayed: z.array(z.object({ amount: z.number().min(0).max(3650), unit: z.enum(['minutes', 'hours', 'days']), field: fieldKey.nullish(), actions })).max(10).optional() });
  const wbody = z.object({ module: key, name, description: text(500).default(''), active: z.boolean().default(true), trigger, branches: z.array(branch).min(1).max(12) });
  const wview = (w: any) => ({ id: w.id, module: w.module, name: w.name, description: w.description, active: !!w.active, trigger: json(w.trigger_def, {}), branches: json(w.branches, []), runs: w.runs, lastRun: w.last_run_at, by: userName(w.created_by) });
  function saveWorkflow(ctx: Ctx, raw: any): any {
    const b = parse(wbody, raw);
    getModule(b.module);
    if (b.trigger.on === 'field') for (const f of b.trigger.fields) if (!getField(b.module, f)) throw bad('Choose which fields to watch');
    if (b.trigger.on === 'date' && !['date', 'datetime', 'formula'].includes(getField(b.module, b.trigger.field)?.type ?? '')) throw bad('Choose a date field');
    let n = 0;
    for (const x of b.branches) { okFilter(ctx, b.module, x.filter); okActions(b.module, x.actions); n += x.actions.length; for (const d of x.delayed ?? []) { okActions(b.module, d.actions); n += d.actions.length; } }
    if (!n) throw bad('Add at least one action');
    return { module: b.module, name: b.name, description: b.description, active: b.active, trigger_def: JSON.stringify(b.trigger), branches: JSON.stringify(b.branches) };
  }
  api.get('/automation/workflows', async (req: any) => { admin(req); return db.all('SELECT * FROM workflows ORDER BY module, position, id').map(wview); });
  api.post('/automation/workflows', async (req: any) => { const ctx = admin(req), v = saveWorkflow(ctx, req.body); const wid = db.insert('workflows', { ...v, created_by: ctx.user.id, created_at: now(), position: 100 }); invalidateWorkflows(); log(ctx, 'workflow.create', v); return { id: wid }; });
  api.put('/automation/workflows/:id', async (req: any) => { const ctx = admin(req), w = row('workflows', num(req.params.id)), v = saveWorkflow(ctx, req.body); db.update('workflows', w.id, v); invalidateWorkflows(); log(ctx, 'workflow.change', v); return { ok: true }; });
  api.patch('/automation/workflows/:id', async (req: any) => { const ctx = admin(req), w = row('workflows', num(req.params.id)), b = parse(z.object({ active: z.boolean() }), req.body); db.update('workflows', w.id, b); invalidateWorkflows(); log(ctx, b.active ? 'workflow.on' : 'workflow.off', w as any); return { ok: true }; });
  api.delete('/automation/workflows/:id', async (req: any) => { const ctx = admin(req), w = row('workflows', num(req.params.id)); db.run('DELETE FROM workflows WHERE id = ?', [w.id]); invalidateWorkflows(); log(ctx, 'workflow.delete', w as any); return { ok: true }; });
  api.get('/automation/workflows/:id/runs', async (req: any) => { const ctx = admin(req), w = row('workflows', num(req.params.id)); return db.all('SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY id DESC LIMIT 100', [w.id]).map((r) => ({ ...r, detail: json(r.detail, r.detail), name: canRecord(ctx, w.module, r.record_id) ? load(w.module, r.record_id)?.name : null })); });
  /** Try the actions on one record right away, so people can see what a workflow does before switching it on. */
  api.post('/automation/workflows/:id/try', async (req: any) => {
    const ctx = admin(req), w = row('workflows', num(req.params.id)), rid = num(req.body?.recordId);
    if (!canRecord(ctx, w.module, rid, 'edit')) throw notFound('Choose a record you can edit');

    const rec = load(w.module, rid)!, b = json<any[]>(w.branches, []).find((x) => x.when !== 'match' || meets(ctx, w.module, rec, x.filter));
    if (!b) return { done: [], matched: false };
    const done = db.tx(() => runActions(ctx, w.module, rid, b.actions, { source: `workflow:${w.name}` }));
    for (const d of b.delayed ?? []) done.push(`Would do ${d.actions.length} more ${d.actions.length === 1 ? 'step' : 'steps'} after ${d.amount} ${d.unit}`);
    return { done, matched: true };
  });

  /* ---------- blueprints ---------- */
  const bbody = z.object({
    module: key, name, field: fieldKey, active: z.boolean().default(true), cond: maybeFilter, pipelineId: maybeId,
    transitions: z.array(z.object({ id: z.string().min(1).max(60), name, from: z.array(z.string()).max(60), to: z.string().min(1), color: z.string().max(20).optional(), who: people.optional(), filter: filter.nullish(), required: z.array(fieldKey).max(30).default([]), optional: z.array(fieldKey).max(30).default([]), checklist: z.array(z.string().trim().min(1).max(200)).max(20).default([]), message: text(1000).optional(), needNote: z.boolean().optional(), actions: actions.default([]) })).min(1).max(80),
    slas: z.array(z.object({ state: z.string(), hours: z.number().positive().max(24 * 365), notify: z.array(z.string().max(60)).max(20).optional(), actions: actions.optional(), moveTo: z.string().optional() })).max(40).default([]),
  });
  function saveBlueprint(ctx: Ctx, raw: any): any {
    const b = parse(bbody, raw), fd = getField(b.module, b.field);
    if (fd?.type !== 'picklist') throw bad('A process follows a choice field such as Status or Stage');
    const states = new Set(b.module === 'deals' && b.field === 'stage' ? pipelines().filter((p) => !b.pipelineId || p.id === b.pipelineId).flatMap((p) => p.stages.map((s) => s.name)) : (fd.options.options ?? []).map((o) => o.value));
    if (new Set(b.transitions.map((t) => t.id)).size !== b.transitions.length) throw bad('Two steps have the same id');
    for (const t of b.transitions) { if (![...t.from, t.to].every((s) => states.has(s))) throw bad(`“${t.name}” points to a ${fd.label.toLowerCase()} that no longer exists`); okFilter(ctx, b.module, t.filter); okActions(b.module, t.actions); for (const k of [...t.required, ...t.optional]) if (!getField(b.module, k) || getField(b.module, k)!.readonly) throw bad(`“${t.name}” asks for a field that cannot be filled in`); }
    for (const x of b.slas) { if (!states.has(x.state) || (x.moveTo && !states.has(x.moveTo))) throw bad('A time limit points to a state that no longer exists'); okActions(b.module, x.actions ?? []); }
    okFilter(ctx, b.module, b.cond);
    return { module: b.module, name: b.name, field: b.field, active: b.active, cond: b.cond ? JSON.stringify(b.cond) : null, pipeline_id: b.pipelineId, transitions: JSON.stringify(b.transitions), slas: JSON.stringify(b.slas) };
  }
  api.get('/automation/blueprints', async (req: any) => { admin(req); return db.all('SELECT * FROM blueprints ORDER BY module, id').map((b) => ({ id: b.id, module: b.module, name: b.name, field: b.field, active: !!b.active, cond: json(b.cond, null), pipelineId: b.pipeline_id, transitions: json(b.transitions, []), slas: json(b.slas, []) })); });
  api.post('/automation/blueprints', async (req: any) => { const ctx = admin(req), v = saveBlueprint(ctx, req.body), bid = db.insert('blueprints', { ...v, created_at: now() }); invalidateBlueprints(); log(ctx, 'blueprint.create', v); return { id: bid }; });
  api.put('/automation/blueprints/:id', async (req: any) => { const ctx = admin(req), b = row('blueprints', num(req.params.id)), v = saveBlueprint(ctx, req.body); db.update('blueprints', b.id, v); invalidateBlueprints(); log(ctx, 'blueprint.change', v); return { ok: true }; });
  api.delete('/automation/blueprints/:id', async (req: any) => { const ctx = admin(req), b = row('blueprints', num(req.params.id)); db.run('DELETE FROM blueprints WHERE id = ?', [b.id]); invalidateBlueprints(); log(ctx, 'blueprint.delete', b as any); return { ok: true }; });

  /* ---------- approval processes ---------- */
  const abody = z.object({ module: key, name, active: z.boolean().default(true), runOn: z.enum(['create', 'edit', 'create_edit', 'manual']).default('create_edit'), cond: maybeFilter, steps: z.array(z.object({ name: text(120).optional(), who: people.min(1), mode: z.enum(['any', 'all']) })).min(1).max(10), onApprove: actions.default([]), onReject: actions.default([]), lock: z.boolean().default(true) });
  const saveApproval = (ctx: Ctx, raw: any) => { const b = parse(abody, raw); getModule(b.module); okFilter(ctx, b.module, b.cond); okActions(b.module, b.onApprove); okActions(b.module, b.onReject); return { module: b.module, name: b.name, active: b.active, run_on: b.runOn, cond: JSON.stringify(b.cond), steps: JSON.stringify(b.steps), on_approve: JSON.stringify(b.onApprove), on_reject: JSON.stringify(b.onReject), lock_record: b.lock }; };
  api.get('/automation/approvals', async (req: any) => { admin(req); return db.all('SELECT p.*, (SELECT COUNT(*) FROM approvals a WHERE a.process_id = p.id AND a.status = \'pending\') AS waiting FROM approval_processes p ORDER BY module, position, id').map((p) => ({ id: p.id, module: p.module, name: p.name, active: !!p.active, runOn: p.run_on, cond: json(p.cond, null), steps: json(p.steps, []), onApprove: json(p.on_approve, []), onReject: json(p.on_reject, []), lock: !!p.lock_record, waiting: p.waiting })); });
  api.post('/automation/approvals', async (req: any) => { const ctx = admin(req), v = saveApproval(ctx, req.body), pid = db.insert('approval_processes', { ...v, created_at: now(), position: 100 }); invalidateApprovals(); log(ctx, 'approvalprocess.create', v); return { id: pid }; });
  api.put('/automation/approvals/:id', async (req: any) => { const ctx = admin(req), p = row('approval_processes', num(req.params.id)), v = saveApproval(ctx, req.body); if (v.module !== p.module) throw bad('Create a new process for another module'); db.update('approval_processes', p.id, v); invalidateApprovals(); log(ctx, 'approvalprocess.change', v); return { ok: true }; });
  api.delete('/automation/approvals/:id', async (req: any) => {
    const ctx = admin(req), p = row('approval_processes', num(req.params.id));
    db.tx(() => {
      // Records waiting in this process are released, never left locked.
      for (const a of db.all("SELECT record_id FROM approvals WHERE process_id = ? AND status = 'pending'", [p.id])) db.run(`UPDATE ${table(p.module)} SET locked = 0 WHERE id = ?`, [a.record_id]);
      db.run('DELETE FROM approval_processes WHERE id = ?', [p.id]);
    });
    invalidateApprovals(); log(ctx, 'approvalprocess.delete', p as any);
    return { ok: true };
  });

  /* ---------- assignment ---------- */
  const entry = z.object({ filter: filter.nullish(), mode: z.enum(['person', 'round_robin', 'least_busy']), people: people.min(1), onlyAvailable: z.boolean().optional(), maxOpen: z.number().int().min(1).nullish(), task: z.object({ subject: z.string().trim().min(1).max(200), dueInDays: z.number().int().min(0).max(365) }).nullish() });
  const rbody = z.object({ module: key, name, active: z.boolean().default(true), entries: z.array(entry).min(1).max(50), fallbackId: maybeId });
  const saveAssign = (ctx: Ctx, raw: any) => { const b = parse(rbody, raw); getModule(b.module); for (const e of b.entries) okFilter(ctx, b.module, e.filter); return { module: b.module, name: b.name, active: b.active, entries: JSON.stringify(b.entries), fallback_id: b.fallbackId }; };
  api.get('/automation/assignment', async (req: any) => { admin(req); return db.all('SELECT * FROM assignment_rules ORDER BY module, id').map((r) => ({ id: r.id, module: r.module, name: r.name, active: !!r.active, entries: json(r.entries, []), fallbackId: r.fallback_id })); });
  api.post('/automation/assignment', async (req: any) => { const ctx = admin(req), v = saveAssign(ctx, req.body), aid = db.insert('assignment_rules', v); log(ctx, 'assignment.create', v); return { id: aid }; });
  api.put('/automation/assignment/:id', async (req: any) => { const ctx = admin(req), r = row('assignment_rules', num(req.params.id)), v = saveAssign(ctx, req.body); db.update('assignment_rules', r.id, { ...v, state: '{}' }); log(ctx, 'assignment.change', v); return { ok: true }; });
  api.delete('/automation/assignment/:id', async (req: any) => { const ctx = admin(req), r = row('assignment_rules', num(req.params.id)); db.run('DELETE FROM assignment_rules WHERE id = ?', [r.id]); log(ctx, 'assignment.delete', r as any); return { ok: true }; });

  /* ---------- scoring ---------- */
  const sbody = z.object({ module: key, name, active: z.boolean().default(true), rules: z.array(z.object({ filter, points: z.number().int().min(-1000).max(1000) })).max(60), signals: z.partialRecord(z.enum(Object.keys(SIGNALS) as [string]), z.number().int().min(-1000).max(1000)).default({}) });
  const saveScore = (ctx: Ctx, raw: any) => { const b = parse(sbody, raw); if (!getField(b.module, 'score')) throw bad('This module does not have scores'); for (const r of b.rules) okFilter(ctx, b.module, r.filter); return { module: b.module, name: b.name, active: b.active, rules: JSON.stringify(b.rules), signals: JSON.stringify(b.signals) }; };
  api.get('/automation/scoring', async (req: any) => { admin(req); return { signals: SIGNALS, rules: db.all('SELECT * FROM scoring_rules ORDER BY module, id').map((r) => ({ id: r.id, module: r.module, name: r.name, active: !!r.active, rules: json(r.rules, []), signals: json(r.signals, {}) })) }; });
  api.post('/automation/scoring', async (req: any) => { const ctx = admin(req), v = saveScore(ctx, req.body), sid = db.insert('scoring_rules', v); enqueue('scoring.recalc', { module: v.module }); log(ctx, 'scoring.create', v); return { id: sid }; });
  api.put('/automation/scoring/:id', async (req: any) => { const ctx = admin(req), r = row('scoring_rules', num(req.params.id)), v = saveScore(ctx, req.body); db.update('scoring_rules', r.id, v); enqueue('scoring.recalc', { module: v.module }); if (r.module !== v.module) enqueue('scoring.recalc', { module: r.module }); log(ctx, 'scoring.change', v); return { ok: true }; });
  api.delete('/automation/scoring/:id', async (req: any) => { const ctx = admin(req), r = row('scoring_rules', num(req.params.id)); db.run('DELETE FROM scoring_rules WHERE id = ?', [r.id]); enqueue('scoring.recalc', { module: r.module }); log(ctx, 'scoring.delete', r as any); return { ok: true }; });

  /* ---------- cadences ---------- */
  const cbody = z.object({ module: key, name, active: z.boolean().default(true), steps: z.array(z.object({ waitDays: z.number().int().min(0).max(365), type: z.enum(['email', 'task', 'call', 'sms']), templateId: id.nullish(), subject: text(500).nullish(), body: z.string().max(200000).nullish(), time: z.string().regex(/^\d{2}:\d{2}$/).nullish() })).min(1).max(30), exitOn: z.array(z.enum(['replied', 'converted', 'meeting'])).max(3).default(['replied']), enrol: maybeFilter });
  const saveCadence = (ctx: Ctx, raw: any) => {
    const b = parse(cbody, raw);
    getModule(b.module);
    okFilter(ctx, b.module, b.enrol);
    b.steps.forEach((s, i) => { if (s.type === 'email' && !s.templateId && !(s.subject && s.body)) throw bad(`Step ${i + 1}: choose a template or write the email`); if (s.type === 'sms' && !s.body) throw bad(`Step ${i + 1}: write the message`); if ((s.type === 'task' || s.type === 'call') && !s.subject) throw bad(`Step ${i + 1}: give it a subject`); });
    return { module: b.module, name: b.name, active: b.active, steps: JSON.stringify(b.steps), exit_on: JSON.stringify(b.exitOn), enrol: b.enrol ? JSON.stringify(b.enrol) : null };
  };
  api.get('/cadences', async (req: any) => db.all("SELECT c.*, (SELECT COUNT(*) FROM cadence_enrollments e WHERE e.cadence_id = c.id AND e.status = 'active') AS active_count, (SELECT COUNT(*) FROM cadence_enrollments e WHERE e.cadence_id = c.id) AS total, (SELECT COUNT(*) FROM cadence_enrollments e WHERE e.cadence_id = c.id AND e.reason = 'replied') AS replied FROM cadences c ORDER BY c.module, c.id").filter((c) => can(req.ctx, c.module, 'read')).map((c) => ({ id: c.id, module: c.module, name: c.name, active: !!c.active, steps: json(c.steps, []), exitOn: json(c.exit_on, []), enrol: json(c.enrol, null), stats: { active: c.active_count, total: c.total, replied: c.replied } })));
  api.post('/cadences', async (req: any) => { const ctx = admin(req), v = saveCadence(ctx, req.body), cid = db.insert('cadences', { ...v, created_at: now() }); log(ctx, 'cadence.create', v); return { id: cid }; });
  api.put('/cadences/:id', async (req: any) => { const ctx = admin(req), c = row('cadences', num(req.params.id)), v = saveCadence(ctx, req.body); if (v.module !== c.module) throw bad('Create a new cadence for another module'); db.update('cadences', c.id, v); log(ctx, 'cadence.change', v); return { ok: true }; });
  api.delete('/cadences/:id', async (req: any) => { const ctx = admin(req), c = row('cadences', num(req.params.id)); db.run('DELETE FROM cadences WHERE id = ?', [c.id]); log(ctx, 'cadence.delete', c as any); return { ok: true }; });
  api.get('/cadences/:id/people', async (req: any) => { const ctx: Ctx = req.ctx, c = row('cadences', num(req.params.id)); need(ctx, c.module, 'read'); return db.all('SELECT * FROM cadence_enrollments WHERE cadence_id = ? ORDER BY id DESC LIMIT 300', [c.id]).filter((e) => canRecord(ctx, e.module, e.record_id)).map((e) => ({ id: e.id, recordId: e.record_id, module: e.module, name: load(e.module, e.record_id)?.name, step: e.step, status: e.status, reason: e.reason, next: e.next_at, started: e.created_at, by: userName(e.user_id) })); });

  /* ---------- buttons: macros and links ---------- */
  const SAFE = new Set(['update_field', 'create_task', 'create_meeting', 'create_call', 'send_email', 'add_tags', 'remove_tags', 'add_note']);
  const mbody = z.object({ module: key, name, kind: z.enum(['macro', 'link']).default('macro'), icon: text(40).default(''), actions: actions.default([]), url: z.string().trim().max(2000).nullish(), shared: z.boolean().default(false) });
  function saveMacro(ctx: Ctx, raw: any): any {
    const b = parse(mbody, raw);
    need(ctx, b.module, 'edit');
    if (b.shared) requireAdmin(ctx, 'automation');
    if (b.kind === 'link') { if (!/^https?:\/\/[^\s]+$/i.test(b.url ?? '')) throw bad('Enter the full web address, starting with https://', { url: 'Not valid' }); } else {
      if (!b.actions.length) throw bad('Add at least one action');
      const a = okActions(b.module, b.actions);
      // Personal buttons run with extra rights, so they may only do what their author could do by hand.
      if (!isAdmin(ctx, 'automation')) for (const x of a) { if (!SAFE.has(x.type)) throw forbidden('Only administrators can use that action'); if (x.type === 'update_field' && fieldAccess(ctx, b.module, x.field) !== 'edit') throw forbidden('You cannot change that field'); }
    }
    return { module: b.module, name: b.name, kind: b.kind, icon: b.icon, actions: JSON.stringify(b.kind === 'macro' ? b.actions : []), url: b.kind === 'link' ? b.url : null, shared: b.shared };
  }
  const macro = (ctx: Ctx, mid: number) => { const m = row('macros', mid); if (m.user_id !== ctx.user.id && !(m.shared && isAdmin(ctx, 'automation'))) throw forbidden('Only the owner or an administrator can change this button'); return m; };
  api.get('/macros', async (req: any) => db.all('SELECT * FROM macros WHERE shared = 1 OR user_id = ? ORDER BY module, position, name', [req.ctx.user.id]).filter((m) => can(req.ctx, m.module, 'read')).map((m) => ({ id: m.id, module: m.module, name: m.name, kind: m.kind, icon: m.icon, actions: json(m.actions, []), url: m.url, shared: !!m.shared, by: userName(m.user_id), canEdit: m.user_id === req.ctx.user.id || (!!m.shared && isAdmin(req.ctx, 'automation')) })));
  api.post('/macros', async (req: any) => { const v = saveMacro(req.ctx, req.body), mid = db.insert('macros', { ...v, user_id: req.ctx.user.id }); log(req.ctx, 'macro.create', v); return { id: mid }; });
  api.put('/macros/:id', async (req: any) => { const m = macro(req.ctx, num(req.params.id)), v = saveMacro(req.ctx, req.body); db.update('macros', m.id, v); log(req.ctx, 'macro.change', v); return { ok: true }; });
  api.delete('/macros/:id', async (req: any) => { const m = macro(req.ctx, num(req.params.id)); db.run('DELETE FROM macros WHERE id = ?', [m.id]); log(req.ctx, 'macro.delete', m as any); return { ok: true }; });

  /* ---------- how automation is doing ---------- */
  api.get('/automation/activity', async (req: any) => {
    admin(req);
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    return {
      usage: db.all('SELECT w.id, w.name, w.module, w.active, w.last_run_at, COUNT(r.id) AS runs, SUM(r.status = \'failed\') AS failed FROM workflows w LEFT JOIN workflow_runs r ON r.workflow_id = w.id AND r.at >= ? GROUP BY w.id ORDER BY runs DESC', [since]),
      queue: db.all('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status'),
      problems: db.all("SELECT id, type, error, attempts, created_at, done_at, record_id, payload FROM jobs WHERE status = 'failed' ORDER BY id DESC LIMIT 50").map((j) => { const p = json<any>(j.payload, {}); return { ...j, payload: undefined, about: p.url ?? p.number ?? (Array.isArray(p.to) ? p.to.join(', ') : p.to) ?? '' }; }),
      waiting: db.all("SELECT id, type, run_at, attempts, error, record_id FROM jobs WHERE status = 'pending' ORDER BY run_at LIMIT 50"),
    };
  });
  api.post('/automation/jobs/:id/retry', async (req: any) => {
    const ctx = admin(req), j = row('jobs', num(req.params.id));
    if (j.status !== 'failed') throw bad('Only failed items can be tried again');
    if (j.type === 'email.send') db.run("UPDATE emails SET status = 'queued', error = NULL WHERE id = ? AND status = 'failed'", [json<any>(j.payload, {}).id]);
    enqueue(j.type, json(j.payload, {}), { recordId: j.record_id ?? undefined, key: j.key ?? undefined });
    db.run("UPDATE jobs SET status = 'retried' WHERE id = ?", [j.id]);
    log(ctx, 'job.retry', { name: j.type });
    return { ok: true };
  });
  /** How many records a rule would touch right now. */
  api.post('/automation/match-count', { config: { reads: true } }, async (req: any) => { const b = parse(z.object({ module: key, filter: maybeFilter }), req.body); need(req.ctx, b.module, 'read'); return { count: await countRecords(req.ctx, b.module, { filter: b.filter }) }; });
}

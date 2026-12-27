/** Reports, dashboards, forecast and targets, plus the home page. */
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import { addDays, today, zonedToUtc } from '../../shared/dates.ts';
import { db, json, now } from '../db/index.ts';
import { getModule, hasModule } from '../meta/service.ts';
import { can, canRecord, isAdmin, need, requireAdmin, teamOf, userName, usersById, visibility, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { org, security } from '../core/settings.ts';
import { isEmail } from '../core/values.ts';
import { nextRun, sendReport } from '../automation/scheduler.ts';
import { attention, forecast, forecastPeriod, widgetData, type Widget } from '../features/analytics.ts';
import { events } from '../features/calendar.ts';
import { queue } from '../features/today.ts';
import { reportTable, tableFile } from '../features/exporter.ts';
import { runList, runSummary, validateReport, type ReportDef } from '../features/reports.ts';
import { filter, id, name, num, parse, text, z } from '../http.ts';

const field = z.string().max(130);
const group = z.object({ field, by: z.enum(['day', 'week', 'month', 'quarter', 'year']).optional() });
const metric = z.object({ fn: z.enum(['count', 'sum', 'avg', 'min', 'max', 'unique']), field: field.optional() });
const def = z.object({
  type: z.enum(['list', 'summary']), columns: z.array(field).max(40).optional(), groups: z.array(group).max(3).optional(), pivot: group.nullish(), metrics: z.array(metric).max(6).optional(), filter: filter.nullish(),
  sort: z.array(z.object({ field, dir: z.enum(['asc', 'desc']) })).max(3).optional(), order: z.enum(['label', 'value', 'value_asc']).optional(), limit: z.number().int().min(1).max(5000).optional(), chart: z.string().max(20).optional(),
  related: z.object({ module: z.string().max(60), field, has: z.boolean(), filter: filter.optional() }).nullish(),
});
const widget = z.object({ id: z.string().max(40), title: z.string().trim().max(120), size: z.enum(['s', 'm', 'l', 'f']), type: z.enum(['kpi', 'chart', 'table', 'funnel', 'target', 'leaderboard', 'cohort', 'trend', 'quadrant', 'top_products', 'activity', 'forecast', 'stage_time', 'report']), module: z.string().max(60).optional(), def: def.optional(), chart: z.enum(['column', 'bar', 'line', 'area', 'donut', 'stacked']).optional(), dateField: field.optional(), period: z.string().max(30).optional(), compare: z.boolean().optional(), metric: metric.optional(), filter: filter.optional(), goal: z.number().optional(), pipeline: z.string().max(120).optional(), reportId: id.optional(), by: z.enum(['day', 'week', 'month', 'quarter', 'year']).optional() });

export default async function insights(api: FastifyInstance): Promise<void> {
  const reads = { config: { reads: true } };
  /** Everything between two dates, for the calendar. */
  api.get('/calendar', async (req: any) => {
    const b = parse(z.object({ from: z.iso.date(), to: z.iso.date(), users: z.string().max(2000).optional(), kinds: z.string().max(60).optional() }), req.query);
    if (b.to < b.from || b.to > addDays(b.from, 400)) throw bad('Choose a shorter period');
    return events(req.ctx, b.from, b.to, b.users ? b.users.split(',').map(num) : null, b.kinds?.split(','));
  });

  /* ---------- reports ---------- */
  const report = (ctx: Ctx, rid: number) => { const r = db.get('SELECT * FROM reports WHERE id = ? AND (shared = 1 OR owner_id = ?)', [rid, ctx.user.id]); if (!r || !hasModule(r.module) || !can(ctx, r.module, 'read')) throw notFound('That report no longer exists'); return { ...(r as any), def: json<ReportDef>(r.def, { type: 'list' }) }; };
  const run = async (ctx: Ctx, module: string, d: ReportDef, page = 1) => { need(ctx, module, 'read'); return d.type === 'list' ? runList(ctx, module, d, page, 100) : runSummary(ctx, module, d); };
  const mayEdit = (ctx: Ctx, r: any) => r.owner_id === ctx.user.id || isAdmin(ctx, 'reports');
  api.get('/reports', async (req: any) => db.all('SELECT id, name, description, folder, module, json_extract(def, \'$.type\') AS type, json_extract(def, \'$.chart\') AS chart, owner_id, shared, system, updated_at, (SELECT COUNT(*) FROM report_schedules s WHERE s.report_id = reports.id) AS schedules FROM reports WHERE shared = 1 OR owner_id = ? ORDER BY folder, name', [req.ctx.user.id]).filter((r) => hasModule(r.module) && can(req.ctx, r.module, 'read')).map((r) => ({ ...r, owner: userName(r.owner_id), shared: !!r.shared, canEdit: mayEdit(req.ctx, r) })));
  api.get('/reports/:id', async (req: any) => { const r = report(req.ctx, num(req.params.id)); return { ...r, shared: !!r.shared, canEdit: mayEdit(req.ctx, r) }; });
  api.post('/reports/run', reads, async (req: any) => { const b = parse(z.object({ module: z.string().max(60), def, page: z.number().int().min(1).optional() }), req.body); return run(req.ctx, b.module, b.def as ReportDef, b.page); });
  const body = z.object({ name, description: text(500).default(''), folder: z.string().trim().max(60).default('My reports'), module: z.string().max(60), def, shared: z.boolean().default(true) });
  const check = async (ctx: Ctx, b: any) => { need(ctx, b.module, 'read'); await validateReport(ctx, b.module, b.def); };
  api.post('/reports', async (req: any) => {
    const b = parse(body, req.body);
    await check(req.ctx, b);
    return { id: db.insert('reports', { ...b, folder: b.folder || 'My reports', def: JSON.stringify(b.def), owner_id: req.ctx.user.id, created_at: now(), updated_at: now() }) };
  });
  api.put('/reports/:id', async (req: any) => {
    const r = report(req.ctx, num(req.params.id)), b = parse(body, req.body);
    if (!mayEdit(req.ctx, r)) throw forbidden('Save a copy to change this report');
    await check(req.ctx, b);
    db.update('reports', r.id, { ...b, folder: b.folder || 'My reports', def: JSON.stringify(b.def), updated_at: now() });
    return { ok: true };
  });
  api.delete('/reports/:id', async (req: any) => { const r = report(req.ctx, num(req.params.id)); if (!mayEdit(req.ctx, r)) throw forbidden(); db.run('DELETE FROM reports WHERE id = ?', [r.id]); audit(req.ctx, 'report.delete', { name: r.name }); return { ok: true }; });
  api.post('/reports/export', reads, async (req: any, reply) => {
    const ctx: Ctx = req.ctx, b = parse(z.object({ name: name.default('Report'), module: z.string().max(60), def, format: z.enum(['csv', 'xlsx']) }), req.body);
    need(ctx, b.module, 'export');
    if (security().exportAdminsOnly && !isAdmin(ctx)) throw forbidden('Only administrators can export data');
    const r = b.def.type === 'list' ? await runList(ctx, b.module, b.def as ReportDef, 1, 50000) : await runSummary(ctx, b.module, b.def as ReportDef);
    const f = await tableFile(reportTable(ctx, r as any), b.format);
    audit(ctx, 'report.export', { module: b.module, name: b.name });
    const s = fs.createReadStream(f);
    s.on('close', () => fs.rmSync(f, { force: true }));
    return reply.type(b.format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('content-disposition', `attachment; filename="${b.name.replace(/[^\w .-]/g, '_')}.${b.format}"`).send(s);
  });
  /* Scheduled delivery by email */
  const sched = z.object({ frequency: z.enum(['daily', 'weekdays', 'weekly', 'monthly']), day: z.number().int().min(0).max(31).default(1), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default('08:00'), format: z.enum(['csv', 'xlsx']).default('xlsx'), recipients: z.array(z.string().trim().refine(isEmail, 'One of the addresses is not valid')).min(1).max(30), active: z.boolean().default(true) });
  api.get('/reports/:id/schedules', async (req: any) => { const r = report(req.ctx, num(req.params.id)); return db.all('SELECT * FROM report_schedules WHERE report_id = ? AND (user_id = ? OR ?)', [r.id, req.ctx.user.id, isAdmin(req.ctx)]).map((s) => ({ ...s, active: !!s.active, recipients: json(s.recipients, []), by: userName(s.user_id) })); });
  const saveSched = (ctx: Ctx, raw: any) => { const b = parse(sched, raw); const team = new Set([...usersById().values()].map((u) => u.email.toLowerCase())); if (security().exportAdminsOnly && !isAdmin(ctx) && b.recipients.some((r) => !team.has(r.toLowerCase()))) throw forbidden('Only administrators can send reports outside the company'); return { ...b, recipients: JSON.stringify(b.recipients), next_run_at: nextRun(b, ctx.tz) }; };
  api.post('/reports/:id/schedules', async (req: any) => { const r = report(req.ctx, num(req.params.id)); need(req.ctx, r.module, 'export'); return { id: db.insert('report_schedules', { ...saveSched(req.ctx, req.body), report_id: r.id, user_id: req.ctx.user.id }) }; });
  const mine = (ctx: Ctx, sid: number) => { const s = db.get('SELECT * FROM report_schedules WHERE id = ?', [sid]); if (!s || (s.user_id !== ctx.user.id && !isAdmin(ctx))) throw notFound(); return s; };
  api.put('/schedules/:id', async (req: any) => { const s = mine(req.ctx, num(req.params.id)); db.update('report_schedules', s.id, saveSched(req.ctx, req.body)); return { ok: true }; });
  api.delete('/schedules/:id', async (req: any) => { const s = mine(req.ctx, num(req.params.id)); db.run('DELETE FROM report_schedules WHERE id = ?', [s.id]); return { ok: true }; });
  api.post('/schedules/:id/send', async (req: any) => { const s = mine(req.ctx, num(req.params.id)); await sendReport(s.id); return { ok: true }; });

  /* ---------- dashboards ---------- */
  const board = (ctx: Ctx, did: number) => { const d = db.get('SELECT * FROM dashboards WHERE id = ? AND (shared = 1 OR owner_id = ?)', [did, ctx.user.id]); if (!d) throw notFound('That dashboard no longer exists'); return d; };
  const mayBoard = (ctx: Ctx, d: any) => (d.owner_id === ctx.user.id && !d.system) || isAdmin(ctx, 'reports');
  api.get('/dashboards', async (req: any) => db.all('SELECT * FROM dashboards WHERE shared = 1 OR owner_id = ? ORDER BY position, id', [req.ctx.user.id]).map((d) => ({ id: d.id, name: d.name, shared: !!d.shared, owner: userName(d.owner_id), canEdit: mayBoard(req.ctx, d), widgets: json<Widget[]>(d.widgets, []).filter((w) => !w.module || (hasModule(w.module) && can(req.ctx, w.module, 'read'))) })));
  const bbody = z.object({ name, shared: z.boolean().default(false), widgets: z.array(widget).max(40) });
  api.post('/dashboards', async (req: any) => { const b = parse(bbody, req.body); if (b.shared) requireAdmin(req.ctx, 'reports'); return { id: db.insert('dashboards', { name: b.name, shared: b.shared, widgets: JSON.stringify(b.widgets), owner_id: req.ctx.user.id, position: 100, created_at: now() }) }; });
  api.put('/dashboards/:id', async (req: any) => { const d = board(req.ctx, num(req.params.id)), b = parse(bbody, req.body); if (!mayBoard(req.ctx, d)) throw forbidden('Make a copy to change this dashboard'); if (b.shared && !d.shared) requireAdmin(req.ctx, 'reports'); db.update('dashboards', d.id, { name: b.name, shared: b.shared, widgets: JSON.stringify(b.widgets) }); return { ok: true }; });
  api.delete('/dashboards/:id', async (req: any) => { const d = board(req.ctx, num(req.params.id)); if (!mayBoard(req.ctx, d)) throw forbidden(); db.run('DELETE FROM dashboards WHERE id = ?', [d.id]); return { ok: true }; });
  api.post('/widget', reads, async (req: any) => widgetData(req.ctx, parse(widget, req.body) as Widget));

  /* ---------- forecast ---------- */
  api.get('/forecast', async (req: any) => { need(req.ctx, 'deals', 'read'); return forecast(req.ctx, { period: String(req.query.period ?? '') || undefined, pipeline: String(req.query.pipeline ?? '') || undefined, territoryId: Number(req.query.territory) || undefined }); });
  api.put('/forecast/targets', async (req: any) => {
    const ctx: Ctx = req.ctx, b = parse(z.object({ period: z.string().max(20), targets: z.array(z.object({ userId: id, amount: z.number().min(0).max(1e13) })).max(500) }), req.body);
    const key = forecastPeriod(ctx, b.period).key, team = new Set(teamOf(ctx.user.id));
    for (const t of b.targets) if (!isAdmin(ctx) && (!team.has(t.userId) || t.userId === ctx.user.id)) throw forbidden('You can set targets for people who report to you');
    db.tx(() => { for (const t of b.targets) if (t.amount) db.run('INSERT INTO forecast_targets (period, user_id, amount) VALUES (?, ?, ?) ON CONFLICT(period, user_id) DO UPDATE SET amount = excluded.amount', [key, t.userId, t.amount]); else db.run('DELETE FROM forecast_targets WHERE period = ? AND user_id = ?', [key, t.userId]); });
    audit(ctx, 'forecast.targets', { name: key });
    return { ok: true };
  });

  /* ---------- home ---------- */
  api.get('/home', async (req: any) => {
    const ctx: Ctx = req.ctx, t = today(ctx.tz);
    const list = (m: string, where: string, params: any[], order: string, n = 8) => { if (!can(ctx, m, 'read')) return []; const v = visibility(ctx, m, 'read'); return db.all(`SELECT t.* FROM ${`m_${getModule(m).key}`} t WHERE t.deleted_at IS NULL AND ${where} AND ${v.sql} ORDER BY ${order} LIMIT ${n}`, [...params, ...v.params]); };
    const open = "t.owner_id = ? AND t.status NOT IN ('Completed', 'Deferred')";
    const tasks = list('tasks', `${open} AND t.due_date IS NOT NULL AND t.due_date <= ?`, [ctx.user.id, t], 't.due_date, t.id', 30);
    const name = (r: any) => (r.related_id && hasModule(r.related_module) ? { module: r.related_module, id: r.related_id, name: db.value(`SELECT name FROM m_${getModule(r.related_module).key} WHERE id = ?`, [r.related_id]) ?? '' } : null);
    const next = tasks.length ? [] : list('tasks', `${open} AND (t.due_date > ? OR t.due_date IS NULL)`, [ctx.user.id, t], 't.due_date IS NULL, t.due_date', 5);
    const agenda = events(ctx, t, addDays(t, 1), [ctx.user.id], ['meetings', 'calls']).filter((e) => !e.done && e.status !== 'Cancelled' && (e.end ?? e.start) > new Date(Date.now() - 36e5).toISOString()).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 8);
    const from = zonedToUtc(t.slice(0, 8) + '01', '00:00', ctx.tz);
    const won = can(ctx, 'deals', 'read') ? db.get("SELECT COUNT(*) AS n, COALESCE(SUM(amount * fx_rate), 0) AS amount FROM m_deals WHERE deleted_at IS NULL AND owner_id = ? AND closed_at >= ? AND probability = 100", [ctx.user.id, from]) : null;
    const pipeline = can(ctx, 'deals', 'read') ? db.get('SELECT COUNT(*) AS n, COALESCE(SUM(amount * fx_rate), 0) AS amount FROM m_deals WHERE deleted_at IS NULL AND owner_id = ? AND closed_at IS NULL', [ctx.user.id]) : null;
    const target = db.value<number>('SELECT amount FROM forecast_targets WHERE period = ? AND user_id = ?', [forecastPeriod(ctx, 'm').key, ctx.user.id]) ?? null;
    const hints = await attention(ctx);
    const has = (m: string) => hasModule(m) && !!db.get(`SELECT 1 FROM m_${m} WHERE deleted_at IS NULL LIMIT 1`);
    return {
      tasks: [...tasks, ...next].map((r) => ({ id: r.id, name: r.name, due: r.due_date, priority: r.priority, status: r.status, related: name(r), overdue: r.due_date && r.due_date < t })), agenda,
      attention: hints, queue: queue(ctx, tasks, hints), won, pipeline, target,
      approvals: db.all("SELECT a.id, a.module, a.record_id AS recordId, a.name, a.requested_by, a.created_at AS at FROM approvals a WHERE a.status = 'pending' AND EXISTS (SELECT 1 FROM json_each(a.approvers) WHERE value = ?) ORDER BY a.id DESC LIMIT 5", [ctx.user.id]).map((a) => ({ ...a, requestedBy: userName(a.requested_by) })),
      steps: isAdmin(ctx) ? { contacts: has('contacts') || has('leads'), deal: has('deals'), team: usersById().size > 1, email: !!db.get("SELECT 1 FROM settings WHERE key = 'secret:smtp' AND value <> 'null'") || !!db.get('SELECT 1 FROM email_accounts'), logo: !!org().logoFileId } : null,
    };
  });
  /** Everything happening across the team, newest first. */
  api.get('/feed', async (req: any) => {
    const ctx: Ctx = req.ctx, before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
    const rows = db.all("SELECT id, at, user_id, action, module, record_id, name, details FROM audit_log WHERE id < ? AND action IN ('record.create', 'record.update', 'lead.convert', 'quote.accepted', 'quote.declined', 'approval.approve', 'approval.reject', 'blueprint.step') AND module IS NOT NULL AND module NOT IN ('tasks') ORDER BY id DESC LIMIT 300", [before]);

    const out: any[] = [];
    let last = 0;
    for (const r of rows) {
      last = r.id;
      if (!hasModule(r.module) || !canRecord(ctx, r.module, r.record_id)) continue;
      const d = json<any>(r.details, {});
      if (d.via === 'import' || d.via === 'sample') continue;
      const changes = Object.entries(d.changes ?? {}).filter(([k]) => ['stage', 'status', 'owner_id', 'amount', 'close_date'].includes(k)).map(([k, v]: any) => ({ field: getModule(r.module).fields.find((f) => f.key === k)?.label ?? k, from: v[0], to: v[1] }));
      if (r.action === 'record.update' && !changes.length) continue;
      out.push({ id: r.id, at: r.at, by: userName(r.user_id) || 'System', action: r.action, module: r.module, recordId: r.record_id, name: r.name, changes });
      if (out.length === 30) break;
    }
    return { rows: out, next: rows.length === 300 || out.length === 30 ? last : null };
  });
}

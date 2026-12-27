/** Everything about records: lists, boards, single records, bulk changes, notes, files, history and search. */
import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import type { FieldDef, Filter } from '../../shared/types.ts';
import { kindOf } from '../../shared/filter.ts';
import { db, json, marks, now, q as ident } from '../db/index.ts';
import { getField, getModule, hasModule, modules, pipelines, table } from '../meta/service.ts';
import { can, canRecord, fieldAccess, isAdmin, need, needRecord, userName, usersById, visibility, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { emit } from '../core/bus.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { filePath, getFile, INLINE, saveStream } from '../core/files.ts';
import { notify } from '../core/notify.ts';
import { attachRefs, column, countRecords, ftsQuery, listRecords, whereFor, type ListQuery } from '../core/query.ts';
import { addTags, createRecord, deleteRecords, eachRecord, getRecord, lineItems, load, purgeRecords, refreshRollup, resolveSelection, restoreRecords, updateRecord, type BulkResult } from '../core/records.ts';
import { hydrate } from '../core/values.ts';
import { availableTransitions, runTransition } from '../automation/blueprint.ts';
import { decide, submitForApproval } from '../automation/approvals.ts';
import { runActions } from '../automation/actions.ts';
import { enrol, stopCadences } from '../automation/cadences.ts';
import { predictDeal } from '../features/analytics.ts';
import { addConsent, erasePerson, personalData } from '../features/privacy.ts';
import { ACTIVITIES, completeActivity } from '../features/activities.ts';
import { addNote, noteFor } from '../features/events.ts';
import { conversionMatches, convertLead } from '../features/convert.ts';
import { filter, id, maybeId, num, parse, text, z } from '../http.ts';
import { emailVisible } from './mail.ts';

const sortSpec = z.array(z.object({ field: z.string().max(130), dir: z.enum(['asc', 'desc']) })).max(3);
export const listQuery = z.object({ filter: filter.nullish(), q: z.string().max(200).optional(), sort: sortSpec.optional(), page: z.number().int().min(1).max(100000).optional(), pageSize: z.number().int().min(1).max(500).optional(), columns: z.array(z.string().max(130)).max(60).optional(), ids: z.array(z.number().int()).max(50000).optional() });
const selection = z.object({ ids: z.array(z.number().int().positive()).max(50000).optional(), query: listQuery.optional() }).refine((s) => s.ids?.length || s.query, 'Select at least one record');
const saveBody = z.object({ values: z.record(z.string(), z.any()), lineItems: z.array(z.record(z.string(), z.any())).max(500).optional(), tags: z.array(z.string().max(60)).max(50).optional(), ifModified: z.string().optional() });

/** Lookups in other modules that point here, e.g. a company's contacts, deals and invoices. */
function linksTo(ctx: Ctx, module: string): { module: string; field: FieldDef }[] {
  return modules().filter((m) => can(ctx, m.key, 'read')).flatMap((m) => m.fields.filter((f) => f.type === 'lookup' && f.options.module === module && fieldAccess(ctx, m.key, f.key) !== 'hidden').map((field) => ({ module: m.key, field })));
}
function relatedCounts(ctx: Ctx, module: string, rid: number): any[] {
  const count = (m: string, col: string) => { const v = visibility(ctx, m, 'read'); return Number(db.value(`SELECT COUNT(*) FROM (SELECT 1 FROM ${table(m)} t WHERE t.${ident(col)} = ? AND t.deleted_at IS NULL AND ${v.sql} LIMIT 1000)`, [rid, ...v.params])); };
  const out = linksTo(ctx, module).filter((l) => !ACTIVITIES.includes(l.module)).map((l) => ({ module: l.module, field: l.field.key, label: l.field.label, count: count(l.module, l.field.key) }));
  if (getModule(module).features.activities) for (const a of ACTIVITIES) if (can(ctx, a, 'read')) out.push({ module: a, field: module === 'contacts' ? 'contact_id' : 'related', label: '', count: activityCount(ctx, a, module, rid) });
  return out;
}
const activityWhere = (module: string) => (module === 'contacts' ? '(t.related_id = ? OR t.contact_id = ?)' : module === 'accounts' ? '(t.related_id = ? OR t.related_id IN (SELECT id FROM m_deals WHERE account_id = ? UNION SELECT id FROM m_contacts WHERE account_id = ?) OR t.contact_id IN (SELECT id FROM m_contacts WHERE account_id = ?))' : 't.related_id = ?');
const activityParams = (module: string, rid: number) => Array((activityWhere(module).match(/\?/g) ?? []).length).fill(rid);
function activityCount(ctx: Ctx, a: string, module: string, rid: number): number {
  const v = visibility(ctx, a, 'read');
  return Number(db.value(`SELECT COUNT(*) FROM ${table(a)} t WHERE t.deleted_at IS NULL AND ${activityWhere(module)} AND ${v.sql}`, [...activityParams(module, rid), ...v.params]));
}

function approvalOf(rid: number, ctx: Ctx): any {
  const a = db.get("SELECT a.*, p.name AS process, p.steps FROM approvals a LEFT JOIN approval_processes p ON p.id = a.process_id WHERE a.record_id = ? AND a.status = 'pending'", [rid]);
  if (!a) return null;
  const approvers = json<number[]>(a.approvers, []), steps = json<any[]>(a.steps, []);
  return { id: a.id, process: a.process, step: a.step + 1, steps: steps.length, stepName: steps[a.step]?.name ?? '', waitingFor: approvers.map((u) => userName(u)), mine: approvers.includes(ctx.user.id), requestedBy: userName(a.requested_by), canRecall: a.requested_by === ctx.user.id || isAdmin(ctx), at: a.created_at };
}

/** All the pieces of a record page in one round trip. */
function pageData(ctx: Ctx, module: string, rid: number): any {
  const m = getModule(module);
  const rec = getRecord(ctx, module, rid);
  const level = canRecord(ctx, module, rid, 'edit') && can(ctx, module, 'edit');
  return {
    record: rec, lineItems: m.features.lineItems ? lineItems(rid) : undefined,
    canEdit: level && (!rec.locked || isAdmin(ctx)), canDelete: level && can(ctx, module, 'delete'),
    following: !!db.get('SELECT 1 FROM follows WHERE user_id = ? AND record_id = ?', [ctx.user.id, rid]),
    process: availableTransitions(ctx, module, load(module, rid)),
    approval: approvalOf(rid, ctx),
    canSubmit: !!db.get('SELECT 1 FROM approval_processes WHERE module = ? AND active = 1', [module]),
    related: relatedCounts(ctx, module, rid),
    members: db.all('SELECT user_id, access, role, split FROM record_members WHERE record_id = ?', [rid]).map((x) => ({ ...x, name: userName(x.user_id) })),
    roles: module === 'deals' ? db.all('SELECT r.contact_id, r.role, c.name, c.title, c.email FROM contact_roles r JOIN m_contacts c ON c.id = r.contact_id AND c.deleted_at IS NULL WHERE r.record_id = ?', [rid]) : undefined,
    stages: getField(module, 'stage') || module === 'deals' ? db.all("SELECT to_value AS stage, at, seconds FROM stage_history WHERE record_id = ? AND field = 'stage' ORDER BY id", [rid]) : undefined,
    prediction: module === 'deals' && !rec.closed_at ? predictDeal(ctx, rid) : undefined,
    macros: db.all('SELECT id, name, kind, icon, url FROM macros WHERE module = ? AND (shared = 1 OR user_id = ?) ORDER BY position, name', [module, ctx.user.id]),
    cadences: db.all("SELECT e.id, e.cadence_id, c.name, e.step, e.next_at, json_array_length(c.steps) AS steps FROM cadence_enrollments e JOIN cadences c ON c.id = e.cadence_id WHERE e.record_id = ? AND e.status = 'active'", [rid]),
    portal: module === 'contacts' ? db.get('SELECT active, last_login_at, password_hash IS NOT NULL AS joined FROM portal_users WHERE contact_id = ?', [rid]) ?? null : undefined,
    link: ['quotes', 'sales_orders', 'invoices'].includes(module) ? db.get('SELECT token, views, viewed_at, decision, decided_by, decided_at FROM public_links WHERE record_id = ?', [rid]) ?? null : undefined,
    payments: module === 'invoices' ? db.all('SELECT id, paid_on, amount, method, reference, user_id FROM payments WHERE invoice_id = ? ORDER BY paid_on, id', [rid]) : undefined,
    createdBy: userName((rec as any).created_by), modifiedBy: userName((rec as any).modified_by),
  };
}

/** Notes, emails, activities, files and changes in one stream, newest first. */
function timeline(ctx: Ctx, module: string, rid: number, kind: string, before: string, size = 40): any {
  const items: any[] = [];
  const cut = before || '9999';
  const want = (k: string) => kind === 'all' || kind === k;
  if (want('note')) for (const n of db.all('SELECT * FROM notes WHERE record_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?', [rid, cut, size])) items.push({ kind: 'note', id: n.id, at: n.created_at, by: n.portal_author ?? userName(n.user_id), byId: n.user_id, customer: !!n.portal_author, body: n.body, pinned: !!n.pinned, internal: !!n.internal, edited: !!n.updated_at, mine: n.user_id === ctx.user.id || isAdmin(ctx) });
  // What was said about a deal also belongs to the story of the person and the company.
  if (want('note') && ['contacts', 'accounts'].includes(module) && can(ctx, 'deals', 'read')) {
    const v = visibility(ctx, 'deals', 'read');
    for (const n of db.all(`SELECT n.*, t.name AS deal FROM ${table('deals')} t JOIN notes n ON n.record_id = t.id WHERE t.${module === 'contacts' ? 'contact_id' : 'account_id'} = ? AND t.deleted_at IS NULL AND ${v.sql} AND n.created_at < ? ORDER BY n.created_at DESC LIMIT ?`, [rid, ...v.params, cut, size])) items.push({ kind: 'note', id: n.id, at: n.created_at, by: n.portal_author ?? userName(n.user_id), byId: n.user_id, customer: !!n.portal_author, body: n.body, internal: !!n.internal, edited: !!n.updated_at, on: { module: 'deals', id: n.record_id, name: n.deal } });
  }
  if (want('email')) for (const e of db.all('SELECT e.id, e.direction, e.from_addr, e.to_addrs, e.subject, substr(e.body_text, 1, 300) AS preview, e.status, e.error, e.at, e.opens, e.clicks, e.opened_at, e.replied_at, e.user_id, e.private, e.account_id, e.campaign_id, e.file_ids FROM email_links l JOIN emails e ON e.id = l.email_id WHERE l.record_id = ? AND e.at < ? ORDER BY e.at DESC LIMIT ?', [rid, cut, size])) {
    const open = !e.private || e.user_id === ctx.user.id;
    items.push({ kind: 'email', id: e.id, at: e.at, by: e.direction === 'out' ? userName(e.user_id) || e.from_addr : e.from_addr, direction: e.direction, to: e.to_addrs, subject: open ? e.subject : 'Private email', preview: open ? e.preview : '', status: e.status, error: e.error, opens: e.opens, clicks: e.clicks, openedAt: e.opened_at, repliedAt: e.replied_at, files: json<any[]>(e.file_ids, []).length, locked: !open });
  }
  if (want('activity')) for (const a of ACTIVITIES) {
    if (!can(ctx, a, 'read')) continue;
    const v = visibility(ctx, a, 'read');
    const when = a === 'tasks' ? 'COALESCE(t.completed_at, t.created_at)' : 't.start_at';
    for (const r of db.all(`SELECT t.*, ${when} AS at FROM ${table(a)} t WHERE t.deleted_at IS NULL AND ${activityWhere(module)} AND ${v.sql} AND ${when} < ? ORDER BY ${when} DESC LIMIT ?`, [...activityParams(module, rid), ...v.params, cut, size])) items.push({ kind: a.slice(0, -1), module: a, id: r.id, at: r.at, by: userName(r.owner_id), title: r.name, status: r.status, due: r.due_date, start: r.start_at, end: r.end_at, duration: r.duration, outcome: r.outcome, direction: r.direction, location: r.location, body: r.description, priority: r.priority, done: ['Completed', 'Held'].includes(r.status) });
  }
  if (want('file')) for (const f of db.all('SELECT a.id, a.created_at AS at, a.user_id, f.id AS file_id, f.name, f.size, f.mime FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.record_id = ? AND a.created_at < ? ORDER BY a.created_at DESC LIMIT ?', [rid, cut, size])) items.push({ kind: 'file', id: f.id, at: f.at, by: userName(f.user_id), fileId: f.file_id, name: f.name, size: f.size, mime: f.mime });
  if (want('message')) for (const m of db.all('SELECT * FROM messages WHERE record_id = ? AND at < ? ORDER BY at DESC LIMIT ?', [rid, cut, size])) items.push({ kind: 'message', id: m.id, at: m.at, by: m.direction === 'out' ? userName(m.user_id) : m.number, channel: m.channel, direction: m.direction, number: m.number, body: m.body, status: m.status, error: m.error });
  if (want('change')) for (const a of db.all("SELECT * FROM audit_log WHERE record_id = ? AND at < ? AND action NOT LIKE 'note.%' ORDER BY id DESC LIMIT ?", [rid, cut, size])) {
    const d = json<any>(a.details, {});
    const changes = Object.entries(d.changes ?? {}).filter(([k]) => fieldAccess(ctx, module, k) !== 'hidden').map(([k, v]: any) => ({ field: getField(module, k)?.label ?? k, from: v[0], to: v[1] }));
    if (a.action === 'record.update' && !changes.length) continue;
    items.push({ kind: 'change', id: a.id, at: a.at, by: userName(a.user_id) || 'System', action: a.action, via: d.via, changes, details: changes.length || a.action.startsWith('record.') ? undefined : d });
  }
  items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id));
  const page = items.slice(0, size);
  return { items: page, next: items.length > size ? page[page.length - 1].at : null, pinned: !before && kind !== 'change' ? db.all('SELECT id, body, created_at, user_id FROM notes WHERE record_id = ? AND pinned = 1 ORDER BY id DESC LIMIT 5', [rid]).map((n) => ({ ...n, by: userName(n.user_id) })) : [] };
}

function afterBulk(ctx: Ctx, module: string): void {
  for (const m of modules()) for (const f of m.fields) if (f.type === 'rollup' && f.options.rollup?.module === module) refreshRollup(ctx, f);
  emit({ type: 'record', module, ids: [], by: ctx.user.id });
}
const BULK_FREE = 100;

export function sendFile(reply: any, f: any, download: boolean, label: string = f.name): any {
  const p = filePath(f.sha);
  if (!fs.existsSync(p)) throw notFound('This file is missing from the data folder');
  const inline = !download && INLINE.has(f.mime);
  return reply.type(inline ? f.mime : 'application/octet-stream').header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename="${label.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(label)}`).header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; object-src 'self'; frame-ancestors 'self'").header('cache-control', 'private, max-age=3600').header('content-length', f.size).send(fs.createReadStream(p));
}

export default async function records(api: FastifyInstance): Promise<void> {
  const reads = { config: { reads: true } };

  /* ---------- lists ---------- */
  api.post('/records/:module/query', reads, async (req: any) => { need(req.ctx, req.params.module, 'read'); return listRecords(req.ctx, req.params.module, parse(listQuery, req.body) as ListQuery); });
  api.post('/records/:module/count', reads, async (req: any) => { need(req.ctx, req.params.module, 'read'); return { count: await countRecords(req.ctx, req.params.module, parse(listQuery, req.body) as ListQuery) }; });
  /** Totals under a list: sum of every number column. */
  api.post('/records/:module/totals', reads, async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module;
    need(ctx, module, 'read');
    const b = parse(listQuery, req.body);
    const w = whereFor(ctx, module, b as ListQuery);
    const keys = (b.columns ?? []).filter((k) => { const f = getField(module, k); return f && ['number', 'decimal', 'currency', 'formula', 'rollup'].includes(f.type) && kindOf(f.type, f.options.result) === 'number' && f.options.result !== 'percent' && fieldAccess(ctx, module, k) !== 'hidden'; });
    if (!keys.length) return { sums: {} };
    const money = getModule(module).features.currency;
    const [r] = await db.read(`SELECT ${keys.map((k, i) => { const f = getField(module, k)!; return `SUM(t.${ident(k)}${money && (f.type === 'currency' || f.options.result === 'currency') ? ' * t.fx_rate' : ''}) AS s${i}`; }).join(', ')} FROM ${table(module)} t WHERE ${w.sql}`, w.params);
    return { sums: Object.fromEntries(keys.map((k, i) => [k, Math.round((r[`s${i}`] ?? 0) * 100) / 100])) };
  });
  /** Kanban: every column with its count, total and first cards. */
  api.post('/records/:module/board', reads, async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module;
    need(ctx, module, 'read');
    const b = parse(listQuery.extend({ group: z.string().max(60), pipeline: z.string().max(120).optional(), sum: z.string().max(60).optional() }), req.body);
    const fd = getField(module, b.group);
    if (!fd || fieldAccess(ctx, module, b.group) === 'hidden' || !['picklist', 'user', 'boolean'].includes(fd.type)) throw bad('This view cannot be grouped that way');
    const staged = module === 'deals' && b.group === 'stage';
    const pipe = staged ? pipelines().find((p) => p.name === b.pipeline) ?? pipelines().find((p) => p.isDefault) ?? pipelines()[0] : null;
    const rules: any[] = [b.filter?.rules.length ? b.filter : null, pipe && pipelines().length > 1 ? { field: 'pipeline', op: 'any', value: [pipe.name] } : null].filter(Boolean);
    const base: ListQuery = { ...(b as ListQuery), filter: { logic: 'and', rules } };
    const sumF = b.sum ? getField(module, b.sum) : getModule(module).features.pipeline ? getField(module, 'amount') : undefined;
    const w = whereFor(ctx, module, base);
    const c = column(ctx, module, b.group);
    const money = getModule(module).features.currency && sumF?.type === 'currency' ? ' * t.fx_rate' : '';
    const stats = await db.read(`SELECT ${c.sql} AS k, COUNT(*) AS n, ${sumF ? `SUM(t.${ident(sumF.key)}${money})` : 'NULL'} AS s FROM ${table(module)} t WHERE ${w.sql} GROUP BY 1`, [...c.params, ...w.params]);
    const keys: { value: any; label: string; color?: string; kind?: string; probability?: number }[] = pipe ? pipe.stages.map((s) => ({ value: s.name, label: s.name, color: s.color, kind: s.kind, probability: s.probability }))
      : fd.type === 'user' ? stats.map((s) => ({ value: s.k, label: userName(s.k) || 'Nobody' })).sort((x, y) => x.label.localeCompare(y.label))
        : fd.type === 'boolean' ? [{ value: true, label: 'Yes' }, { value: false, label: 'No' }]
          : (fd.options.options ?? []).filter((o) => !o.inactive || stats.some((s) => s.k === o.value)).map((o) => ({ value: o.value, label: o.value, color: o.color }));
    if (!pipe && fd.type === 'picklist' && stats.some((s) => s.k === null || s.k === '')) keys.unshift({ value: null, label: 'Not set' });
    const columns = await Promise.all(keys.slice(0, 40).map(async (k) => {
      const st = stats.filter((s) => (fd.type === 'boolean' ? !!s.k === k.value : (s.k || null) === k.value));
      const n = st.reduce((x, s) => x + s.n, 0);
      const rule = k.value === null ? { field: b.group, op: 'empty' } : fd.type === 'boolean' ? { field: b.group, op: k.value ? 'true' : 'false' } : { field: b.group, op: 'any', value: [k.value] };
      const rows = n ? (await listRecords(ctx, module, { ...base, page: 1, pageSize: b.pageSize ?? 25, filter: { logic: 'and', rules: [...rules, rule as any] } })).rows : [];
      return { ...k, count: n, sum: sumF ? Math.round(st.reduce((x, s) => x + (Number(s.s) || 0), 0) * 100) / 100 : null, rows };
    }));
    return { columns, pipeline: pipe?.name ?? null, sumField: sumF?.key ?? null };
  });
  /** Type-ahead for link fields. */
  api.get('/lookup/:module', async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module, q = String(req.query.q ?? '').slice(0, 100);
    need(ctx, module, 'read');
    const [fm, fk] = String(req.query.for ?? '').split('.');
    const from = fm && fk && hasModule(fm) ? getField(fm, fk) : undefined;
    const extra = ['email', 'number', 'company', 'code', 'account_id', 'unit_price'].filter((k) => getField(module, k) && fieldAccess(ctx, module, k) !== 'hidden');
    const recent = !q ? db.all('SELECT record_id FROM recents WHERE user_id = ? AND module = ? ORDER BY at DESC LIMIT 6', [ctx.user.id, module]).map((r) => r.record_id) : [];
    const rules: any[] = [];
    if (from?.options.lookupFilter?.rules.length) rules.push(from.options.lookupFilter);
    if (module === 'products' && from?.key === undefined && req.query.active) rules.push({ field: 'active', op: 'true' });
    const base: Filter = { logic: 'and', rules };
    const first = recent.length ? (await listRecords(ctx, module, { ids: recent, filter: base, columns: ['name', ...extra] })).rows : [];
    const rest = (await listRecords(ctx, module, { q, filter: base, columns: ['name', ...extra], pageSize: 12, sort: q ? [{ field: 'name', dir: 'asc' }] : [{ field: 'modified_at', dir: 'desc' }] })).rows;
    const rows = [...first, ...rest.filter((r) => !first.some((f) => f.id === r.id))].slice(0, 12);
    return rows.map((r) => ({ id: r.id, name: r.name, info: [r.number, r.code, r._refs?.account_id, r.company, r.email].filter(Boolean).slice(0, 2).join(' · '), email: r.email, price: r.unit_price }));
  });
  api.get('/search', async (req: any) => {
    const ctx: Ctx = req.ctx, text = String(req.query.q ?? '').trim().slice(0, 100), only = String(req.query.module ?? '');
    const m = ftsQuery(text);
    if (!m || text.length < 2) return { groups: [] };
    const words = text.toLowerCase();
    const hits = await db.read(`SELECT rowid AS id, module FROM search WHERE search MATCH ?${only ? ' AND module = ?' : ''} ${text.length > 3 ? 'ORDER BY bm25(search, 10.0, 1.0)' : 'ORDER BY rowid DESC'} LIMIT 400`, only ? [m, only] : [m]);
    const groups = new Map<string, number[]>();
    for (const h of hits) groups.set(h.module, [...(groups.get(h.module) ?? []), h.id]);
    const out: any[] = [];
    for (const [module, ids] of groups) {
      if (!hasModule(module) || !can(ctx, module, 'read')) continue;
      const v = visibility(ctx, module, 'read');
      const cols = ['email', 'phone', 'company', 'number', 'amount', 'status', 'stage', 'due_date', 'start_at', 'currency', 'account_id', 'contact_id'].filter((k) => (k === 'currency' || getField(module, k)) && fieldAccess(ctx, module, k) !== 'hidden' && !getField(module, k)?.encrypted);
      const rows = db.all(`SELECT t.id, t.name${cols.map((c) => `, t.${ident(c)}`).join('')} FROM ${table(module)} t WHERE t.id IN (${marks(ids.length)}) AND t.deleted_at IS NULL AND ${v.sql}`, [...ids, ...v.params]).map((r) => hydrate(module, r));
      attachRefs(module, rows, cols);
      rows.sort((a, b) => Number(b.name?.toLowerCase().startsWith(words)) - Number(a.name?.toLowerCase().startsWith(words)) || ids.indexOf(a.id) - ids.indexOf(b.id));
      if (rows.length) out.push({ module, total: rows.length, rows: rows.slice(0, only ? 50 : 5) });
    }
    const order = out.map((g) => ({ g, best: Math.min(...g.rows.map((r: any) => hits.findIndex((h) => h.id === r.id))) })).sort((a, b) => a.best - b.best);
    return { groups: order.map((o) => o.g) };
  });
  api.get('/recents', async (req: any) => {
    const ctx: Ctx = req.ctx;
    return db.all('SELECT record_id AS id, module, at FROM recents WHERE user_id = ? ORDER BY at DESC LIMIT 30', [ctx.user.id]).filter((r) => canRecord(ctx, r.module, r.id)).slice(0, 12).map((r) => ({ ...r, name: load(r.module, r.id)!.name }));
  });
  /** Possible duplicates while someone types a new record. */
  api.post('/records/:module/similar', reads, async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module;
    need(ctx, module, 'read');
    const b = parse(z.object({ values: z.record(z.string(), z.any()), except: z.number().optional() }), req.body);
    const v = visibility(ctx, module, 'read');
    const or: string[] = [], params: any[] = [];
    for (const k of ['email', 'phone', 'mobile', 'website']) { const x = String(b.values[k] ?? '').trim(); const f = getField(module, k); if (x.length > 4 && f && !f.encrypted) { or.push(`t.${ident(k)} = ?`); params.push(x); } }
    const nm = getModule(module).features.person ? [b.values.first_name, b.values.last_name].filter(Boolean).join(' ').trim() : ['accounts', 'vendors', 'products'].includes(module) ? String(b.values.name ?? '').trim() : '';
    if (nm.length > 4 && (!getModule(module).features.person || nm.includes(' '))) { or.push('t.name = ? COLLATE NOCASE'); params.push(nm); }
    if (!or.length) return [];
    return db.all(`SELECT t.id, t.name${getField(module, 'email') ? ', t.email' : ''} FROM ${table(module)} t WHERE t.deleted_at IS NULL AND t.id <> ? AND (${or.join(' OR ')}) AND ${v.sql} LIMIT 5`, [b.except ?? 0, ...params, ...v.params]);
  });

  /* ---------- one record ---------- */
  api.get('/records/:module/:id', async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module, rid = num(req.params.id);
    if (req.query.plain) return getRecord(ctx, module, rid);
    const d = pageData(ctx, module, rid);
    if (!ctx.readonly && !ACTIVITIES.includes(module)) {
      db.run('INSERT INTO recents (user_id, record_id, module, at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, record_id) DO UPDATE SET at = excluded.at', [ctx.user.id, rid, module, now()]);
      db.run('DELETE FROM recents WHERE user_id = ? AND record_id NOT IN (SELECT record_id FROM recents WHERE user_id = ? ORDER BY at DESC LIMIT 60)', [ctx.user.id, ctx.user.id]);
    }
    return d;
  });
  api.post('/records/:module', async (req: any, reply) => {
    const b = parse(saveBody, req.body);
    const rid = createRecord(req.ctx, req.params.module, b.values, { lineItems: b.lineItems as any, tags: b.tags });
    reply.code(201);
    return { id: rid, record: getRecordOr(req.ctx, req.params.module, rid) };
  });
  /** People can hand a new record straight to someone whose records they may not see. */
  const getRecordOr = (ctx: Ctx, module: string, rid: number) => (canRecord(ctx, module, rid) ? getRecord(ctx, module, rid) : { id: rid });
  api.patch('/records/:module/:id', async (req: any) => {
    const b = parse(saveBody, req.body), rid = num(req.params.id);
    updateRecord(req.ctx, req.params.module, rid, b.values, { lineItems: b.lineItems as any, tags: b.tags, ifModified: b.ifModified });
    return { record: getRecordOr(req.ctx, req.params.module, rid) };
  });
  api.delete('/records/:module/:id', async (req: any) => { const n = deleteRecords(req.ctx, req.params.module, [num(req.params.id)]); if (!n) throw forbidden('You cannot delete this record'); return { ok: true }; });
  api.post('/records/:module/:id/clone', async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module, rid = num(req.params.id);
    const r = getRecord(ctx, module, rid);
    const values: any = {};
    for (const f of getModule(module).fields) if (!f.readonly && !f.unique && f.type !== 'file' && fieldAccess(ctx, module, f.key) === 'edit' && r[f.key] !== null && r[f.key] !== undefined) values[f.key] = f.type === 'related' ? r.related : r[f.key];
    if (getModule(module).features.person) values.last_name = `${r.last_name} (copy)`; else values.name = `${r.name} (copy)`;
    const start = getField(module, 'status')?.defaultValue;
    if (start && ['quotes', 'sales_orders', 'invoices', 'purchase_orders', 'cases', 'tasks', 'meetings', 'calls'].includes(module)) values.status = start;
    if (module === 'deals') { delete values.stage; delete values.probability; delete values.lost_reason; }
    if (getModule(module).features.currency) values.currency = (r as any).currency;
    return { id: createRecord(ctx, module, values, { lineItems: lineItems(rid), tags: (r.tags ?? []).map((t: any) => t.name) }) };
  });
  api.get('/records/:module/:id/timeline', async (req: any) => { const rid = num(req.params.id); needRecord(req.ctx, req.params.module, rid); return timeline(req.ctx, req.params.module, rid, String(req.query.kind ?? 'all'), String(req.query.before ?? '')); });
  /** One related list. Activities follow a person or company across everything they are part of. */
  api.get('/records/:module/:id/related/:target/:field', async (req: any) => {
    const ctx: Ctx = req.ctx, { module, target, field } = req.params, rid = num(req.params.id);
    needRecord(ctx, module, rid);
    need(ctx, target, 'read');
    const page = Math.max(1, Number(req.query.page) || 1);
    if (ACTIVITIES.includes(target)) {
      const v = visibility(ctx, target, 'read');
      const ids = db.all(`SELECT t.id FROM ${table(target)} t WHERE t.deleted_at IS NULL AND ${activityWhere(module)} AND ${v.sql} ORDER BY t.id DESC LIMIT 500`, [...activityParams(module, rid), ...v.params]).map((r) => r.id);
      return listRecords(ctx, target, { ids, page, pageSize: 20, sort: [{ field: target === 'tasks' ? 'due_date' : 'start_at', dir: 'desc' }] });
    }
    if (getField(target, field)?.options.module !== module) throw notFound();
    return listRecords(ctx, target, { filter: { logic: 'and', rules: [{ field, op: 'any', value: [rid] }] }, page, pageSize: 20, sort: [{ field: 'created_at', dir: 'desc' }] });
  });
  api.post('/records/:module/:id/transition', async (req: any) => { const b = parse(z.object({ transition: z.string().max(60), values: z.record(z.string(), z.any()).optional(), note: z.string().max(20000).optional(), checked: z.array(z.string()).optional() }), req.body); runTransition(req.ctx, req.params.module, num(req.params.id), b.transition, b); return { ok: true }; });
  api.post('/records/:module/:id/submit', async (req: any) => { const rid = num(req.params.id); needRecord(req.ctx, req.params.module, rid, 'edit'); submitForApproval(req.ctx, req.params.module, rid, req.body?.processId); return { ok: true }; });
  api.post('/records/:module/:id/follow', async (req: any) => {
    const rid = num(req.params.id);
    needRecord(req.ctx, req.params.module, rid);
    if (req.body?.on === false) db.run('DELETE FROM follows WHERE user_id = ? AND record_id = ?', [req.ctx.user.id, rid]);
    else db.run('INSERT OR IGNORE INTO follows (user_id, record_id, module) VALUES (?, ?, ?)', [req.ctx.user.id, rid, req.params.module]);
    return { ok: true };
  });
  api.put('/records/:module/:id/members', async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module, rid = num(req.params.id);
    needRecord(ctx, module, rid, 'edit');
    const list = parse(z.array(z.object({ user_id: id, access: z.enum(['read', 'edit']), role: text(60).default(''), split: z.number().min(0).max(100).default(0) })).max(50), req.body);
    if (list.some((m) => !usersById().get(m.user_id)?.active)) throw bad('Choose active people only');
    if (list.reduce((n, m) => n + m.split, 0) > 100) throw bad('Revenue shares add up to more than 100%');
    const before = new Set(db.all('SELECT user_id FROM record_members WHERE record_id = ?', [rid]).map((r) => r.user_id));
    const rec = load(module, rid)!;
    db.tx(() => {
      db.run('DELETE FROM record_members WHERE record_id = ?', [rid]);
      for (const m of list) db.insert('record_members', { record_id: rid, module, ...m });
      audit(ctx, 'record.share', { module, recordId: rid, name: rec.name, details: { people: list.map((m) => `${userName(m.user_id)} (${m.access === 'edit' ? 'can edit' : 'can view'})`) } });
      notify(list.map((m) => m.user_id).filter((u) => !before.has(u)), 'assigned', `${ctx.user.name} added you to ${rec.name}`, { module, recordId: rid, except: ctx.user.id });
    });
    return { ok: true };
  });
  api.put('/records/deals/:id/roles', async (req: any) => {
    const rid = num(req.params.id);
    needRecord(req.ctx, 'deals', rid, 'edit');
    const list = parse(z.array(z.object({ contact_id: id, role: text(60).default('') })).max(50), req.body);
    for (const c of list) needRecord(req.ctx, 'contacts', c.contact_id);
    db.tx(() => { db.run('DELETE FROM contact_roles WHERE record_id = ?', [rid]); for (const c of list) db.run('INSERT OR REPLACE INTO contact_roles (record_id, contact_id, role) VALUES (?, ?, ?)', [rid, c.contact_id, c.role]); });
    return { ok: true };
  });
  api.post('/activities/:module/:id/complete', async (req: any) => { if (!ACTIVITIES.includes(req.params.module)) throw notFound(); completeActivity(req.ctx, req.params.module, num(req.params.id), req.body?.done !== false); return { ok: true }; });

  /* ---------- leads ---------- */
  api.get('/leads/:id/conversion', async (req: any) => { needRecord(req.ctx, 'leads', num(req.params.id)); return conversionMatches(req.ctx, num(req.params.id)); });
  api.post('/leads/:id/convert', async (req: any) => {
    const b = parse(z.object({ accountId: maybeId, contactId: maybeId, createDeal: z.boolean().default(false), dealName: text().optional(), amount: z.number().min(0).nullish(), closeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), pipeline: text().optional(), stage: text().optional(), ownerId: id.optional() }), req.body);
    return convertLead(req.ctx, num(req.params.id), b as any);
  });

  /* ---------- many records at once ---------- */
  api.post('/records/:module/bulk', async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module;
    const b = parse(z.object({ action: z.enum(['update', 'delete', 'owner', 'tags_add', 'tags_remove', 'restore', 'purge', 'enrol', 'macro', 'campaign', 'convert']), select: selection, values: z.record(z.string(), z.any()).optional(), ownerId: id.optional(), tags: z.array(z.string().trim().min(1).max(60)).max(20).optional(), targetId: id.optional(), withOpen: z.boolean().optional(), deleted: z.boolean().optional() }), req.body);
    const m = getModule(module);
    const bin = b.action === 'restore' || b.action === 'purge';
    need(ctx, module, b.action === 'delete' || bin ? 'delete' : b.action === 'campaign' ? 'read' : 'edit');
    const ids = await resolveSelection(ctx, module, { ids: b.select.ids, query: b.select.query ? { ...(b.select.query as ListQuery), deleted: bin } : undefined });
    if (ids.length > BULK_FREE && !isAdmin(ctx, 'bulk')) throw forbidden(`You can change up to ${BULK_FREE} records at a time`);
    const progress = ids.length > 200 ? (n: number) => emit({ type: 'progress', userId: ctx.user.id, data: { label: `Updating ${m.plural.toLowerCase()}`, done: n, total: ids.length } }) : undefined;
    const quiet = { bulk: ids.length > 1 };
    let r: BulkResult;
    switch (b.action) {
      case 'update':
        if (!Object.keys(b.values ?? {}).length) throw bad('Choose a field to change');
        r = await eachRecord(ids, (x) => void updateRecord(ctx, module, x, b.values, quiet), progress); break;
      case 'owner': {
        const to = usersById().get(b.ownerId ?? 0);
        if (!to?.active) throw bad('Choose the new owner');
        r = await eachRecord(ids, (x) => {
          updateRecord(ctx, module, x, { owner_id: to.id }, quiet);
          if (b.withOpen) for (const a of ACTIVITIES) for (const t of db.all(`SELECT id FROM ${table(a)} WHERE related_id = ? AND deleted_at IS NULL AND status NOT IN ('Completed', 'Held', 'Cancelled')`, [x])) if (canRecord(ctx, a, t.id, 'edit')) updateRecord(ctx, a, t.id, { owner_id: to.id }, quiet);
        }, progress);
        if (r.done) notify([to.id], 'assigned', `${ctx.user.name} assigned you ${r.done} ${(r.done === 1 ? m.label : m.plural).toLowerCase()}`, { module, except: ctx.user.id });
        break;
      }
      case 'tags_add': case 'tags_remove':
        if (!b.tags?.length) throw bad('Choose a tag');
        r = await eachRecord(ids, (x) => { needRecord(ctx, module, x, 'edit'); if (b.action === 'tags_add') addTags(module, x, b.tags!); else db.run(`DELETE FROM record_tags WHERE record_id = ? AND tag_id IN (SELECT id FROM tags WHERE name IN (${marks(b.tags!.length)}))`, [x, ...b.tags!]); }, progress); break;
      case 'enrol':
        if (!b.targetId) throw bad('Choose a cadence');
        r = await eachRecord(ids, (x) => { needRecord(ctx, module, x, 'edit'); if (!enrol(ctx, b.targetId!, module, x)) throw bad('Already in this cadence'); }, progress); break;
      case 'macro': {
        const mac = db.get("SELECT * FROM macros WHERE id = ? AND module = ? AND kind = 'macro' AND (shared = 1 OR user_id = ?)", [b.targetId ?? 0, module, ctx.user.id]);
        if (!mac) throw notFound('That macro no longer exists');
        r = await eachRecord(ids, (x) => { needRecord(ctx, module, x, 'edit'); runActions(ctx, module, x, json(mac.actions, []), { source: `macro:${mac.name}`, userId: ctx.user.id }); }, progress);
        audit(ctx, 'macro.run', { module, name: mac.name, details: { records: r.done } });
        break;
      }
      case 'campaign': {
        needRecord(ctx, 'campaigns', b.targetId ?? 0);
        r = await eachRecord(ids, (x) => { needRecord(ctx, module, x); db.run('INSERT OR IGNORE INTO campaign_members (campaign_id, record_id, module, added_at) VALUES (?, ?, ?, ?)', [b.targetId!, x, module, now()]); }, progress); break;
      }
      case 'convert':
        if (module !== 'leads') throw bad('Only leads can be converted');
        r = await eachRecord(ids, (x) => void convertLead(ctx, x, { createDeal: !!b.values?.createDeal }), progress); break;
      case 'delete': { r = { done: 0, failed: 0, errors: [] }; for (let i = 0; i < ids.length; i += 200) { const n = deleteRecords(ctx, module, ids.slice(i, i + 200)); r.done += n; r.failed += Math.min(200, ids.length - i) - n; progress?.(Math.min(ids.length, i + 200)); await new Promise((f) => setImmediate(f)); } break; }
      case 'restore': { const n = restoreRecords(ctx, module, ids); r = { done: n, failed: ids.length - n, errors: [] }; break; }
      case 'purge': { let n = 0; for (let i = 0; i < ids.length; i += 200) { n += purgeRecords(ctx, module, ids.slice(i, i + 200)); await new Promise((f) => setImmediate(f)); } r = { done: n, failed: ids.length - n, errors: [] }; break; }
    }
    if (ids.length > 1) audit(ctx, `bulk.${b.action}`, { module, name: m.plural, details: { selected: ids.length, changed: r!.done, values: b.action === 'update' ? Object.keys(b.values!) : undefined } });
    afterBulk(ctx, module);
    return r!;
  });

  /* ---------- notes ---------- */
  api.post('/records/:module/:id/notes', async (req: any) => {
    const b = parse(z.object({ body: z.string().trim().min(1).max(20000), internal: z.boolean().default(true) }), req.body);
    return { id: addNote(req.ctx, req.params.module, num(req.params.id), b.body, { internal: b.internal }) };
  });
  api.patch('/notes/:id', async (req: any) => {
    const b = parse(z.object({ body: z.string().trim().min(1).max(20000).optional(), pinned: z.boolean().optional() }), req.body);
    const n = noteFor(req.ctx, num(req.params.id), b.body !== undefined);
    if (b.pinned !== undefined) needRecord(req.ctx, n.module, n.record_id, 'edit');
    db.update('notes', n.id, { ...(b.body !== undefined ? { body: b.body, updated_at: now() } : {}), ...(b.pinned !== undefined ? { pinned: b.pinned } : {}) });
    if (b.body !== undefined) audit(req.ctx, 'note.edit', { module: n.module, recordId: n.record_id, details: { was: n.body.slice(0, 2000) } });
    return { ok: true };
  });
  api.delete('/notes/:id', async (req: any) => { const n = noteFor(req.ctx, num(req.params.id), true); db.run('DELETE FROM notes WHERE id = ?', [n.id]); audit(req.ctx, 'note.delete', { module: n.module, recordId: n.record_id, details: { was: n.body.slice(0, 2000) } }); return { ok: true }; });

  /* ---------- files ---------- */
  api.post('/files', async (req: any) => {
    const f = await req.file();
    if (!f) throw bad('Choose a file');
    const fid = await saveStream(f.file, f.filename, req.ctx.user.id), x = getFile(fid)!;
    return { id: fid, name: x.name, size: x.size, mime: x.mime };
  });
  api.post('/records/:module/:id/files', async (req: any) => {
    const ctx: Ctx = req.ctx, module = req.params.module, rid = num(req.params.id);
    needRecord(ctx, module, rid, 'edit');
    const out: number[] = [];
    for await (const f of req.files()) {
      const fid = await saveStream(f.file, f.filename, ctx.user.id);
      out.push(db.insert('attachments', { file_id: fid, module, record_id: rid, user_id: ctx.user.id, created_at: now() }));
      audit(ctx, 'file.add', { module, recordId: rid, details: { file: getFile(fid)!.name } });
    }
    if (!out.length) throw bad('Choose a file');
    emit({ type: 'record', module, ids: [rid], by: ctx.user.id });
    return { ids: out };
  });
  api.delete('/attachments/:id', async (req: any) => {
    const a = db.get('SELECT a.*, f.name FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.id = ?', [num(req.params.id)]);
    if (!a) throw notFound();
    needRecord(req.ctx, a.module, a.record_id, 'edit');
    db.run('DELETE FROM attachments WHERE id = ?', [a.id]);
    audit(req.ctx, 'file.delete', { module: a.module, recordId: a.record_id, details: { file: a.name } });
    return { ok: true };
  });
  /** A file opens only for people who can see something it belongs to. */
  function fileAllowed(ctx: Ctx, f: any): boolean {
    if (f.user_id === ctx.user.id) return true;
    if (db.all('SELECT module, record_id FROM attachments WHERE file_id = ?', [f.id]).some((a) => canRecord(ctx, a.module, a.record_id))) return true;
    if (db.all("SELECT * FROM emails WHERE file_ids <> '[]' AND EXISTS (SELECT 1 FROM json_each(file_ids) WHERE value = ?)", [f.id]).some((e) => emailVisible(ctx, e))) return true;
    return !!db.get('SELECT 1 FROM documents d LEFT JOIN folders o ON o.id = d.folder_id WHERE (d.file_id = ? OR EXISTS (SELECT 1 FROM json_each(d.history) h WHERE json_extract(h.value, \'$.file_id\') = ?)) AND (o.shared = 1 OR o.owner_id = ? OR d.user_id = ?)', [f.id, f.id, ctx.user.id, ctx.user.id]);
  }
  api.get('/files/:id', async (req: any, reply) => {
    const f = getFile(num(req.params.id));
    if (!f || !fileAllowed(req.ctx, f)) throw notFound('That file does not exist or is not shared with you');
    return sendFile(reply, f, !!req.query.download);
  });
  api.get('/records/:module/:id/field-file/:key/:file', async (req: any, reply) => {
    const { module, key } = req.params, r = getRecord(req.ctx, module, num(req.params.id));
    const f = getFile(num(req.params.file));
    if (!f || getField(module, key)?.type !== 'file' || !(r[key] ?? []).some((x: any) => x.id === f.id)) throw notFound();
    return sendFile(reply, f, !!req.query.download);
  });

  /* ---------- privacy ---------- */
  api.get('/records/:module/:id/consents', async (req: any) => { needRecord(req.ctx, req.params.module, num(req.params.id)); return db.all('SELECT * FROM consents WHERE record_id = ? ORDER BY id DESC', [num(req.params.id)]).map((c) => ({ ...c, by: userName(c.user_id) })); });
  api.post('/records/:module/:id/consents', async (req: any) => { const b = parse(z.object({ purpose: z.string().trim().min(1).max(200), basis: z.string().trim().min(1).max(100), status: z.enum(['given', 'withdrawn']), note: text(1000).optional() }), req.body); addConsent(req.ctx, req.params.module, num(req.params.id), b); return { ok: true }; });
  api.get('/records/:module/:id/personal-data', async (req: any, reply) => { const d = personalData(req.ctx, req.params.module, num(req.params.id)); return reply.header('content-disposition', `attachment; filename="personal-data-${req.params.id}.json"`).type('application/json').send(JSON.stringify(d, null, 2)); });
  api.post('/records/:module/:id/erase', async (req: any) => { if (req.body?.confirm !== 'ERASE') throw bad('Type ERASE to confirm'); erasePerson(req.ctx, req.params.module, num(req.params.id)); return { ok: true }; });

  /* ---------- approvals, cadences ---------- */
  api.get('/approvals', async (req: any) => {
    const ctx: Ctx = req.ctx, box = String(req.query.box ?? 'mine');
    const rows = box === 'mine' ? db.all("SELECT a.*, p.name AS process FROM approvals a LEFT JOIN approval_processes p ON p.id = a.process_id WHERE a.status = 'pending' AND EXISTS (SELECT 1 FROM json_each(a.approvers) WHERE value = ?) ORDER BY a.id DESC LIMIT 200", [ctx.user.id])
      : box === 'sent' ? db.all('SELECT a.*, p.name AS process FROM approvals a LEFT JOIN approval_processes p ON p.id = a.process_id WHERE a.requested_by = ? ORDER BY a.id DESC LIMIT 200', [ctx.user.id])
        : db.all("SELECT a.*, p.name AS process FROM approvals a LEFT JOIN approval_processes p ON p.id = a.process_id WHERE a.status <> 'pending' AND EXISTS (SELECT 1 FROM json_each(a.decisions) d WHERE json_extract(d.value, '$.by') = ?) ORDER BY a.id DESC LIMIT 200", [ctx.user.id]);
    return rows.filter((a) => hasModule(a.module)).map((a) => ({ id: a.id, module: a.module, recordId: a.record_id, name: a.name, process: a.process ?? '', status: a.status, requestedBy: userName(a.requested_by), at: a.created_at, doneAt: a.done_at, waitingFor: json<number[]>(a.approvers, []).map((u) => userName(u)), decisions: json(a.decisions, []) }));
  });
  api.post('/approvals/:id', async (req: any) => { const b = parse(z.object({ decision: z.enum(['approve', 'reject', 'delegate', 'recall']), comment: z.string().max(5000).default(''), delegateTo: id.optional() }), req.body); decide(req.ctx, num(req.params.id), b.decision, b.comment, b.delegateTo); return { ok: true }; });
  api.post('/records/:module/:id/cadence', async (req: any) => {
    const b = parse(z.object({ cadenceId: id, stop: z.boolean().default(false) }), req.body), rid = num(req.params.id);
    needRecord(req.ctx, req.params.module, rid, 'edit');
    if (b.stop) stopCadences(req.ctx, rid, 'stopped by hand', b.cadenceId); else if (!enrol(req.ctx, b.cadenceId, req.params.module, rid)) throw bad('Already in this cadence');
    return { ok: true };
  });
  api.post('/records/:module/:id/macro/:macro', async (req: any) => {
    const ctx: Ctx = req.ctx, { module } = req.params, rid = num(req.params.id);
    needRecord(ctx, module, rid, 'edit');
    const mac = db.get("SELECT * FROM macros WHERE id = ? AND module = ? AND kind = 'macro' AND (shared = 1 OR user_id = ?)", [num(req.params.macro), module, ctx.user.id]);
    if (!mac) throw notFound('That button no longer exists');
    const done = runActions(ctx, module, rid, json(mac.actions, []), { source: `macro:${mac.name}`, userId: ctx.user.id });
    audit(ctx, 'macro.run', { module, recordId: rid, name: mac.name });
    return { done };
  });

  /* ---------- tags ---------- */
  api.get('/tags', async () => db.all('SELECT g.id, g.name, g.color, (SELECT COUNT(*) FROM record_tags rt WHERE rt.tag_id = g.id) AS uses FROM tags g ORDER BY g.name'));
  api.patch('/tags/:id', async (req: any) => {
    if (!isAdmin(req.ctx, 'customize')) throw forbidden();
    const b = parse(z.object({ name: z.string().trim().min(1).max(60).optional(), color: z.string().max(20).optional() }), req.body), t = num(req.params.id);
    const clash = b.name && db.get('SELECT id FROM tags WHERE name = ? AND id <> ?', [b.name, t]);
    if (clash) db.tx(() => { db.run('UPDATE OR IGNORE record_tags SET tag_id = ? WHERE tag_id = ?', [clash.id, t]); db.run('DELETE FROM tags WHERE id = ?', [t]); }); else db.update('tags', t, b);
    return { ok: true, merged: !!clash };
  });
  api.delete('/tags/:id', async (req: any) => { if (!isAdmin(req.ctx, 'customize')) throw forbidden(); db.run('DELETE FROM tags WHERE id = ?', [num(req.params.id)]); return { ok: true }; });
}

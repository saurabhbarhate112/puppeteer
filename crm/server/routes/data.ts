/** Getting data in and out: import, export, duplicates, recycle bin, shared documents, API description. */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { kindOf } from '../../shared/filter.ts';
import { config } from '../config.ts';
import { db, json, now } from '../db/index.ts';
import { getField, getModule, modules, table } from '../meta/service.ts';
import { can, fieldAccess, isAdmin, need, requireAdmin, userName, usersById, visibility, visibleModules, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { getFile, saveStream, toTemp } from '../core/files.ts';
import { purgeRecords, restoreRecords } from '../core/records.ts';
import { baseUrl, security } from '../core/settings.ts';
import { enqueue } from '../automation/jobs.ts';
import { dedupeRules, findDuplicates, mergeRecords } from '../features/dedupe.ts';
import { exportRecords, tableFile } from '../features/exporter.ts';
import { autoMap, defaultDateOrder, importable, parseFile, undoImport } from '../features/importer.ts';
import { id, maybeId, name, num, parse, text, z } from '../http.ts';
import { listQuery, sendFile } from './records.ts';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const safe = (s: string) => s.replace(/[^\w .-]/g, '_');

export default async function data(api: FastifyInstance): Promise<void> {
  /** Stream a temporary file and delete it afterwards. */
  const give = (reply: any, file: string, label: string, format: 'csv' | 'xlsx') => {
    const s = fs.createReadStream(file);
    s.on('close', () => fs.rmSync(file, { force: true }));
    return reply.type(format === 'csv' ? 'text/csv; charset=utf-8' : XLSX).header('content-disposition', `attachment; filename="${safe(label)}.${format}"`).send(s);
  };

  /* ---------- export ---------- */
  api.post('/export/:module', { config: { reads: true } }, async (req: any, reply) => {
    const ctx: Ctx = req.ctx, m = getModule(req.params.module);
    need(ctx, m.key, 'export');
    if (security().exportAdminsOnly && !isAdmin(ctx)) throw forbidden('Only administrators can export data');
    const b = parse(z.object({ query: listQuery.default({} as any), format: z.enum(['csv', 'xlsx']).default('csv'), columns: z.array(z.string().max(130)).max(200).optional() }), req.body);
    const f = await exportRecords(ctx, m.key, b.query as any, b.format, b.columns);
    audit(ctx, 'data.export', { module: m.key, details: { records: f.count, format: b.format } });
    return give(reply, f.file, `${m.plural} ${now().slice(0, 10)}`, b.format);
  });

  /* ---------- import ---------- */
  const upload = (key: string) => { if (!/^[0-9a-f-]{36}(\.\w+)?$/.test(key)) throw notFound(); const f = path.join(config.tmpDir, key); if (!fs.existsSync(f)) throw bad('That upload has expired. Choose the file again.'); return f; };
  api.post('/import/:module/upload', async (req: any) => {
    const ctx: Ctx = req.ctx, { module } = req.params;
    need(ctx, module, 'import');
    const f = await req.file();
    if (!f) throw bad('Choose a CSV or Excel file');
    const tmp = await toTemp(f.file), key = path.basename(tmp);
    try {
      const t = await parseFile(tmp, f.filename);
      db.run("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [`upload:${key}`, JSON.stringify({ user: ctx.user.id, name: f.filename, module })]);
      return {
        key, name: f.filename, headers: t.headers, total: t.rows.length, sample: t.rows.slice(0, 5).map((r) => r.map((v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v === null || v === undefined ? '' : String(v)))), mapping: autoMap(ctx, module, t.headers), dateOrder: defaultDateOrder(),
        fields: [...(getModule(module).features.person ? [{ key: '_full_name', label: 'Full name (split automatically)', required: false, type: 'text' }] : []), ...importable(ctx, module).map((x) => ({ key: x.key, label: x.label, required: x.required, type: x.type })), { key: 'tags', label: 'Tags', required: false, type: 'text' }],
        match: importable(ctx, module).filter((x) => !x.encrypted && (['email', 'phone', 'autonumber'].includes(x.type) || x.unique || ['name', 'code', 'website'].includes(x.key))).map((x) => ({ key: x.key, label: x.label })),
      };
    } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  });
  api.post('/import/:module/start', async (req: any) => {
    const ctx: Ctx = req.ctx, { module } = req.params;
    need(ctx, module, 'import');
    const b = parse(z.object({ key: z.string(), mapping: z.record(z.string(), z.string().max(80)), mode: z.enum(['create', 'update', 'upsert', 'skip']).default('upsert'), matchBy: z.string().max(80).default(''), dateOrder: z.enum(['dmy', 'mdy', 'ymd']).default('dmy'), createLinked: z.boolean().default(true), runAutomation: z.boolean().default(false), assign: z.union([z.literal('me'), z.literal('rules'), z.literal('column'), id]).default('me'), tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]) }), req.body);
    upload(b.key);
    const u = json<any>(db.value('SELECT value FROM settings WHERE key = ?', [`upload:${b.key}`]), null);
    if (!u || u.user !== ctx.user.id || u.module !== module) throw notFound('That upload has expired. Choose the file again.');
    const ok = new Set(['_full_name', 'tags', ...importable(ctx, module).map((x) => x.key)]), used = Object.values(b.mapping).filter(Boolean);
    if (!used.length || used.some((k) => !ok.has(k))) throw bad('Match at least one column to a field');
    if (new Set(used).size !== used.length) throw bad('Two columns are matched to the same field');
    if (b.mode !== 'create' && !b.matchBy) throw bad('Choose how to recognise records you already have');
    if (b.mode !== 'create' && !used.includes(b.matchBy)) throw bad(`Match a column to “${getField(module, b.matchBy)?.label ?? b.matchBy}”, which is used to recognise existing records`);
    if (['update', 'upsert'].includes(b.mode)) need(ctx, module, 'edit');
    if (b.mode !== 'update') need(ctx, module, 'create');
    if (typeof b.assign === 'number' && !usersById().get(b.assign)?.active) throw bad('Choose an active owner');
    const { key, ...o } = b;
    const iid = db.tx(() => { db.run('DELETE FROM settings WHERE key = ?', [`upload:${key}`]); return db.insert('imports', { module, file_name: u.name, user_id: ctx.user.id, status: 'queued', options: JSON.stringify({ ...o, file: key }), created_at: now() }); });
    enqueue('import.run', { id: iid }, { maxAttempts: 1 });
    return { id: iid };
  });
  const view = (i: any) => ({ id: i.id, module: i.module, file: i.file_name, by: userName(i.user_id), mine: i.user_id, status: i.status, total: i.total, created: i.created, updated: i.updated, skipped: i.skipped, failed: i.failed, at: i.created_at, done: i.done_at });
  api.get('/imports', async (req: any) => db.all('SELECT * FROM imports WHERE user_id = ? OR ? ORDER BY id DESC LIMIT 100', [req.ctx.user.id, isAdmin(req.ctx, 'data')]).map(view));
  const mine = (ctx: Ctx, iid: number) => { const i = db.get('SELECT * FROM imports WHERE id = ?', [iid]); if (!i || (i.user_id !== ctx.user.id && !isAdmin(ctx, 'data'))) throw notFound(); return i; };
  api.get('/imports/:id', async (req: any) => { const i = mine(req.ctx, num(req.params.id)); return { ...view(i), errors: json<any[]>(i.errors, []).slice(0, 200) }; });
  api.get('/imports/:id/errors.csv', async (req: any, reply) => { const i = mine(req.ctx, num(req.params.id)); return give(reply, await tableFile([['Row', 'Problem'], ...json<any[]>(i.errors, []).map((e) => [e.row, e.message])], 'csv'), `${i.file_name} problems`, 'csv'); });
  api.post('/imports/:id/cancel', async (req: any) => { const i = mine(req.ctx, num(req.params.id)); if (!['queued', 'running'].includes(i.status)) throw bad('This import has already finished'); db.run("UPDATE imports SET status = 'cancelled' WHERE id = ?", [i.id]); return { ok: true }; });
  api.post('/imports/:id/undo', async (req: any) => { mine(req.ctx, num(req.params.id)); return { removed: undoImport({ ...req.ctx, perms: isAdmin(req.ctx, 'data') ? { ...req.ctx.perms, admin: { ...req.ctx.perms.admin, setup: true } } : req.ctx.perms }, num(req.params.id)) }; });
  /** An empty spreadsheet with the right column names. */
  api.get('/import/:module/template', async (req: any, reply) => { need(req.ctx, req.params.module, 'import'); const m = getModule(req.params.module); return give(reply, await tableFile([importable(req.ctx, m.key).filter((x) => x.key !== 'created_at').map((x) => x.label)], 'xlsx'), `${m.plural} template`, 'xlsx'); });

  /* ---------- duplicates ---------- */
  api.get('/duplicates/:module', async (req: any) => { need(req.ctx, req.params.module, 'read'); const rules = dedupeRules(req.params.module).map((r) => ({ key: r.key, label: r.label })); const by = String(req.query.by || rules[0]?.key || ''); return { rules, by, groups: by ? await findDuplicates(req.ctx, req.params.module, by) : [] }; });
  api.post('/duplicates/:module/merge', async (req: any) => { const b = parse(z.object({ master: id, others: z.array(id).min(1).max(9), values: z.record(z.string(), z.any()).default({}) }), req.body); mergeRecords(req.ctx, req.params.module, b.master, b.others, b.values); return { id: b.master }; });

  /* ---------- recycle bin ---------- */
  api.get('/recycle-bin', async (req: any) => {
    const ctx: Ctx = req.ctx, q = String(req.query.q ?? '').trim().slice(0, 100), only = String(req.query.module ?? '');
    const list = visibleModules(ctx).filter((m) => can(ctx, m.key, 'delete') && (!only || m.key === only));
    if (!list.length) return { rows: [], keepDays: 60 };
    const params: any[] = [];
    const sql = list.map((m) => { const v = visibility(ctx, m.key, 'edit'); if (q) params.push(`%${q.replace(/[%_\\]/g, '\\$&')}%`); params.push(...v.params); return `SELECT * FROM (SELECT t.id, '${m.key}' AS module, t.name, t.deleted_at, t.deleted_by FROM ${table(m.key)} t WHERE t.deleted_at IS NOT NULL${q ? " AND t.name LIKE ? ESCAPE '\\'" : ''} AND ${v.sql} ORDER BY t.deleted_at DESC LIMIT 200)`; }).join(' UNION ALL ');
    return { rows: db.all(`SELECT * FROM (${sql}) ORDER BY deleted_at DESC LIMIT 200`, params).map((r) => ({ id: r.id, module: r.module, name: r.name, at: r.deleted_at, by: userName(r.deleted_by) })), keepDays: 60 };
  });
  const picks = z.array(z.object({ module: z.string(), id })).min(1).max(500);
  const byModule = (list: { module: string; id: number }[]) => { const m = new Map<string, number[]>(); for (const x of list) m.set(x.module, [...(m.get(x.module) ?? []), x.id]); return m; };
  api.post('/recycle-bin/restore', async (req: any) => { let n = 0; for (const [m, ids] of byModule(parse(picks, req.body?.items))) n += restoreRecords(req.ctx, m, ids); return { restored: n }; });
  api.post('/recycle-bin/purge', async (req: any) => {
    const ctx: Ctx = req.ctx;
    requireAdmin(ctx, 'data');
    let n = 0;
    if (req.body?.all) {
      for (const m of modules()) for (;;) { const ids = db.all(`SELECT id FROM ${table(m.key)} WHERE deleted_at IS NOT NULL LIMIT 500`).map((r) => r.id); if (!ids.length) break; n += purgeRecords(ctx, m.key, ids); await new Promise((r) => setImmediate(r)); }
    } else for (const [m, ids] of byModule(parse(picks, req.body?.items))) n += purgeRecords(ctx, getModule(m).key, db.all(`SELECT id FROM ${table(m)} WHERE deleted_at IS NOT NULL AND id IN (SELECT value FROM json_each(?))`, [JSON.stringify(ids)]).map((r) => r.id));
    return { removed: n };
  });

  /* ---------- shared documents ---------- */
  const folder = (ctx: Ctx, fid: number) => { const f = db.get('SELECT * FROM folders WHERE id = ? AND (shared = 1 OR owner_id = ?)', [fid, ctx.user.id]); if (!f) throw notFound('That folder no longer exists'); return f; };
  const doc = (ctx: Ctx, did: number) => { const d = db.get('SELECT * FROM documents WHERE id = ?', [did]); if (!d) throw notFound('That document no longer exists'); folder(ctx, d.folder_id); return d; };
  const owns = (ctx: Ctx, x: any) => { if ((x.user_id ?? x.owner_id) !== ctx.user.id && !isAdmin(ctx, 'data')) throw forbidden('Only the person who added this, or an administrator, can change it'); };
  api.get('/library', async (req: any) => {
    const ctx: Ctx = req.ctx, q = String(req.query.q ?? '').trim().slice(0, 100);
    const folders = db.all('SELECT f.*, (SELECT COUNT(*) FROM documents d WHERE d.folder_id = f.id) AS count FROM folders f WHERE f.shared = 1 OR f.owner_id = ? ORDER BY f.name', [ctx.user.id]);
    const fid = Number(req.query.folder) || null;
    if (fid) folder(ctx, fid);
    const docs = db.all(`SELECT d.*, f.size, f.mime FROM documents d JOIN files f ON f.id = d.file_id WHERE d.folder_id IN (SELECT id FROM folders WHERE shared = 1 OR owner_id = ?)${fid ? ' AND d.folder_id = ?' : ''}${q ? " AND (d.name LIKE ? ESCAPE '\\' OR d.description LIKE ? ESCAPE '\\')" : ''} ORDER BY d.updated_at DESC LIMIT 300`, [ctx.user.id, ...(fid ? [fid] : []), ...(q ? Array(2).fill(`%${q.replace(/[%_\\]/g, '\\$&')}%`) : [])]);
    return { folders: folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id, shared: !!f.shared, count: f.count, canEdit: f.owner_id === ctx.user.id || isAdmin(ctx, 'data') })), documents: docs.map((d) => ({ id: d.id, folderId: d.folder_id, name: d.name, description: d.description, version: d.version, size: d.size, mime: d.mime, by: userName(d.user_id), updated: d.updated_at, canEdit: d.user_id === ctx.user.id || isAdmin(ctx, 'data'), history: json<any[]>(d.history, []).map((h, i) => ({ version: i + 1, at: h.at, by: userName(h.by) })) })) };
  });
  const fbody = z.object({ name, parentId: maybeId, shared: z.boolean().default(true) });
  api.post('/library/folders', async (req: any) => { const b = parse(fbody, req.body); if (b.parentId) folder(req.ctx, b.parentId); return { id: db.insert('folders', { name: b.name, parent_id: b.parentId, shared: b.shared, owner_id: req.ctx.user.id, created_at: now() }) }; });
  api.put('/library/folders/:id', async (req: any) => { const f = folder(req.ctx, num(req.params.id)), b = parse(fbody, req.body); owns(req.ctx, f); if (b.parentId === f.id) throw bad('A folder cannot sit inside itself'); if (b.parentId) folder(req.ctx, b.parentId); db.update('folders', f.id, { name: b.name, parent_id: b.parentId, shared: b.shared }); return { ok: true }; });
  api.delete('/library/folders/:id', async (req: any) => { const f = folder(req.ctx, num(req.params.id)); owns(req.ctx, f); if (db.get('SELECT 1 FROM documents WHERE folder_id = ? UNION ALL SELECT 1 FROM folders WHERE parent_id = ?', [f.id, f.id])) throw bad('Empty the folder first'); db.run('DELETE FROM folders WHERE id = ?', [f.id]); return { ok: true }; });
  api.post('/library/upload', async (req: any) => {
    const ctx: Ctx = req.ctx, fid = Number(req.query.folder) || db.value<number>('SELECT id FROM folders WHERE shared = 1 ORDER BY id LIMIT 1'), ids: number[] = [];
    if (!fid) throw bad('Create a folder first');
    folder(ctx, fid);
    for await (const p of req.files({ limits: { files: 20 } })) { const file = await saveStream(p.file, p.filename, ctx.user.id); ids.push(db.insert('documents', { folder_id: fid, file_id: file, name: String(p.filename).slice(0, 200), user_id: ctx.user.id, created_at: now(), updated_at: now() })); audit(ctx, 'document.add', { name: p.filename }); }
    if (!ids.length) throw bad('Choose a file');
    return { ids };
  });
  api.post('/library/documents/:id/version', async (req: any) => {
    const ctx: Ctx = req.ctx, d = doc(ctx, num(req.params.id)), p = await req.file();
    if (!p) throw bad('Choose a file');
    const file = await saveStream(p.file, p.filename, ctx.user.id), history = [...json<any[]>(d.history, []), { file_id: d.file_id, at: d.updated_at, by: d.user_id }];
    db.update('documents', d.id, { file_id: file, version: d.version + 1, history: JSON.stringify(history), updated_at: now() });
    audit(ctx, 'document.version', { name: d.name });
    return { version: d.version + 1 };
  });
  api.put('/library/documents/:id', async (req: any) => { const d = doc(req.ctx, num(req.params.id)), b = parse(z.object({ name, description: text(1000).default(''), folderId: id }), req.body); owns(req.ctx, d); folder(req.ctx, b.folderId); db.update('documents', d.id, { name: b.name, description: b.description, folder_id: b.folderId }); return { ok: true }; });
  api.delete('/library/documents/:id', async (req: any) => { const d = doc(req.ctx, num(req.params.id)); owns(req.ctx, d); db.run('DELETE FROM documents WHERE id = ?', [d.id]); audit(req.ctx, 'document.delete', { name: d.name }); return { ok: true }; });
  api.get('/library/documents/:id/file', async (req: any, reply) => { const d = doc(req.ctx, num(req.params.id)), v = Number(req.query.version), h = v && v < d.version ? json<any[]>(d.history, [])[v - 1] : null; return sendFile(reply, getFile(h ? h.file_id : d.file_id), !!req.query.download, d.name); });

  /* ---------- description of the API, built from the live set-up ---------- */
  api.get('/openapi.json', async (req: any) => {
    const ctx: Ctx = req.ctx, kinds: Record<string, any> = { number: { type: 'number' }, boolean: { type: 'boolean' }, date: { type: 'string', format: 'date' }, datetime: { type: 'string', format: 'date-time' }, multi: { type: 'array', items: { type: 'string' } }, ref: { type: 'integer' }, user: { type: 'integer' } };
    const mods = visibleModules(ctx), paths: any = {}, schemas: any = { Error: { type: 'object', properties: { error: { type: 'string' }, fields: { type: 'object', additionalProperties: { type: 'string' } } } } };
    const ok = (schema: any) => ({ 200: { description: 'OK', content: { 'application/json': { schema } } }, 400: { description: 'Something in the request is not valid', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } } });
    const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
    for (const m of mods) {
      const ref = { $ref: `#/components/schemas/${m.key}` };
      schemas[m.key] = { type: 'object', title: m.label, required: m.fields.filter((f) => f.required && !f.readonly).map((f) => f.key), properties: Object.fromEntries([['id', { type: 'integer', readOnly: true }], ...m.fields.filter((f) => fieldAccess(ctx, m.key, f.key) !== 'hidden').map((f) => [f.key, { ...(kinds[kindOf(f.type, f.options.result)] ?? { type: 'string' }), description: f.label, ...(f.readonly || fieldAccess(ctx, m.key, f.key) === 'readonly' ? { readOnly: true } : {}), ...(f.type === 'picklist' && f.options.options?.length && f.options.options.length < 60 ? { enum: f.options.options.map((o) => o.value) } : {}) }])]) };
      paths[`/records/${m.key}/query`] = { post: { tags: [m.plural], summary: `Find ${m.plural.toLowerCase()}`, requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Query' } } } }, responses: ok({ type: 'object', properties: { rows: { type: 'array', items: ref }, hasMore: { type: 'boolean' } } }) } };
      paths[`/records/${m.key}`] = { post: { tags: [m.plural], summary: `Add a ${m.label.toLowerCase()}`, requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { values: ref, tags: { type: 'array', items: { type: 'string' } } } } } } }, responses: ok({ type: 'object', properties: { id: { type: 'integer' } } }) } };
      paths[`/records/${m.key}/{id}`] = { get: { tags: [m.plural], summary: `Read a ${m.label.toLowerCase()}`, parameters: [idParam, { name: 'plain', in: 'query', description: '1 returns only the record', schema: { type: 'string' } }], responses: ok(ref) }, patch: { tags: [m.plural], summary: `Change a ${m.label.toLowerCase()}`, parameters: [idParam], requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { values: ref } } } } }, responses: ok(ref) }, delete: { tags: [m.plural], summary: `Move a ${m.label.toLowerCase()} to the recycle bin`, parameters: [idParam], responses: ok({ type: 'object' }) } };
    }
    schemas.Query = { type: 'object', properties: { filter: { type: 'object', example: { logic: 'and', rules: [{ field: 'name', op: 'contains', value: 'acme' }] } }, q: { type: 'string', description: 'Words to search for' }, sort: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, dir: { enum: ['asc', 'desc'] } } } }, columns: { type: 'array', items: { type: 'string' } }, page: { type: 'integer' }, pageSize: { type: 'integer', maximum: 200 } } };
    return { openapi: '3.1.0', info: { title: 'Hearth CRM API', version: config.version, description: 'Sign requests with an API key from My settings: Authorization: Bearer hc_…' }, servers: [{ url: `${baseUrl()}/api` }], security: [{ key: [] }], components: { securitySchemes: { key: { type: 'http', scheme: 'bearer' } }, schemas }, paths };
  });
}

/** Shaping the CRM without code: list views, modules, fields, layouts, rules, pipelines, menus. */
import type { FastifyInstance } from 'fastify';
import type { FieldDef, FieldType } from '../../shared/types.ts';
import { db, json, q as ident } from '../db/index.ts';
import { checkOptions, createField, createModule, deleteField, deleteModule, fieldMap, getField, getModule, hasModule, invalidateMeta, layoutsOf, modules, picklistSets, pipelines, table } from '../meta/service.ts';
import { renameOptions } from '../meta/rename.ts';
import { invalidateAccess, isAdmin, need, requireAdmin, systemCtx, userName, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { emit } from '../core/bus.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { column, compileFilter } from '../core/query.ts';
import { checkFormula, recalc, refreshRollup } from '../core/records.ts';
import { invalidateBlueprints } from '../automation/blueprint.ts';
import { invalidateWorkflows } from '../automation/workflows.ts';
import { invalidateApprovals } from '../automation/approvals.ts';
import { invalidateTerritories } from '../features/events.ts';
import { filter, id, name, num, parse, text, z } from '../http.ts';

const key = z.string().max(80);
const color = z.string().max(20).optional();
const TYPES = ['text', 'textarea', 'email', 'phone', 'url', 'number', 'decimal', 'currency', 'percent', 'date', 'datetime', 'boolean', 'picklist', 'multipicklist', 'lookup', 'user', 'autonumber', 'formula', 'rollup', 'subform', 'file'] as const;
const option = z.object({ value: z.string().trim().min(1).max(120), color, inactive: z.boolean().optional(), was: z.string().max(120).optional() });
const options = z.object({
  options: z.array(option).max(500).optional(), setId: id.nullish(), module: key.optional(), lookupFilter: filter.nullish(), formula: z.string().max(4000).optional(), result: z.enum(['number', 'currency', 'percent', 'text', 'date', 'boolean']).optional(),
  rollup: z.object({ module: key, lookup: key, fn: z.enum(['count', 'sum', 'avg', 'min', 'max']), field: key.optional(), filter: filter.nullish() }).optional(), prefix: text(20).optional(), digits: z.number().int().min(1).max(12).optional(), next: z.number().int().min(1).optional(),
  dependsOn: key.nullish(), dependency: z.record(z.string(), z.array(z.string())).nullish(), columns: z.array(z.object({ key: z.string().max(40).default(''), label: z.string().trim().min(1).max(60), type: z.enum(['text', 'number', 'currency', 'date', 'picklist', 'boolean']), options: z.array(z.string()).max(100).optional() })).max(15).optional(),
  decimals: z.number().int().min(0).max(6).optional(), min: z.number().nullish(), max: z.number().nullish(), maxLength: z.number().int().min(1).max(100000).nullish(), colored: z.boolean().optional(),
});
const clean = (o: any): any => { const x: any = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined)); if (x.options) x.options = x.options.map(({ was: _w, ...r }: any) => r); if (x.columns) { let n = Math.max(0, ...x.columns.map((c: any) => Number(/^c(\d+)$/.exec(c.key)?.[1] ?? 0))); x.columns = x.columns.map((c: any) => ({ ...c, key: c.key || `c${++n}` })); } return x; };

export default async function customize(api: FastifyInstance): Promise<void> {
  const admin = (req: any): Ctx => { requireAdmin(req.ctx, 'customize'); return req.ctx; };
  const changed = (ctx: Ctx, what: string, module: string | undefined, label: string, details?: any) => { invalidateMeta(); audit(ctx, what, { module, name: label, details }); emit({ type: 'meta' }); };
  const pairs = (l: { value: string; was?: string }[]) => l.filter((x) => x.was && x.was !== x.value).map((x) => ({ from: x.was!, to: x.value }));
  const refreshRules = () => { invalidateMeta(); invalidateWorkflows(); invalidateBlueprints(); invalidateApprovals(); invalidateAccess(); invalidateTerritories(); };

  /* ---------- list views ---------- */
  const vbody = z.object({ name, shared: z.boolean().default(false), kind: z.enum(['table', 'kanban', 'chart', 'split', 'calendar']).default('table'), filter: filter.nullish(), columns: z.array(z.string().max(130)).min(1).max(40), sort: z.array(z.object({ field: z.string().max(130), dir: z.enum(['asc', 'desc']) })).max(3).default([]), group: key.nullish() });
  const vview = (ctx: Ctx, v: any) => ({ id: v.id, name: v.name, kind: v.kind, shared: !!v.shared, system: !!v.system, filter: json(v.filter, { logic: 'and', rules: [] }), columns: json<string[]>(v.columns, []), sort: json(v.sort, []), group: v.group_field, by: userName(v.owner_id), canEdit: v.owner_id === ctx.user.id || isAdmin(ctx, 'customize') });
  api.get('/views/:module', async (req: any) => { need(req.ctx, req.params.module, 'read'); return db.all('SELECT * FROM views WHERE module = ? AND (shared = 1 OR owner_id = ?) ORDER BY system DESC, position, id', [req.params.module, req.ctx.user.id]).map((v) => vview(req.ctx, v)); });
  const saveView = (ctx: Ctx, module: string, raw: any) => {
    const b = parse(vbody, raw);
    compileFilter(module, b.filter, ctx);
    for (const c of b.columns) if (c !== 'tags') column(ctx, module, c);
    if (b.shared && !isAdmin(ctx, 'customize') && !isAdmin(ctx, 'reports')) throw forbidden('Only administrators can share views with everyone');
    return { name: b.name, shared: b.shared, kind: b.kind, filter: JSON.stringify(b.filter ?? { logic: 'and', rules: [] }), columns: JSON.stringify(b.columns), sort: JSON.stringify(b.sort), group_field: b.group ?? null };
  };
  api.post('/views/:module', async (req: any) => { const { module } = req.params; need(req.ctx, module, 'read'); return { id: db.insert('views', { ...saveView(req.ctx, module, req.body), module, owner_id: req.ctx.user.id, position: 100 }) }; });
  const view = (ctx: Ctx, vid: number) => { const v = db.get('SELECT * FROM views WHERE id = ? AND (shared = 1 OR owner_id = ?)', [vid, ctx.user.id]); if (!v) throw notFound('That view no longer exists'); if (v.owner_id !== ctx.user.id && !isAdmin(ctx, 'customize')) throw forbidden('Save this as a new view instead'); return v; };
  api.put('/views/:module/:id', async (req: any) => { const v = view(req.ctx, num(req.params.id)); db.update('views', v.id, saveView(req.ctx, v.module, req.body)); return { ok: true }; });
  api.delete('/views/:module/:id', async (req: any) => { const v = view(req.ctx, num(req.params.id)); if (db.value('SELECT COUNT(*) FROM views WHERE module = ? AND shared = 1', [v.module]) === 1 && v.shared) throw bad('Keep at least one shared view'); db.run('DELETE FROM views WHERE id = ?', [v.id]); return { ok: true }; });

  /* ---------- modules ---------- */
  api.get('/setup/modules', async (req: any) => { admin(req); return modules().map((m) => ({ key: m.key, label: m.label, plural: m.plural, icon: m.icon, group: m.group, position: m.position, hidden: m.hidden, custom: m.custom, sharing: m.sharing, features: m.features, fields: m.fields.length, records: db.value(`SELECT COUNT(*) FROM ${table(m.key)} WHERE deleted_at IS NULL`) })); });
  const mbody = z.object({ label: name, plural: name, icon: z.string().max(40).default('box'), group: z.string().trim().min(1).max(40).default('Custom') });
  api.post('/setup/modules', async (req: any) => {
    const ctx = admin(req), b = parse(mbody.extend({ activities: z.boolean().default(true), emails: z.boolean().default(false), currency: z.boolean().default(false), lineItems: z.boolean().default(false) }), req.body);
    if (modules().filter((m) => m.custom).length >= 100) throw bad('You can add up to 100 modules');
    const m = createModule({ ...b, currency: b.currency || b.lineItems });
    changed(ctx, 'module.create', m.key, m.plural);
    return { key: m.key };
  });
  api.patch('/setup/modules/:module', async (req: any) => {
    const ctx = admin(req), m = getModule(req.params.module), b = parse(mbody.partial().extend({ hidden: z.boolean().optional() }), req.body);
    if ((b.plural && modules().some((x) => x.key !== m.key && x.plural.toLowerCase() === b.plural!.toLowerCase())) || (b.label && modules().some((x) => x.key !== m.key && x.label.toLowerCase() === b.label!.toLowerCase()))) throw bad('Another module already has that name');
    const { group, ...rest } = b;
    const raw = req.body ?? {};
    const v: any = Object.fromEntries(Object.entries({ ...rest, grp: group }).filter(([k]) => (k === 'grp' ? 'group' in raw : k in raw)));
    if (Object.keys(v).length) db.update('modules', m.key, v, 'key');
    changed(ctx, 'module.change', m.key, b.plural ?? m.plural, v);
    return { ok: true };
  });
  api.put('/setup/modules-order', async (req: any) => { const ctx = admin(req), b = parse(z.array(z.object({ key, group: z.string().trim().min(1).max(40) })).max(200), req.body); db.tx(() => b.forEach((x, i) => { if (hasModule(x.key)) db.run('UPDATE modules SET position = ?, grp = ? WHERE key = ?', [i, x.group, x.key]); })); changed(ctx, 'module.order', undefined, 'Menu'); return { ok: true }; });
  api.delete('/setup/modules/:module', async (req: any) => {
    const ctx = admin(req), m = getModule(req.params.module), n = Number(db.value(`SELECT COUNT(*) FROM ${table(m.key)}`));
    if (n && req.query.confirm !== m.plural) throw bad(`${m.plural} still holds ${n} records. Type its name to delete everything in it.`);
    deleteModule(m.key);
    invalidateWorkflows(); invalidateBlueprints(); invalidateApprovals();
    changed(ctx, 'module.delete', undefined, m.plural, { records: n });
    return { ok: true };
  });

  /* ---------- fields ---------- */
  api.get('/setup/modules/:module', async (req: any) => {
    admin(req);
    const m = getModule(req.params.module);
    return {
      module: m, layouts: layoutsOf(m.key),
      rules: db.all('SELECT * FROM layout_rules WHERE module = ? ORDER BY id', [m.key]).map((r) => ({ id: r.id, name: r.name, active: !!r.active, when: json(r.cond, null), then: json(r.effect, {}) })),
      validation: db.all('SELECT * FROM validation_rules WHERE module = ? ORDER BY id', [m.key]).map((r) => ({ id: r.id, name: r.name, active: !!r.active, cond: json(r.cond, null), message: r.message, field: r.field })),
      locks: db.all('SELECT * FROM lock_rules WHERE module = ? ORDER BY id', [m.key]).map((r) => ({ id: r.id, name: r.name, active: !!r.active, cond: json(r.cond, null) })),
    };
  });
  const fbody = z.object({ label: name, type: z.enum(TYPES), options: options.default({}), required: z.boolean().default(false), unique: z.boolean().default(false), encrypted: z.boolean().default(false), personal: z.boolean().default(false), help: text(500).default(''), defaultValue: z.any().optional(), sectionId: z.string().max(40).optional() });
  function checkDependency(module: string, o: any): void {
    if (!o.dependsOn) return;
    const parent = getField(module, o.dependsOn);
    if (parent?.type !== 'picklist') throw bad('The controlling field must be a choice list');
  }
  /** Formulas and summaries get their values for existing records straight away. */
  async function backfill(module: string, fd: FieldDef): Promise<void> {
    const ctx = systemCtx();
    if (fd.type === 'rollup') { refreshRollup(ctx, fd); return; }
    if (fd.type === 'autonumber') {
      const o = fd.options;
      let n = o.next ?? 1;
      db.tx(() => {
        for (const r of db.all(`SELECT id FROM ${table(module)} WHERE ${ident(fd.key)} IS NULL ORDER BY id`)) db.run(`UPDATE ${table(module)} SET ${ident(fd.key)} = ? WHERE id = ?`, [`${o.prefix ?? ''}${String(n++).padStart(o.digits ?? 1, '0')}`, r.id]);
        db.run('UPDATE fields SET options = json_set(options, \'$.next\', ?) WHERE id = ?', [n, fd.id]);
      });
      invalidateMeta();
      return;
    }
    if (fd.type !== 'formula') return;
    let last = 0;
    for (;;) {
      const rows = db.all(`SELECT id FROM ${table(module)} WHERE id > ? AND deleted_at IS NULL ORDER BY id LIMIT 500`, [last]);
      if (!rows.length) return;
      db.tx(() => { for (const r of rows) recalc(ctx, module, r.id); });
      last = rows[rows.length - 1].id;
      await new Promise((r) => setImmediate(r));
    }
  }
  api.post('/setup/modules/:module/fields', async (req: any) => {
    const ctx = admin(req), { module } = req.params, b = parse(fbody, req.body), o = clean(b.options);
    getModule(module);
    if (b.type === 'formula' && o.formula) checkFormula(module, o.formula);
    if (b.type === 'lookup' && o.lookupFilter && hasModule(o.module)) compileFilter(o.module, o.lookupFilter, systemCtx());
    if (b.type === 'rollup' && o.rollup?.filter && hasModule(o.rollup.module)) compileFilter(o.rollup.module, o.rollup.filter, systemCtx());
    checkDependency(module, o);
    const fd = createField(module, { ...b, type: b.type as FieldType, options: o });
    changed(ctx, 'field.create', module, fd.label);
    await backfill(module, getField(module, fd.key)!);
    return { key: fd.key };
  });
  api.patch('/setup/modules/:module/fields/:key', async (req: any) => {
    const ctx = admin(req), { module } = req.params, fd = getField(module, req.params.key);
    if (!fd) throw notFound('That field no longer exists');
    const b = parse(fbody.omit({ type: true, sectionId: true, encrypted: true }).partial(), req.body), raw = req.body ?? {};
    const v: any = {};
    if ('label' in raw) { if (getModule(module).fields.some((x) => x.key !== fd.key && x.label.toLowerCase() === b.label!.toLowerCase())) throw bad('Another field already has that name', { label: 'Already used' }); v.label = b.label; }
    if ('help' in raw) v.help = b.help;
    if ('personal' in raw) v.personal = b.personal;
    if ('required' in raw && !fd.readonly) v.required = b.required;
    if ('defaultValue' in raw) v.default_value = b.defaultValue === null || b.defaultValue === '' || b.defaultValue === undefined ? null : JSON.stringify(b.defaultValue);
    if ('unique' in raw && b.unique !== fd.unique) {
      if (b.unique) {
        if (fd.encrypted || !['text', 'email', 'phone', 'url', 'number'].includes(fd.type)) throw bad('This kind of field cannot be unique');
        const twice = db.get(`SELECT ${ident(fd.key)} AS v FROM ${table(module)} WHERE ${ident(fd.key)} IS NOT NULL AND ${ident(fd.key)} <> '' AND deleted_at IS NULL GROUP BY 1 HAVING COUNT(*) > 1 LIMIT 1`);
        if (twice) throw bad(`Some records already share the value “${twice.v}”. Merge or change them first.`);
        db.exec(`CREATE INDEX IF NOT EXISTS ${ident(`ix_${module}_${fd.key}`)} ON ${table(module)}(${ident(fd.key)}) WHERE deleted_at IS NULL`);
      }
      v.uniq = b.unique;
    }
    if (b.options && 'options' in raw) {
      const o = { ...fd.options, ...clean(b.options) } as any;
      for (const k of ['setId', 'lookupFilter', 'dependsOn', 'dependency', 'min', 'max', 'maxLength']) if ((raw.options as any)[k] === null) delete o[k];
      if (fd.type === 'lookup') o.module = fd.options.module;
      if (fd.type === 'formula') { checkFormula(module, o.formula, fd.key); o.result = fd.options.result; }
      if (module === 'deals' && (fd.key === 'stage' || fd.key === 'pipeline')) throw bad('Stages are set up under Pipelines');
      checkOptions(module, fd.type, o);
      checkDependency(module, o);
      if (o.dependsOn === fd.key) throw bad('A field cannot control itself');
      const inUse = ['picklist', 'multipicklist'].includes(fd.type) && !o.setId ? (b.options.options ?? []) : [];
      db.tx(() => {
        const map = pairs(inUse);
        if (o.dependency) o.dependency = Object.fromEntries(Object.entries(o.dependency).map(([k, l]: any) => [k, l.map((x: string) => map.find((p) => p.from === x)?.to ?? x)]));
        v.options = JSON.stringify(o);
        db.update('fields', fd.id, v);
        renameOptions(module, fd.key, map);
      });
      if (inUse.length) refreshRules();
    } else if (Object.keys(v).length) db.update('fields', fd.id, v);
    changed(ctx, 'field.change', module, v.label ?? fd.label, Object.keys(v));
    const now = getField(module, fd.key)!;
    if (v.options && ['formula', 'rollup'].includes(fd.type)) await backfill(module, now);
    return { ok: true };
  });
  /** How many records use each option – shown before removing one. */
  api.get('/setup/modules/:module/fields/:key/usage', async (req: any) => {
    admin(req);
    const { module } = req.params, fd = getField(module, req.params.key);
    if (!fd) throw notFound();
    const filled = Number(db.value(`SELECT COUNT(*) FROM ${table(module)} WHERE ${fd.type === 'related' ? 'related_id' : ident(fd.key)} IS NOT NULL AND deleted_at IS NULL`));
    const by = fd.type === 'picklist' ? db.all(`SELECT ${ident(fd.key)} AS v, COUNT(*) AS n FROM ${table(module)} WHERE ${ident(fd.key)} IS NOT NULL AND deleted_at IS NULL GROUP BY 1`) : fd.type === 'multipicklist' ? db.all(`SELECT j.value AS v, COUNT(*) AS n FROM ${table(module)} t, json_each(t.${ident(fd.key)}) j WHERE t.deleted_at IS NULL AND t.${ident(fd.key)} IS NOT NULL GROUP BY 1`) : [];
    return { filled, options: Object.fromEntries(by.map((r) => [r.v, r.n])) };
  });
  api.delete('/setup/modules/:module/fields/:key', async (req: any) => { const ctx = admin(req), { module } = req.params, fd = getField(module, req.params.key); deleteField(module, req.params.key); changed(ctx, 'field.delete', module, fd!.label); invalidateWorkflows(); return { ok: true }; });
  api.post('/setup/modules/:module/check-formula', async (req: any) => { admin(req); checkFormula(req.params.module, String(req.body?.formula ?? '').slice(0, 4000), req.body?.key); return { ok: true }; });

  /* ---------- layouts and rules ---------- */
  const lbody = z.object({ name, profileIds: z.array(id).max(100).default([]), sections: z.array(z.object({ id: z.string().min(1).max(40), title: text(80), columns: z.union([z.literal(1), z.literal(2)]), collapsed: z.boolean().optional(), fields: z.array(z.object({ key, required: z.boolean().optional(), readonly: z.boolean().optional() })).max(200) })).min(1).max(40) });
  const saveLayout = (module: string, raw: any) => {
    const b = parse(lbody, raw), used = new Set<string>();
    for (const s of b.sections) for (const f of s.fields) { if (!fieldMap(module).has(f.key)) throw bad('The layout contains a field that no longer exists'); if (used.has(f.key)) throw bad(`“${getField(module, f.key)!.label}” is on the layout twice`); used.add(f.key); }
    for (const f of getModule(module).fields) if (f.required && !f.readonly && f.defaultValue === null && !used.has(f.key)) throw bad(`“${f.label}” is required, so it has to stay on the layout`);
    return { name: b.name, sections: JSON.stringify(b.sections), profile_ids: JSON.stringify(b.profileIds) };
  };
  api.post('/setup/modules/:module/layouts', async (req: any) => { const ctx = admin(req), m = getModule(req.params.module), v = saveLayout(m.key, req.body), lid = db.insert('layouts', { ...v, module: m.key }); changed(ctx, 'layout.create', m.key, v.name); return { id: lid }; });
  const layout = (module: string, lid: number) => { const l = layoutsOf(module).find((x) => x.id === lid); if (!l) throw notFound('That layout no longer exists'); return l; };
  api.put('/setup/modules/:module/layouts/:id', async (req: any) => { const ctx = admin(req), l = layout(req.params.module, num(req.params.id)), v = saveLayout(l.module, req.body); db.update('layouts', l.id, l.isDefault ? { ...v, profile_ids: '[]' } : v); changed(ctx, 'layout.change', l.module, v.name); return { ok: true }; });
  api.delete('/setup/modules/:module/layouts/:id', async (req: any) => { const ctx = admin(req), l = layout(req.params.module, num(req.params.id)); if (l.isDefault) throw bad('The standard layout cannot be deleted'); db.tx(() => { db.run(`UPDATE ${table(l.module)} SET layout_id = NULL WHERE layout_id = ?`, [l.id]); db.run('DELETE FROM layouts WHERE id = ?', [l.id]); }); changed(ctx, 'layout.delete', l.module, l.name); return { ok: true }; });
  const RULES = {
    'layout-rules': { table: 'layout_rules', label: 'layoutrule', body: (m: string, raw: any) => { const b = parse(z.object({ name, active: z.boolean().default(true), when: filter, then: z.object({ show: z.array(key).optional(), hide: z.array(key).optional(), require: z.array(key).optional(), readonly: z.array(key).optional() }) }), raw); compileFilter(m, b.when, systemCtx()); if (!Object.values(b.then).some((x) => x?.length)) throw bad('Choose what should happen'); return { name: b.name, active: b.active, cond: JSON.stringify(b.when), effect: JSON.stringify(b.then) }; } },
    validation: { table: 'validation_rules', label: 'validation', body: (m: string, raw: any) => { const b = parse(z.object({ name, active: z.boolean().default(true), cond: filter, message: z.string().trim().min(1).max(300), field: key.nullish() }), raw); if (!b.cond.rules.length) throw bad('Add at least one condition'); compileFilter(m, b.cond, systemCtx()); return { name: b.name, active: b.active, cond: JSON.stringify(b.cond), message: b.message, field: b.field ?? null }; } },
    locks: { table: 'lock_rules', label: 'lockrule', body: (m: string, raw: any) => { const b = parse(z.object({ name, active: z.boolean().default(true), cond: filter }), raw); if (!b.cond.rules.length) throw bad('Add at least one condition'); compileFilter(m, b.cond, systemCtx()); return { name: b.name, active: b.active, cond: JSON.stringify(b.cond) }; } },
  } as const;
  for (const [path, r] of Object.entries(RULES)) {
    const one = (req: any) => { const x = db.get(`SELECT * FROM ${r.table} WHERE id = ? AND module = ?`, [num(req.params.id), req.params.module]); if (!x) throw notFound(); return x; };
    api.post(`/setup/modules/:module/${path}`, async (req: any) => { const ctx = admin(req), m = getModule(req.params.module), v = r.body(m.key, req.body), rid = db.insert(r.table, { ...v, module: m.key }); changed(ctx, `${r.label}.create`, m.key, v.name); return { id: rid }; });
    api.put(`/setup/modules/:module/${path}/:id`, async (req: any) => { const ctx = admin(req), x = one(req), v = r.body(x.module, req.body); db.update(r.table, x.id, v); changed(ctx, `${r.label}.change`, x.module, v.name); return { ok: true }; });
    api.delete(`/setup/modules/:module/${path}/:id`, async (req: any) => { const ctx = admin(req), x = one(req); db.run(`DELETE FROM ${r.table} WHERE id = ?`, [x.id]); changed(ctx, `${r.label}.delete`, x.module, x.name); return { ok: true }; });
  }

  /* ---------- shared choice lists ---------- */
  api.get('/setup/picklists', async (req: any) => { admin(req); return picklistSets().map((s) => ({ ...s, usedBy: modules().flatMap((m) => m.fields.filter((f) => f.options.setId === s.id).map((f) => `${m.plural} → ${f.label}`)) })); });
  const sbody = z.object({ name, options: z.array(option).min(1).max(500) });
  const uniqueOptions = (list: { value: string }[]) => { if (new Set(list.map((x) => x.value.toLowerCase())).size !== list.length) throw bad('Two options have the same name'); };
  api.post('/setup/picklists', async (req: any) => { const ctx = admin(req), b = parse(sbody, req.body); uniqueOptions(b.options); if (db.get('SELECT 1 FROM picklist_sets WHERE name = ?', [b.name])) throw bad('A list with that name already exists'); const pid = db.insert('picklist_sets', { name: b.name, options: JSON.stringify(clean(b).options) }); changed(ctx, 'picklist.create', undefined, b.name); return { id: pid }; });
  api.put('/setup/picklists/:id', async (req: any) => {
    const ctx = admin(req), pid = num(req.params.id), b = parse(sbody, req.body);
    uniqueOptions(b.options);
    if (!db.get('SELECT 1 FROM picklist_sets WHERE id = ?', [pid])) throw notFound();
    if (db.get('SELECT 1 FROM picklist_sets WHERE name = ? AND id <> ?', [b.name, pid])) throw bad('A list with that name already exists');
    db.tx(() => {
      for (const m of modules()) for (const f of m.fields) if (f.options.setId === pid) renameOptions(m.key, f.key, pairs(b.options));
      db.update('picklist_sets', pid, { name: b.name, options: JSON.stringify(clean(b).options) });
    });
    refreshRules();
    changed(ctx, 'picklist.change', undefined, b.name);
    return { ok: true };
  });
  api.delete('/setup/picklists/:id', async (req: any) => { const ctx = admin(req), pid = num(req.params.id), used = modules().flatMap((m) => m.fields).find((f) => f.options.setId === pid); if (used) throw bad(`“${used.label}” still uses this list`); const s = db.get('SELECT name FROM picklist_sets WHERE id = ?', [pid]); if (!s) throw notFound(); db.run('DELETE FROM picklist_sets WHERE id = ?', [pid]); changed(ctx, 'picklist.delete', undefined, s.name); return { ok: true }; });

  /* ---------- pipelines ---------- */
  const stage = z.object({ name: z.string().trim().min(1).max(60), probability: z.number().min(0).max(100), kind: z.enum(['open', 'won', 'lost']), forecast: z.enum(['pipeline', 'best', 'commit', 'closed', 'omitted']), color, was: z.string().max(60).optional() });
  const pbody = z.object({ name, isDefault: z.boolean().default(false), stages: z.array(stage).min(2).max(30), move: z.record(z.string(), z.string()).default({}) });
  function checkStages(list: z.output<typeof stage>[]): void {
    uniqueOptions(list.map((s) => ({ value: s.name })));
    if (!list.some((s) => s.kind === 'open') || list.filter((s) => s.kind === 'won').length !== 1 || !list.some((s) => s.kind === 'lost')) throw bad('A pipeline needs at least one open stage, exactly one “won” stage and at least one “lost” stage');
    if (list[0].kind !== 'open') throw bad('The first stage must be an open one');
  }
  const strip = (list: any[]) => JSON.stringify(list.map(({ was: _w, ...s }) => ({ ...s, probability: s.kind === 'won' ? 100 : s.kind === 'lost' ? 0 : s.probability, forecast: s.kind === 'won' ? 'closed' : s.kind === 'lost' ? 'omitted' : s.forecast })));
  api.get('/setup/pipelines', async (req: any) => { admin(req); return pipelines().map((p) => ({ ...p, counts: Object.fromEntries(db.all('SELECT stage, COUNT(*) AS n FROM m_deals WHERE deleted_at IS NULL AND pipeline = ? GROUP BY stage', [p.name]).map((r) => [r.stage, r.n])) })); });
  api.post('/setup/pipelines', async (req: any) => { const ctx = admin(req), b = parse(pbody, req.body); checkStages(b.stages); if (pipelines().some((p) => p.name.toLowerCase() === b.name.toLowerCase())) throw bad('A pipeline with that name already exists'); const pid = db.tx(() => { if (b.isDefault) db.run('UPDATE pipelines SET is_default = 0'); return db.insert('pipelines', { name: b.name, is_default: b.isDefault, stages: strip(b.stages), position: pipelines().length }); }); changed(ctx, 'pipeline.create', 'deals', b.name); return { id: pid }; });
  api.put('/setup/pipelines/:id', async (req: any) => {
    const ctx = admin(req), p = pipelines().find((x) => x.id === num(req.params.id)), b = parse(pbody, req.body);
    if (!p) throw notFound('That pipeline no longer exists');
    checkStages(b.stages);
    if (pipelines().some((x) => x.id !== p.id && x.name.toLowerCase() === b.name.toLowerCase())) throw bad('A pipeline with that name already exists');
    const kept = new Set(b.stages.map((s) => s.was ?? s.name)), gone = p.stages.filter((s) => !kept.has(s.name));
    db.tx(() => {
      for (const g of gone) {
        const n = Number(db.value('SELECT COUNT(*) FROM m_deals WHERE pipeline = ? AND stage = ?', [p.name, g.name]));
        const to = b.stages.find((s) => s.name === b.move[g.name]);
        if (n && !to) throw bad(`${n} deals are in “${g.name}”. Choose where they should go.`, undefined, { stage: g.name, count: n });
        if (n && to) db.run('UPDATE m_deals SET stage = ?, probability = ? WHERE pipeline = ? AND stage = ?', [to.name, to.kind === 'won' ? 100 : to.kind === 'lost' ? 0 : to.probability, p.name, g.name]);
      }
      // Two passes, so stages can swap names without colliding.
      const renamed = b.stages.filter((s) => s.was && s.was !== s.name && p.stages.some((x) => x.name === s.was));
      renamed.forEach((s, i) => db.run('UPDATE m_deals SET stage = ? WHERE pipeline = ? AND stage = ?', [`\u0000${i}`, p.name, s.was]));
      renamed.forEach((s, i) => { db.run('UPDATE m_deals SET stage = ? WHERE pipeline = ? AND stage = ?', [s.name, p.name, `\u0000${i}`]); db.run("UPDATE stage_history SET to_value = ? WHERE module = 'deals' AND field = 'stage' AND to_value = ? AND record_id IN (SELECT id FROM m_deals WHERE pipeline = ?)", [s.name, s.was, p.name]); });
      // A stage name that another pipeline also uses keeps its old name in saved filters.
      renameOptions('deals', 'stage', renamed.filter((s) => !pipelines().some((x) => x.id !== p.id && x.stages.some((y) => y.name === s.was))).map((s) => ({ from: s.was!, to: s.name })), { records: false });
      if (b.name !== p.name) { db.run('UPDATE m_deals SET pipeline = ? WHERE pipeline = ?', [b.name, p.name]); renameOptions('deals', 'pipeline', [{ from: p.name, to: b.name }], { records: false }); }
      if (b.isDefault) db.run('UPDATE pipelines SET is_default = 0');
      db.update('pipelines', p.id, { name: b.name, is_default: b.isDefault || p.isDefault, stages: strip(b.stages) });
    });
    refreshRules();
    changed(ctx, 'pipeline.change', 'deals', b.name);
    return { ok: true };
  });
  api.delete('/setup/pipelines/:id', async (req: any) => {
    const ctx = admin(req), p = pipelines().find((x) => x.id === num(req.params.id));
    if (!p) throw notFound();
    if (p.isDefault) throw bad('Make another pipeline the default first');
    const n = Number(db.value('SELECT COUNT(*) FROM m_deals WHERE pipeline = ?', [p.name]));
    if (n) throw bad(`${n} deals still use this pipeline. Move them first.`);
    db.run('DELETE FROM pipelines WHERE id = ?', [p.id]);
    changed(ctx, 'pipeline.delete', 'deals', p.name);
    return { ok: true };
  });

  /* ---------- extra menu entries ---------- */
  const tab = z.object({ name, url: z.string().trim().max(1000).regex(/^https?:\/\/[^\s]+$/i), icon: z.string().max(40).default('globe') });
  api.get('/setup/web-tabs', async (req: any) => { admin(req); return db.all('SELECT id, name, url, icon FROM web_tabs ORDER BY position, id'); });
  api.post('/setup/web-tabs', async (req: any) => { const ctx = admin(req), b = parse(tab, req.body), tid = db.insert('web_tabs', { ...b, position: 100 }); changed(ctx, 'webtab.create', undefined, b.name); return { id: tid }; });
  api.put('/setup/web-tabs/:id', async (req: any) => { const ctx = admin(req), b = parse(tab, req.body); if (!db.update('web_tabs', num(req.params.id), b)) throw notFound(); changed(ctx, 'webtab.change', undefined, b.name); return { ok: true }; });
  api.delete('/setup/web-tabs/:id', async (req: any) => { const ctx = admin(req); db.run('DELETE FROM web_tabs WHERE id = ?', [num(req.params.id)]); changed(ctx, 'webtab.delete', undefined, 'Web tab'); return { ok: true }; });
}

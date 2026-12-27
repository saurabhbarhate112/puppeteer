/** Module and field definitions: cached reads, plus the schema changes behind "add a field" and "add a module". */
import type { FieldDef, FieldOptions, FieldType, Layout, LayoutRule, LayoutSection, ModuleDef, Pipeline, Stage } from '../../shared/types.ts';
import { kindOf } from '../../shared/filter.ts';
import { db, json, q, type Row } from '../db/index.ts';
import { bad, notFound } from '../core/errors.ts';
import { DEFAULT_STAGES, STANDARD, type StdField } from './standard.ts';

interface Cache {
  modules: Map<string, ModuleDef>;
  fieldMaps: Map<string, Map<string, FieldDef>>;
  layouts: Map<string, Layout[]>;
  layoutRules: Map<string, LayoutRule[]>;
  validation: Map<string, Row[]>;
  pipelines: Pipeline[];
  sets: Map<number, { id: number; name: string; options: any[] }>;
}
let cache: Cache | null = null;
export let metaVersion = 1;

export function invalidateMeta(): void { cache = null; metaVersion++; }

function load(): Cache {
  if (cache) return cache;
  const sets = new Map(db.all('SELECT * FROM picklist_sets').map((s) => [s.id, { id: s.id, name: s.name, options: json<any[]>(s.options, []) }]));
  const pipelines = db.all('SELECT * FROM pipelines ORDER BY position, id').map((p): Pipeline => ({ id: p.id, name: p.name, isDefault: !!p.is_default, stages: json<Stage[]>(p.stages, []), position: p.position }));
  const c: Cache = { modules: new Map(), fieldMaps: new Map(), layouts: new Map(), layoutRules: new Map(), validation: new Map(), pipelines, sets };
  for (const m of db.all('SELECT * FROM modules ORDER BY position, key')) {
    c.modules.set(m.key, { key: m.key, label: m.label, plural: m.plural, icon: m.icon, group: m.grp, position: m.position, hidden: !!m.hidden, custom: !!m.custom, sharing: m.sharing, features: json(m.features, {}), fields: [] });
    c.fieldMaps.set(m.key, new Map());
  }
  for (const r of db.all('SELECT * FROM fields ORDER BY module, position, id')) {
    const fd: FieldDef = {
      id: r.id, module: r.module, key: r.key, label: r.label, type: r.type, options: json<FieldOptions>(r.options, {}), required: !!r.required, unique: !!r.uniq, system: !!r.system,
      readonly: !!r.readonly, encrypted: !!r.encrypted, personal: !!r.personal, help: r.help, defaultValue: json(r.default_value, null), position: r.position,
    };
    if (fd.options.setId && sets.has(fd.options.setId)) fd.options = { ...fd.options, options: sets.get(fd.options.setId)!.options };
    if (r.module === 'deals' && r.key === 'pipeline') fd.options = { ...fd.options, options: pipelines.map((p) => ({ value: p.name })) };
    if (r.module === 'deals' && r.key === 'stage') {
      const seen = new Map<string, any>();
      for (const p of pipelines) for (const s of p.stages) if (!seen.has(s.name)) seen.set(s.name, { value: s.name, color: s.color });
      fd.options = { ...fd.options, options: [...seen.values()], colored: true };
    }
    c.modules.get(r.module)!.fields.push(fd);
    c.fieldMaps.get(r.module)!.set(r.key, fd);
  }
  const push = <T,>(map: Map<string, T[]>, k: string, v: T) => { const a = map.get(k); if (a) a.push(v); else map.set(k, [v]); };
  for (const l of db.all('SELECT * FROM layouts ORDER BY is_default DESC, id')) push(c.layouts, l.module, { id: l.id, module: l.module, name: l.name, isDefault: !!l.is_default, sections: json<LayoutSection[]>(l.sections, []), profileIds: json<number[]>(l.profile_ids, []) });
  for (const l of db.all('SELECT * FROM layout_rules ORDER BY id')) push(c.layoutRules, l.module, { id: l.id, module: l.module, name: l.name, active: !!l.active, when: json(l.cond, { logic: 'and', rules: [] } as any), then: json(l.effect, {}) });
  for (const v of db.all('SELECT * FROM validation_rules ORDER BY id')) push(c.validation, v.module, { ...v, active: !!v.active, cond: json(v.cond, null) });
  cache = c;
  return c;
}

export const modules = (): ModuleDef[] => [...load().modules.values()];
export const hasModule = (key: string): boolean => load().modules.has(key);
export function getModule(key: string): ModuleDef {
  const m = load().modules.get(key);
  if (!m) throw notFound('That module does not exist');
  return m;
}
export const fieldMap = (module: string): Map<string, FieldDef> => load().fieldMaps.get(module) ?? new Map();
export const getField = (module: string, key: string): FieldDef | undefined => load().fieldMaps.get(module)?.get(key);
export const layoutsOf = (module: string): Layout[] => load().layouts.get(module) ?? [];
export const layoutRulesOf = (module: string): LayoutRule[] => load().layoutRules.get(module) ?? [];
export const validationOf = (module: string): Row[] => load().validation.get(module) ?? [];
export const pipelines = (): Pipeline[] => load().pipelines;
export const picklistSets = () => [...load().sets.values()];
export const table = (module: string): string => (module === '_territories' ? '"territories"' : q('m_' + module));

export function findStage(pipeline: string | null | undefined, stage: string | null | undefined): { pipeline: Pipeline; stage?: Stage } {
  const all = pipelines();
  const p = all.find((x) => x.name === pipeline) ?? all.find((x) => x.isDefault) ?? all[0];
  return { pipeline: p, stage: p?.stages.find((s) => s.name === stage) };
}

/** Columns that are present on every module table and managed by the server. */
const BASE_FIELDS: StdField[] = [
  { key: 'owner_id', label: 'Owner', type: 'user' },
  { key: 'created_at', label: 'Created', type: 'datetime', readonly: true },
  { key: 'created_by', label: 'Created by', type: 'user', readonly: true },
  { key: 'modified_at', label: 'Last changed', type: 'datetime', readonly: true },
  { key: 'modified_by', label: 'Changed by', type: 'user', readonly: true },
];
const ACTIVITY_FIELDS: StdField[] = [
  { key: 'last_activity_at', label: 'Last activity', type: 'datetime', readonly: true },
  { key: 'score', label: 'Score', type: 'number', readonly: true },
  { key: 'territory_id', label: 'Territory', type: 'lookup', readonly: true, options: { module: '_territories' } },
];

export function columnType(type: FieldType, result?: string): string {
  switch (kindOf(type, result)) {
    case 'number': return type === 'number' ? 'INTEGER' : 'REAL';
    case 'boolean': case 'ref': case 'user': return 'INTEGER';
    default: return 'TEXT';
  }
}
const INDEXED = new Set<FieldType>(['lookup', 'user', 'picklist', 'date', 'datetime', 'email', 'autonumber', 'currency']);

function addColumn(module: string, fd: { key: string; type: FieldType; options?: FieldOptions; unique?: boolean }): void {
  const t = table(module);
  if (fd.type === 'related') {
    db.exec(`ALTER TABLE ${t} ADD COLUMN "related_module" TEXT; ALTER TABLE ${t} ADD COLUMN "related_id" INTEGER; CREATE INDEX "ix_${module}_related" ON ${t}(related_id) WHERE deleted_at IS NULL`);
    return;
  }
  db.exec(`ALTER TABLE ${t} ADD COLUMN ${q(fd.key)} ${columnType(fd.type, fd.options?.result)}`);
  if (INDEXED.has(fd.type) || fd.unique) index(module, fd.key);
}
function index(module: string, key: string): void {
  db.exec(`CREATE INDEX IF NOT EXISTS ${q(`ix_${module}_${key}`)} ON ${table(module)}(${q(key)}) WHERE deleted_at IS NULL`);
}

function createTable(key: string): void {
  db.exec(`CREATE TABLE ${table(key)} (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', owner_id INTEGER, created_at TEXT NOT NULL, created_by INTEGER, modified_at TEXT NOT NULL, modified_by INTEGER,
    deleted_at TEXT, deleted_by INTEGER, last_activity_at TEXT, score INTEGER NOT NULL DEFAULT 0, territory_id INTEGER, locked INTEGER NOT NULL DEFAULT 0, layout_id INTEGER,
    currency TEXT, fx_rate REAL NOT NULL DEFAULT 1, import_id INTEGER, converted_at TEXT, converted TEXT);
    CREATE INDEX ${q(`ix_${key}_name`)} ON ${table(key)}(name COLLATE NOCASE) WHERE deleted_at IS NULL;
    CREATE INDEX ${q(`ix_${key}_deleted`)} ON ${table(key)}(deleted_at) WHERE deleted_at IS NOT NULL;
    CREATE INDEX ${q(`ix_${key}_import`)} ON ${table(key)}(import_id) WHERE import_id IS NOT NULL;`);
  for (const k of ['owner_id', 'created_at', 'modified_at', 'last_activity_at', 'score', 'territory_id']) index(key, k);
}
const BASE_COLS = new Set(['name', 'converted_at', ...BASE_FIELDS, ...ACTIVITY_FIELDS].map((x) => (typeof x === 'string' ? x : x.key)));

function insertField(module: string, s: StdField, position: number, system: boolean): void {
  db.insert('fields', {
    module, key: s.key, label: s.label, type: s.type, options: JSON.stringify(s.options ?? {}), required: s.required, uniq: s.unique, system, readonly: s.readonly, personal: s.personal,
    help: s.help ?? '', default_value: s.def === undefined ? null : JSON.stringify(s.def), position,
  });
}
const defaultViews = (module: string, plural: string, columns: string[]) => [
  { module, name: `All ${plural.toLowerCase()}`, filter: { logic: 'and', rules: [] }, columns, sort: [{ field: 'created_at', dir: 'desc' }] },
  { module, name: `My ${plural.toLowerCase()}`, filter: { logic: 'and', rules: [{ field: 'owner_id', op: 'any', value: ['me'] }] }, columns, sort: [{ field: 'created_at', dir: 'desc' }] },
];
function insertView(v: any, position: number, system: boolean): void {
  db.insert('views', { module: v.module, name: v.name, owner_id: null, shared: 1, kind: v.kind ?? 'table', filter: JSON.stringify(v.filter ?? { logic: 'and', rules: [] }), columns: JSON.stringify(v.columns), sort: JSON.stringify(v.sort ?? []), group_field: v.group ?? null, system, position });
}

export function seedModules(): void {
  db.insert('pipelines', { name: 'Sales pipeline', is_default: 1, stages: JSON.stringify(DEFAULT_STAGES), position: 0 });
  STANDARD.forEach((m, mi) => {
    db.insert('modules', { key: m.key, label: m.label, plural: m.plural, icon: m.icon, grp: m.group, position: mi, sharing: m.sharing ?? 'read', features: JSON.stringify(m.features) });
    createTable(m.key);
    let pos = 0;
    if (m.features.person) insertField(m.key, { key: 'name', label: 'Full name', type: 'text', readonly: true }, pos++, true);
    const sections: LayoutSection[] = [];
    m.sections.forEach(([title, fields, columns], si) => {
      const shown: LayoutSection['fields'] = [];
      for (const fd of fields) {
        if (!BASE_COLS.has(fd.key)) addColumn(m.key, fd);
        insertField(m.key, fd, pos++, true);
        if (!fd.hiddenInLayout) shown.push({ key: fd.key });
      }
      if (shown.length) sections.push({ id: `s${si + 1}`, title, columns: (columns ?? 2) as 1 | 2, fields: shown });
    });
    if (sections.length) sections[0].fields.push({ key: 'owner_id' });
    for (const b of [...BASE_FIELDS, ...(m.features.activities || m.features.emails ? ACTIVITY_FIELDS : [])]) insertField(m.key, b, pos++, true);
    db.insert('layouts', { module: m.key, name: 'Standard', is_default: 1, sections: JSON.stringify(sections) });
    const views = [...defaultViews(m.key, m.plural, m.columns), ...(m.views ?? []).map((v) => ({ module: m.key, columns: m.columns, sort: v.sort ?? [{ field: 'created_at', dir: 'desc' }], ...v }))];
    views.forEach((v, i) => insertView(v, i, true));
  });
  invalidateMeta();
}

const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
function uniqueKey(base: string, taken: (k: string) => boolean): string {
  let k = base, i = 2;
  while (taken(k)) k = `${base}_${i++}`;
  return k;
}

export function createModule(d: { label: string; plural: string; icon?: string; group?: string; activities?: boolean; emails?: boolean; currency?: boolean; lineItems?: boolean }): ModuleDef {
  return db.tx(() => {
    if (modules().some((m) => m.plural.toLowerCase() === d.plural.toLowerCase() || m.label.toLowerCase() === d.label.toLowerCase())) throw bad('A module with that name already exists', { plural: 'Already used' });
    const key = uniqueKey('c_' + (slug(d.plural) || 'module'), hasModule);
    const features = { activities: d.activities ?? true, emails: d.emails ?? false, currency: d.currency ?? false, lineItems: d.lineItems ?? false };
    db.insert('modules', { key, label: d.label, plural: d.plural, icon: d.icon ?? 'box', grp: d.group ?? 'Custom', position: 100 + modules().length, custom: 1, features: JSON.stringify(features) });
    createTable(key);
    let pos = 0;
    insertField(key, { key: 'name', label: `${d.label} name`, type: 'text', required: true }, pos++, true);
    const shown = [{ key: 'name' }];
    if (d.emails) { addColumn(key, { key: 'email', type: 'email' }); insertField(key, { key: 'email', label: 'Email', type: 'email' }, pos++, true); shown.push({ key: 'email' }); }
    if (d.lineItems) {
      const std = STANDARD.find((m) => m.key === 'quotes')!.sections.find((s) => s[0] === 'Totals')![1];
      for (const s of std) { addColumn(key, s); insertField(key, s, pos++, true); }
    }
    for (const b of [...BASE_FIELDS, ...ACTIVITY_FIELDS]) insertField(key, b, pos++, true);
    db.insert('layouts', { module: key, name: 'Standard', is_default: 1, sections: JSON.stringify([{ id: 's1', title: `${d.label} details`, columns: 2, fields: [...shown, { key: 'owner_id' }] }]) });
    defaultViews(key, d.plural, ['name', 'owner_id', 'created_at', 'modified_at']).forEach((v, i) => insertView(v, i, true));
    invalidateMeta();
    return getModule(key);
  });
}

export function deleteModule(key: string): void {
  const m = getModule(key);
  if (!m.custom) throw bad('Built-in modules can be hidden but not deleted');
  const used = modules().flatMap((x) => x.fields).filter((x) => x.module !== key && x.options.module === key);
  if (used.length) throw bad(`Other modules still link to this one: ${used.map((u) => `${getModule(u.module).label} → ${u.label}`).join(', ')}. Delete those fields first.`);
  db.tx(() => {
    for (const t of ['record_tags', 'notes', 'attachments', 'line_items', 'record_members', 'follows', 'recents', 'email_links', 'approvals', 'campaign_members', 'cadence_enrollments', 'reminders', 'consents', 'stage_history']) db.run(`DELETE FROM ${t} WHERE module = ?`, [key]);
    db.run('DELETE FROM search WHERE module = ?', [key]);
    db.exec(`DROP TABLE ${table(key)}`);
    db.run('DELETE FROM modules WHERE key = ?', [key]);
    db.reset();
    invalidateMeta();
  });
}

const CREATABLE = new Set<FieldType>(['text', 'textarea', 'email', 'phone', 'url', 'number', 'decimal', 'currency', 'percent', 'date', 'datetime', 'boolean', 'picklist', 'multipicklist', 'lookup', 'user', 'autonumber', 'formula', 'rollup', 'subform', 'file']);

export function createField(module: string, d: { label: string; type: FieldType; options?: FieldOptions; required?: boolean; unique?: boolean; encrypted?: boolean; personal?: boolean; help?: string; defaultValue?: any; sectionId?: string }): FieldDef {
  const m = getModule(module);
  if (!CREATABLE.has(d.type)) throw bad('That field type cannot be added');
  if (m.fields.some((x) => x.label.toLowerCase() === d.label.trim().toLowerCase())) throw bad('This module already has a field with that name', { label: 'Already used' });
  if (m.fields.length >= 400) throw bad('A module can have up to 400 fields');
  if (d.encrypted && !['text', 'textarea', 'phone', 'url'].includes(d.type)) throw bad('Only text fields can be encrypted');
  if (d.encrypted && d.unique) throw bad('An encrypted field cannot also be unique');
  checkOptions(module, d.type, d.options ?? {});
  return db.tx(() => {
    const key = uniqueKey('cf_' + (slug(d.label) || 'field'), (k) => fieldMap(module).has(k));
    const readonly = ['autonumber', 'formula', 'rollup'].includes(d.type);
    if (d.type !== 'related') addColumn(module, { key, type: d.type, options: d.options, unique: d.unique });
    const id = db.insert('fields', {
      module, key, label: d.label.trim(), type: d.type, options: JSON.stringify(d.options ?? {}), required: !readonly && d.required, uniq: d.unique, readonly, encrypted: d.encrypted, personal: d.personal,
      help: d.help ?? '', default_value: d.defaultValue === undefined || d.defaultValue === null || d.defaultValue === '' ? null : JSON.stringify(d.defaultValue), position: m.fields.length,
    });
    for (const l of layoutsOf(module)) {
      const sections = structuredClone(l.sections);
      const target = sections.find((s) => s.id === d.sectionId) ?? sections[0];
      if (target) { target.fields.push({ key }); db.update('layouts', l.id, { sections: JSON.stringify(sections) }); }
    }
    db.reset();
    invalidateMeta();
    return fieldMap(module).get(key) ?? (() => { throw new Error('field ' + id); })();
  });
}

export function checkOptions(module: string, type: FieldType, o: FieldOptions): void {
  if ((type === 'picklist' || type === 'multipicklist') && !o.setId) {
    const vals = (o.options ?? []).map((x) => x.value?.trim());
    if (!vals.length) throw bad('Add at least one option', { options: 'Add at least one option' });
    if (vals.some((v) => !v)) throw bad('Options cannot be blank');
    if (new Set(vals.map((v) => v!.toLowerCase())).size !== vals.length) throw bad('Two options have the same name');
  }
  if (type === 'lookup' && (!o.module || !hasModule(o.module))) throw bad('Choose which module to link to', { module: 'Required' });
  if (type === 'formula' && !o.formula) throw bad('Enter a formula', { formula: 'Required' });
  if (type === 'rollup') {
    const r = o.rollup;
    if (!r?.module || !r.lookup) throw bad('Choose what to summarise');
    const link = getField(r.module, r.lookup);
    if (link?.options.module !== module) throw bad('That module does not link back to this one');
    if (r.fn !== 'count' && (!r.field || kindOf(getField(r.module, r.field)?.type ?? 'text', getField(r.module, r.field)?.options.result) !== 'number')) throw bad('Choose a number field to summarise');
  }
  if (type === 'subform' && !o.columns?.length) throw bad('Add at least one column');
}

export function deleteField(module: string, key: string): void {
  const fd = getField(module, key);
  if (!fd) throw notFound('Field not found');
  if (fd.system) throw bad('Built-in fields can be removed from the layout but not deleted');
  const users = modules().flatMap((m) => m.fields).filter((x) => (x.type === 'formula' && x.module === module && (x.options.formula?.includes(`{${key}}`) || x.options.formula?.includes(`{${fd.label}}`)))
    || (x.type === 'rollup' && x.options.rollup?.module === module && (x.options.rollup.field === key || x.options.rollup.lookup === key)) || (x.module === module && x.options.dependsOn === key));
  if (users.length) throw bad(`“${users[0].label}” uses this field. Change or delete it first.`);
  db.tx(() => {
    db.exec(`DROP INDEX IF EXISTS ${q(`ix_${module}_${key}`)}`);
    db.exec(`ALTER TABLE ${table(module)} DROP COLUMN ${q(key)}`);
    db.run('DELETE FROM fields WHERE id = ?', [fd.id]);
    for (const l of layoutsOf(module)) db.update('layouts', l.id, { sections: JSON.stringify(l.sections.map((s) => ({ ...s, fields: s.fields.filter((x) => x.key !== key) }))) });
    for (const v of db.all('SELECT id, filter, columns, sort FROM views WHERE module = ?', [module])) {
      const strip = (x: any): any => ({ ...x, rules: x.rules.map((r: any) => (r.rules ? strip(r) : r)).filter((r: any) => r.rules || r.field !== key) });
      db.update('views', v.id, { filter: JSON.stringify(strip(json(v.filter, { logic: 'and', rules: [] }))), columns: JSON.stringify(json<string[]>(v.columns, []).filter((c) => c !== key)), sort: JSON.stringify(json<any[]>(v.sort, []).filter((s) => s.field !== key)) });
    }
    db.reset();
    invalidateMeta();
  });
}

/** Renaming picklist options also renames them on existing records. */
export function renameOption(module: string, key: string, from: string, to: string): void {
  const fd = getField(module, key);
  if (!fd || from === to) return;
  const t = table(module), c = q(key);
  if (fd.type === 'multipicklist') {
    db.run(`UPDATE ${t} SET ${c} = (SELECT json_group_array(CASE WHEN value = ? THEN ? ELSE value END) FROM json_each(${c})) WHERE ${c} LIKE ? ESCAPE '\\'`, [from, to, `%${JSON.stringify(from).slice(1, -1).replace(/[\\%_]/g, (x) => '\\' + x)}%`]);
  } else db.run(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`, [to, from]);
}

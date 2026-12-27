/** Create, read, update, delete – the single path every write goes through, whatever its origin. */
import type { FieldDef, Rec } from '../../shared/types.ts';
import { org } from './settings.ts';
import { matches } from '../../shared/filter.ts';
import { evalFormula, formulaFields, isVolatile, parseFormula } from '../../shared/formula.ts';
import { today } from '../../shared/dates.ts';
import { totals, lineAmounts, round2, type LineItem } from '../../shared/money.ts';
import { db, json, now, q, type Row } from '../db/index.ts';
import { nextIds } from '../db/schema.ts';
import { fieldMap, findStage, getField, getModule, hasModule, layoutRulesOf, layoutsOf, metaVersion, modules, table, validationOf } from '../meta/service.ts';
import { can, canRecord, fieldAccess, isAdmin, need, needRecord, userName, usersById, visibility, type Ctx } from './access.ts';
import { audit } from './audit.ts';
import { emit } from './bus.ts';
import { AppError, bad, conflict, forbidden, notFound } from './errors.ts';
import { hooks, type SaveEvent } from './hooks.ts';
import { attachRefs, attachTags, compileFilter, dateCtx, whereFor, type ListQuery } from './query.ts';
import { dehydrate, displayValue, hydrate, parseValue, ValueError } from './values.ts';

export interface SaveOpts {
  lineItems?: LineItem[];
  tags?: string[];
  /** Skip workflows, approvals and cadences. */ silent?: boolean;
  /** Blueprint transition in progress – allows the guarded field to change. */ transition?: boolean;
  ifModified?: string;
  importId?: number;
  bulk?: boolean;
  /** Accept values that are not in a picklist (used when copying between modules). */ loose?: boolean;
  /** Internal server fields such as converted_at. */ raw?: Row;
}

/* ---------- reading ---------- */

/** Raw record for internal use – no permission checks. */
export function load(module: string, id: number, includeDeleted = false): Rec | null {
  const row = db.get(`SELECT * FROM ${table(module)} WHERE id = ?${includeDeleted ? '' : ' AND deleted_at IS NULL'}`, [id]);
  return row ? hydrate(module, row) : null;
}
export function getRecord(ctx: Ctx, module: string, id: number): Rec {
  needRecord(ctx, module, id);
  const r = hydrate(module, db.get(`SELECT * FROM ${table(module)} WHERE id = ?`, [id])!, ctx);
  attachRefs(module, [r]);
  attachTags([r]);
  if (getModule(module).features.lineItems) r.line_items = lineItems(id);
  return r as Rec;
}
export const lineItems = (id: number): LineItem[] => db.all('SELECT id, product_id, product_name, description, quantity, unit_price, discount, discount_type, tax_rate, total FROM line_items WHERE record_id = ? ORDER BY position', [id]) as any;

/** Reads `field` or `lookup.field` from a loaded record; used by conditions and merge tags. */
export function getter(module: string, rec: any): (path: string) => any {
  const loaded = new Map<string, any>();
  return (path) => {
    if (path === 'tags') return db.all('SELECT g.name FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE rt.record_id = ?', [rec.id]).map((t) => t.name);
    const [head, tail] = path.split('.');
    if (!tail) return head === 'related' ? rec.related?.id : rec[head];
    const fd = getField(module, head);
    if (fd?.type !== 'lookup' || !rec[head]) return null;
    if (!loaded.has(head)) loaded.set(head, load(fd.options.module!, rec[head]));
    return loaded.get(head)?.[tail];
  };
}
export function fieldAt(module: string, path: string): FieldDef | undefined {
  const [head, tail] = path.split('.');
  const fd = getField(module, head);
  return tail ? (fd?.type === 'lookup' ? getField(fd.options.module!, tail) : undefined) : fd;
}
export const meets = (ctx: Ctx, module: string, rec: any, filter: any): boolean => matches(filter, getter(module, rec), (p) => fieldAt(module, p), { ...dateCtx(ctx), userId: ctx.user.id });

/* ---------- formulas and roll-ups ---------- */

interface Calc { version: number; formulas: { fd: FieldDef; ast: any; refs: string[] }[] }
const calcCache = new Map<string, Calc>();
/** Formula fields in dependency order. */
export function formulasOf(module: string): Calc['formulas'] {
  const hit = calcCache.get(module);
  if (hit?.version === metaVersion) return hit.formulas;
  const fields = getModule(module).fields;
  const byName = new Map<string, FieldDef>();
  for (const x of fields) { byName.set(x.key, x); if (!byName.has(x.label.toLowerCase())) byName.set(x.label.toLowerCase(), x); }
  const all = fields.filter((x) => x.type === 'formula').map((fd) => {
    try { const ast = parseFormula(fd.options.formula ?? ''); return { fd, ast, refs: [...formulaFields(ast)].map((n) => (byName.get(n) ?? byName.get(n.toLowerCase()))?.key ?? n) }; } catch { return null; }
  }).filter((x) => x !== null);
  const out: Calc['formulas'] = [];
  const state = new Map<string, number>();
  const visit = (x: (typeof all)[number]) => {
    if (state.get(x.fd.key)) return;
    state.set(x.fd.key, 1);
    for (const r of x.refs) { const d = all.find((y) => y.fd.key === r); if (d) visit(d); }
    out.push(x);
  };
  all.forEach(visit);
  calcCache.set(module, { version: metaVersion, formulas: out });
  return out;
}
export function checkFormula(module: string, src: string, self?: string): void {
  let ast;
  try { ast = parseFormula(src); } catch (e) { throw bad((e as Error).message, { formula: (e as Error).message }); }
  const fields = getModule(module).fields;
  const find = (n: string) => fields.find((x) => x.key === n) ?? fields.find((x) => x.label.toLowerCase() === n.toLowerCase());
  const seen = new Set<string>();
  const walk = (names: Iterable<string>) => {
    for (const n of names) {
      const fd = find(n);
      if (!fd) throw bad(`There is no field called “${n}”`, { formula: `There is no field called “${n}”` });
      if (fd.encrypted) throw bad('Encrypted fields cannot be used in formulas');
      if (fd.key === self) throw bad('A formula cannot refer to itself, directly or through another formula', { formula: 'Refers to itself' });
      if (fd.type === 'formula' && !seen.has(fd.key)) { seen.add(fd.key); walk(formulaFields(parseFormula(fd.options.formula!))); }
    }
  };
  walk(formulaFields(ast));
}
function applyFormulas(ctx: Ctx, module: string, rec: any): void {
  const list = formulasOf(module);
  if (!list.length) return;
  const m = getModule(module);
  const get = (name: string) => {
    const fd = m.fields.find((x) => x.key === name) ?? m.fields.find((x) => x.label.toLowerCase() === name.toLowerCase());
    if (!fd) return null;
    const v = rec[fd.key];
    return fd.type === 'lookup' || fd.type === 'user' || fd.type === 'related' || fd.type === 'multipicklist' ? displayValue(fd, v) : v;
  };
  for (const { fd, ast } of list) {
    let v: any = null;
    try { v = evalFormula(ast, get, { today: today(ctx.tz), now: now() }); } catch { v = null; }
    const res = fd.options.result ?? 'number';
    if (v === undefined || v === '' || (typeof v === 'number' && !Number.isFinite(v))) v = null;
    if (v !== null) {
      if (res === 'number' || res === 'currency' || res === 'percent') v = Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e4) / 1e4 : null;
      else if (res === 'boolean') v = !!v;
      else if (res === 'date') v = String(v).slice(0, 10);
      else v = String(v).slice(0, 1000);
    }
    rec[fd.key] = v;
  }
}

/** Roll-ups that summarise `child`, grouped for quick lookup. */
const rollupsOn = (child: string) => modules().flatMap((m) => m.fields.filter((x) => x.type === 'rollup' && x.options.rollup?.module === child));
function refreshRollups(ctx: Ctx, child: string, recs: (any | null)[]): void {
  for (const fd of rollupsOn(child)) {
    const r = fd.options.rollup!;
    const ids = new Set(recs.filter(Boolean).map((x) => x[r.lookup]).filter(Boolean) as number[]);
    for (const id of ids) refreshRollup(ctx, fd, id);
  }
}
export function refreshRollup(ctx: Ctx, fd: FieldDef, id?: number): void {
  const r = fd.options.rollup!;
  const src = r.fn === 'count' ? 'COUNT(*)' : `${r.fn.toUpperCase()}(c.${q(r.field!)}${getField(r.module, r.field!)?.type === 'currency' && getModule(r.module).features.currency ? ' * c.fx_rate' : ''})`;
  const f = compileFilter(r.module, r.filter, ctx, 'c');
  const p = table(fd.module);
  db.run(`UPDATE ${p} SET ${q(fd.key)} = (SELECT ${src} FROM ${table(r.module)} c WHERE c.${q(r.lookup)} = ${p}.id AND c.deleted_at IS NULL AND ${f.sql})${id ? ' WHERE id = ?' : ''}`, [...f.params, ...(id ? [id] : [])]);
  if (id && formulasOf(fd.module).some((x) => x.refs.includes(fd.key))) recalc(ctx, fd.module, id);
}
/** Recompute formulas for one record without touching its history. */
export function recalc(ctx: Ctx, module: string, id: number): void {
  const rec = load(module, id);
  if (!rec) return;
  const before = { ...rec };
  applyFormulas(ctx, module, rec);
  const diff: any = {};
  for (const { fd } of formulasOf(module)) if (rec[fd.key] !== before[fd.key]) diff[fd.key] = rec[fd.key];
  if (Object.keys(diff).length) db.update(`m_${module}`, id, dehydrate(module, diff));
}
export const volatileModules = () => modules().filter((m) => m.fields.some((x) => x.type === 'formula' && isVolatile(x.options.formula ?? '')));

/* ---------- writing ---------- */

const same = (a: any, b: any) => (a ?? null) === (b ?? null) || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b)) || ((a === null || a === undefined || a === false) && (b === null || b === undefined || b === false));

/** Validate the submitted keys into clean values, collecting every problem so the form can show them together. */
function parseInput(ctx: Ctx, module: string, input: any, old: any | null, o: SaveOpts): any {
  const out: any = {};
  const errors: Record<string, string> = {};
  for (const [key, v] of Object.entries(input ?? {})) {
    const fd = getField(module, key);
    if (!fd) continue;
    if (fd.readonly && !(ctx.system && o.raw)) continue;
    if (!ctx.system && fieldAccess(ctx, module, key) !== 'edit') continue;
    try { out[key] = parseValue(ctx, fd, v, old?.[key], o.loose); } catch (e) { if (e instanceof ValueError) errors[key] = e.message; else throw e; }
  }
  if (Object.keys(errors).length) throw bad(problemText(module, errors), errors);
  return out;
}
function problemText(module: string, errors: Record<string, string>): string {
  const [k, m] = Object.entries(errors)[0];
  const n = Object.keys(errors).length;
  return `${getField(module, k)?.label ?? k}: ${m}${n > 1 ? ` (and ${n - 1} more)` : ''}`;
}

function checkRules(ctx: Ctx, module: string, rec: any, old: any | null, changed: Set<string>, o: SaveOpts): void {
  const m = getModule(module);
  const errors: Record<string, string> = {};
  const blank = (v: any) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  const required = new Set(m.fields.filter((x) => x.required && !x.readonly).map((x) => x.key));
  const hidden = new Set<string>();
  if (!ctx.system) {
    const all = layoutsOf(module), layout = all.find((l) => l.id === rec.layout_id) ?? all.find((l) => l.profileIds.includes(ctx.user.profile_id)) ?? all.find((l) => l.isDefault) ?? all[0];
    if (ctx.source !== 'import') for (const s of layout?.sections ?? []) for (const x of s.fields) if (x.required) required.add(x.key);
    for (const r of layoutRulesOf(module)) {
      const on = r.active && meets(ctx, module, rec, r.when);
      if (r.active && r.then.show?.length && !on) r.then.show.forEach((k) => hidden.add(k));
      if (on) { r.then.hide?.forEach((k) => hidden.add(k)); if (ctx.source !== 'import') r.then.require?.forEach((k) => required.add(k)); }
    }
  }
  for (const k of required) {
    // Existing records are not blocked by a rule added later unless the person is touching that field.
    if (!hidden.has(k) && blank(rec[k]) && (!old || changed.has(k) || !blank(old[k]) || ctx.source === 'ui-form')) errors[k] = 'Required';
  }
  if (!ctx.system) for (const x of m.fields) {
    if (x.options.dependsOn && changed.has(x.key) && !blank(rec[x.key])) {
      const allowed = x.options.dependency?.[String(rec[x.options.dependsOn] ?? '')];
      if (allowed && ![rec[x.key]].flat().every((v) => allowed.includes(v))) errors[x.key] = `Not available for this ${getField(module, x.options.dependsOn)?.label.toLowerCase()}`;
    }
  }
  for (const x of m.fields) if (x.unique && !blank(rec[x.key]) && (!old || changed.has(x.key))) {
    const dup = db.get(`SELECT id, name FROM ${table(module)} WHERE ${q(x.key)} = ?${typeof rec[x.key] === 'string' && x.type !== 'email' ? ' COLLATE NOCASE' : ''} AND deleted_at IS NULL AND id <> ?`, [rec[x.key], rec.id ?? 0]);
    if (dup) errors[x.key] = `Already used by “${dup.name}”`;
  }
  if (Object.keys(errors).length) throw bad(problemText(module, errors), errors);
  if (!ctx.system) for (const v of validationOf(module)) {
    if (v.active && meets(ctx, module, rec, v.cond)) throw bad(v.message, v.field ? { [v.field]: v.message } : undefined);
  }
}

function computeName(module: string, rec: any): void {
  if (getModule(module).features.person) rec.name = [rec.first_name, rec.last_name].filter(Boolean).join(' ') || rec.company || rec.email || 'Unnamed';
}

/** Module-specific rules that must hold however a record is written. */
function normalise(ctx: Ctx, module: string, rec: any, old: any | null, changed: Set<string>, given: Set<string>): void {
  const set = (k: string, v: any) => { if (!same(rec[k], v)) { rec[k] = v; changed.add(k); } };
  computeName(module, rec);
  if (module === 'deals') {
    const p = findStage(rec.pipeline, null).pipeline;
    if (!rec.pipeline) set('pipeline', p.name);
    if (!p.stages.some((s) => s.name === rec.stage)) {
      if (given.has('stage') && rec.stage) throw bad(`“${rec.stage}” is not a stage of ${p.name}`, { stage: 'Not in this pipeline' });
      set('stage', p.stages[0].name);
    }
    const st = p.stages.find((s) => s.name === rec.stage)!;
    if ((!old || old.stage !== rec.stage || old.pipeline !== rec.pipeline) && !given.has('probability')) set('probability', st.probability);
    if (st.kind !== 'open') { if (st.kind === 'won' || !given.has('probability')) set('probability', st.probability); if (!rec.closed_at) { set('closed_at', now()); if (old && !given.has('close_date') && !['import', 'convert'].includes(ctx.source)) set('close_date', today(ctx.tz)); } } else if (rec.closed_at) set('closed_at', null);
    if (st.kind !== 'lost' && rec.lost_reason && !given.has('lost_reason')) set('lost_reason', null);
  }
  if (module === 'tasks') set('completed_at', rec.status === 'Completed' ? rec.completed_at ?? now() : null);
  if (module === 'cases') set('closed_at', rec.status === 'Closed' ? rec.closed_at ?? now() : null);
  if (module === 'meetings' && rec.start_at && rec.end_at && rec.end_at < rec.start_at) throw bad('The meeting ends before it starts', { end_at: 'Must be after the start' });
}

function applyLines(module: string, rec: any, items: LineItem[]): LineItem[] {
  const errors: Record<string, string> = {};
  const list = items.filter((l) => l && (l.product_id || String(l.product_name ?? '').trim() || Number(l.unit_price))).map((l, i): LineItem => {
    const n = (k: 'quantity' | 'unit_price' | 'discount' | 'tax_rate', min = 0) => { const v = Number(l[k] ?? 0); if (!Number.isFinite(v) || v < min || v > 1e12) errors.line_items = `Row ${i + 1}: check the ${k.replace('_', ' ')}`; return v; };
    const type = l.discount_type === 'amount' ? 'amount' as const : 'percent' as const;
    const product = l.product_id ? db.get('SELECT id, name, deleted_at FROM m_products WHERE id = ?', [Number(l.product_id)]) : null;
    if (l.product_id && !product) errors.line_items = `Row ${i + 1}: that product no longer exists`;
    const x: LineItem = { product_id: product?.id ?? null, product_name: String(l.product_name || product?.name || '').slice(0, 255), description: String(l.description ?? '').slice(0, 5000), quantity: n('quantity'), unit_price: n('unit_price', -1e12), discount: n('discount'), discount_type: type, tax_rate: n('tax_rate') };
    if (type === 'percent' && x.discount > 100) errors.line_items = `Row ${i + 1}: discount cannot exceed 100%`;
    x.total = lineAmounts(x).net;
    return x;
  });
  if (list.length > 500) errors.line_items = 'Add at most 500 rows';
  if (Object.keys(errors).length) throw bad(errors.line_items, errors);
  return list;
}
function applyTotals(rec: any, items: LineItem[]): void {
  Object.assign(rec, totals(items, rec.discount, rec.discount_type, rec.shipping, rec.adjustment));
}

function indexRecord(module: string, id: number, rec: any): void {
  const parts: string[] = [];
  for (const fd of getModule(module).fields) {
    const v = rec[fd.key];
    if (!v || fd.encrypted || fd.key === 'name') continue;
    if (fd.type === 'text' || fd.type === 'email' || fd.type === 'url' || fd.type === 'autonumber') parts.push(String(v));
    else if (fd.type === 'phone') parts.push(String(v), String(v).replace(/\D/g, ''), String(v).replace(/\D/g, '').slice(-10));
    else if (fd.type === 'textarea') parts.push(String(v).slice(0, 400));
    else if (fd.type === 'lookup' && fd.key === 'account_id') parts.push(displayValue(fd, v));
  }
  db.run('INSERT OR REPLACE INTO search (rowid, title, body, module) VALUES (?, ?, ?, ?)', [id, rec.name ?? '', parts.join(' ').slice(0, 4000), module]);
}
export { indexRecord };

export function setTags(module: string, id: number, names: string[]): void {
  db.run('DELETE FROM record_tags WHERE record_id = ?', [id]);
  addTags(module, id, names);
}
export function addTags(module: string, id: number, names: string[]): void {
  for (const raw of names.slice(0, 30)) {
    const name = String(raw).trim().slice(0, 40);
    if (!name) continue;
    const t = db.get('SELECT id FROM tags WHERE name = ?', [name])?.id ?? db.insert('tags', { name, color: ['blue', 'green', 'amber', 'purple', 'teal', 'red', 'gray'][Number(db.value('SELECT COUNT(*) FROM tags')) % 7] });
    db.run('INSERT OR IGNORE INTO record_tags (record_id, tag_id, module) VALUES (?, ?, ?)', [id, t, module]);
  }
}

const HISTORY: Record<string, string> = { deals: 'stage', leads: 'status', cases: 'status' };
function trackStage(ctx: Ctx, module: string, id: number, rec: any, old: any | null): void {
  const f = HISTORY[module];
  if (!f || (old && old[f] === rec[f])) return;
  const at = now();
  const last = old ? db.get('SELECT id, at FROM stage_history WHERE record_id = ? AND field = ? ORDER BY id DESC LIMIT 1', [id, f]) : null;
  if (last) db.run('UPDATE stage_history SET seconds = ? WHERE id = ?', [Math.round((Date.parse(at) - Date.parse(last.at)) / 1000), last.id]);
  db.insert('stage_history', { module, record_id: id, field: f, from_value: old?.[f] ?? null, to_value: rec[f], amount: rec.amount ?? null, at, user_id: ctx.user.id });
}

export function createRecord(ctx: Ctx, module: string, input: any, o: SaveOpts = {}): number {
  if (!ctx.system) need(ctx, module, 'create');
  const m = getModule(module);
  return db.tx(() => {
    const given = parseInput(ctx, module, input, null, o);
    const rec: any = {};
    for (const fd of m.fields) {
      if (fd.key in given && given[fd.key] !== null) rec[fd.key] = given[fd.key];
      else if (fd.defaultValue !== null && !(fd.key in given && ctx.source === 'ui-form')) {
        const d = fd.defaultValue;
        rec[fd.key] = fd.type === 'date' && /^today([+-]\d+)?$/.test(String(d)) ? parseValue(ctx, fd, new Date(Date.parse(today(ctx.tz)) + Number(String(d).slice(5) || 0) * 864e5).toISOString().slice(0, 10)) : d;
      } else rec[fd.key] = given[fd.key] ?? null;
    }
    const keys = new Set(Object.keys(given).filter((k) => given[k] !== null));
    const changed = new Set(keys);
    if (input?.layout_id && layoutsOf(module).some((l) => l.id === Number(input.layout_id))) rec.layout_id = Number(input.layout_id);
    if (m.features.currency) Object.assign(rec, currencyOf(input?.currency));
    for (const h of hooks.beforeSave) h(ctx, { module, kind: 'create', rec, old: null, changed, opts: o });
    if (!rec.owner_id) rec.owner_id = ctx.user.id;
    normalise(ctx, module, rec, null, changed, keys);
    const items = m.features.lineItems ? applyLines(module, rec, o.lineItems ?? []) : null;
    if (items) applyTotals(rec, items);
    for (const fd of m.fields) if (fd.type === 'autonumber') rec[fd.key] = nextNumber(fd);
    if (module === 'invoices') rec.amount_paid = 0;
    if (!rec.terms && ['quotes', 'sales_orders', 'invoices'].includes(module)) rec.terms = org().terms || null; // the company's standard terms
    Object.assign(rec, o.raw);
    checkRules(ctx, module, rec, null, changed, o);
    applyFormulas(ctx, module, rec);
    const id = nextIds();
    const at = now();
    Object.assign(rec, { id, created_at: at, created_by: ctx.user.id, modified_at: at, modified_by: ctx.user.id, score: rec.score ?? 0 });
    db.insert(`m_${module}`, { ...dehydrate(module, rec), import_id: o.importId ?? null, layout_id: rec.layout_id ?? null });
    if (items) saveLines(module, id, items);
    if (o.tags?.length) addTags(module, id, o.tags);
    finish(ctx, { module, id, kind: 'create', rec, old: null, changed: [...changed], bulk: !!o.bulk }, o);
    return id;
  });
}

function currencyOf(code: any): { currency: string; fx_rate: number } {
  const c = (code && db.get('SELECT code, rate FROM currencies WHERE code = ? AND active = 1', [String(code)])) || db.get('SELECT code, rate FROM currencies WHERE rate = 1 ORDER BY active DESC LIMIT 1');
  return { currency: c?.code ?? 'USD', fx_rate: c?.rate ?? 1 };
}
function nextNumber(fd: FieldDef): string {
  const row = db.get('SELECT options FROM fields WHERE id = ?', [fd.id])!;
  const o = json<any>(row.options, {});
  const n = Number(o.next) || 1;
  db.run('UPDATE fields SET options = ? WHERE id = ?', [JSON.stringify({ ...o, next: n + 1 }), fd.id]);
  return `${o.prefix ?? ''}${String(n).padStart(o.digits ?? 1, '0')}`;
}
function saveLines(module: string, id: number, items: LineItem[]): void {
  db.run('DELETE FROM line_items WHERE record_id = ?', [id]);
  items.forEach((l, i) => db.insert('line_items', { module, record_id: id, product_id: l.product_id ?? null, product_name: l.product_name, description: l.description, quantity: l.quantity, unit_price: l.unit_price, discount: l.discount, discount_type: l.discount_type, tax_rate: l.tax_rate, total: l.total!, position: i }));
}

export function updateRecord(ctx: Ctx, module: string, id: number, input: any, o: SaveOpts = {}): Rec {
  if (!ctx.system) needRecord(ctx, module, id, 'edit');
  const m = getModule(module);
  return db.tx(() => {
    const old = load(module, id);
    if (!old) throw notFound(`That ${m.label.toLowerCase()} no longer exists`);
    if (o.ifModified && o.ifModified !== old.modified_at) throw conflict(`${userName((old as any).modified_by) || 'Someone'} changed this ${m.label.toLowerCase()} while you were editing. Reload to see the latest version.`);
    if (!ctx.system) assertUnlocked(ctx, module, old);
    const given = parseInput(ctx, module, input, old, o);
    const keys = new Set(Object.keys(given));
    const rec: any = { ...old, ...given };
    const changed = new Set([...keys].filter((k) => !same(old[k], given[k])));
    for (const [k, v] of Object.entries(o.raw ?? {})) { if (getField(module, k) && !same(old[k], v)) changed.add(k); rec[k] = v; }
    if (input?.layout_id && layoutsOf(module).some((l) => l.id === Number(input.layout_id))) rec.layout_id = Number(input.layout_id);
    if (m.features.currency && input?.currency && input.currency !== old.currency) { Object.assign(rec, currencyOf(input.currency)); changed.add('currency'); }
    if (module === 'invoices' && given.status && changed.has('status') && !ctx.system && ['Paid', 'Part paid'].includes(given.status)) throw bad('Record a payment to mark an invoice as paid', { status: 'Set automatically from payments' });
    for (const h of hooks.beforeSave) h(ctx, { module, kind: 'update', rec, old, changed, opts: o });
    normalise(ctx, module, rec, old, changed, keys);
    let items: LineItem[] | null = null;
    if (m.features.lineItems && (o.lineItems || ['discount', 'discount_type', 'shipping', 'adjustment'].some((k) => changed.has(k)))) {
      items = applyLines(module, rec, o.lineItems ?? lineItems(id));
      applyTotals(rec, items);
      for (const k of ['subtotal', 'discount_total', 'tax_total', 'total']) if (!same(rec[k], old[k])) changed.add(k);
    }
    checkRules(ctx, module, rec, old, changed, o);
    applyFormulas(ctx, module, rec);
    for (const { fd } of formulasOf(module)) if (!same(rec[fd.key], old[fd.key])) changed.add(fd.key);
    if (m.features.person && rec.name !== old.name) changed.add('name');
    const linesChanged = !!o.lineItems && JSON.stringify(items!.map(({ id: _i, ...x }) => x)) !== JSON.stringify(lineItems(id).map(({ id: _i, ...x }) => x));
    if (o.tags) setTags(module, id, o.tags);
    if (!changed.size && !linesChanged && !o.raw && rec.layout_id === old.layout_id) return old;
    rec.modified_at = now() > old.modified_at ? now() : new Date(Date.parse(old.modified_at) + 1).toISOString();
    rec.modified_by = ctx.user.id;
    const patch: any = { modified_at: rec.modified_at, modified_by: rec.modified_by, layout_id: rec.layout_id ?? null, ...o.raw };
    for (const k of changed) patch[k] = rec[k];
    if (changed.has('currency')) patch.fx_rate = rec.fx_rate;
    if (m.features.person) patch.name = rec.name;
    db.update(`m_${module}`, id, dehydrate(module, patch));
    if (items && o.lineItems) saveLines(module, id, items);
    finish(ctx, { module, id, kind: 'update', rec, old, changed: [...changed], bulk: !!o.bulk }, o);
    return rec;
  });
}

export function assertUnlocked(ctx: Ctx, module: string, rec: any): void {
  if (isAdmin(ctx)) return;
  if (rec.locked) throw forbidden('This record is locked while it waits for approval');
  for (const l of db.all('SELECT cond, name FROM lock_rules WHERE module = ? AND active = 1', [module])) if (meets(ctx, module, rec, json(l.cond, null))) throw forbidden(`This record is locked (${l.name})`);
}

/** Everything that follows a successful write. */
function finish(ctx: Ctx, e: SaveEvent, o: SaveOpts): void {
  const { module, id, rec, old } = e;
  const m = getModule(module);
  const details: any = {};
  if (e.kind === 'update') {
    details.changes = {};
    for (const k of e.changed) {
      const fd = getField(module, k);
      if (!fd || (fd.readonly && k !== 'name' && fd.type !== 'rollup' && !['total', 'amount_paid'].includes(k)) || (k === 'name' && m.features.person)) continue;
      details.changes[k] = fd.encrypted ? ['•••', '•••'] : [displayValue(fd, old[k]), displayValue(fd, rec[k])];
    }
  }
  if (ctx.source !== 'ui' && ctx.source !== 'ui-form') details.via = ctx.source;
  if (o.importId) details.import = o.importId;
  audit(ctx, e.kind === 'create' ? 'record.create' : 'record.update', { module, recordId: id, name: rec.name, details });
  trackStage(ctx, module, id, rec, old);
  if (e.kind === 'create' || e.changed.some((k) => { const t = getField(module, k)?.type; return t === 'text' || t === 'email' || t === 'phone' || t === 'url' || t === 'textarea' || t === 'autonumber' || k === 'account_id' || k === 'name'; })) indexRecord(module, id, rec);
  if (!o.bulk) refreshRollups(ctx, module, [rec, old]);
  for (const h of hooks.afterSave) h(ctx, e);
  if (!o.silent) for (const h of hooks.automate) h(ctx, e);
  if (!o.bulk) db.afterCommit(() => emit({ type: 'record', module, ids: [id], by: ctx.user.id }));
}

/* ---------- deleting ---------- */

export function deleteRecords(ctx: Ctx, module: string, ids: number[]): number {
  need(ctx, module, 'delete');
  return db.tx(() => {
    const recs: any[] = [];
    for (const id of ids) {
      if (!ctx.system && !canRecord(ctx, module, id, 'edit')) throw forbidden('One or more of these records cannot be deleted by you');
      const r = load(module, id);
      if (!r) continue;
      if (!ctx.system) assertUnlocked(ctx, module, r);
      recs.push(r);
    }
    const at = now();
    for (const r of recs) {
      db.run(`UPDATE ${table(module)} SET deleted_at = ?, deleted_by = ? WHERE id = ?`, [at, ctx.user.id, r.id]);
      db.run('DELETE FROM search WHERE rowid = ?', [r.id]);
      audit(ctx, 'record.delete', { module, recordId: r.id, name: r.name });
    }
    refreshRollups(ctx, module, recs);
    for (const h of hooks.deleted) h(ctx, module, recs);
    db.afterCommit(() => emit({ type: 'record', module, ids: recs.map((r) => r.id), by: ctx.user.id }));
    return recs.length;
  });
}

export function restoreRecords(ctx: Ctx, module: string, ids: number[]): number {
  need(ctx, module, 'delete');
  return db.tx(() => {
    const recs: any[] = [];
    for (const id of ids) {
      const v = visibility(ctx, module, 'edit');
      const row = db.get(`SELECT * FROM ${table(module)} t WHERE id = ? AND deleted_at IS NOT NULL AND (${v.sql})`, [id, ...v.params]);
      if (!row) continue;
      db.run(`UPDATE ${table(module)} SET deleted_at = NULL, deleted_by = NULL WHERE id = ?`, [id]);
      const rec = hydrate(module, { ...row, deleted_at: null });
      indexRecord(module, id, rec);
      audit(ctx, 'record.restore', { module, recordId: id, name: rec.name });
      recs.push(rec);
    }
    refreshRollups(ctx, module, recs);
    for (const h of hooks.restored) h(ctx, module, recs);
    db.afterCommit(() => emit({ type: 'record', module, ids: recs.map((r) => r.id), by: ctx.user.id }));
    return recs.length;
  });
}

/** Permanently remove records and everything attached to them. */
export function purgeRecords(ctx: Ctx, module: string, ids: number[], reason = 'record.purge'): number {
  return db.tx(() => {
    let n = 0;
    if (!ids.length) return 0;
    // Unlink the whole batch at once: one pass per linking column, however many records are removed.
    const set = JSON.stringify(ids);
    for (const m of modules()) for (const fd of m.fields) {
      if (fd.type === 'lookup' && fd.options.module === module) db.run(`UPDATE ${table(m.key)} SET ${q(fd.key)} = NULL WHERE ${q(fd.key)} IN (SELECT value FROM json_each(?))`, [set]);
      if (fd.type === 'related') db.run(`UPDATE ${table(m.key)} SET related_id = NULL, related_module = NULL WHERE related_id IN (SELECT value FROM json_each(?))`, [set]);
    }
    for (const id of ids) {
      const row = db.get(`SELECT id, name FROM ${table(module)} WHERE id = ?`, [id]);
      if (!row) continue;
      for (const t of ['record_tags', 'notes', 'attachments', 'line_items', 'record_members', 'follows', 'recents', 'email_links', 'approvals', 'campaign_members', 'cadence_enrollments', 'reminders', 'consents', 'stage_history', 'touchpoints', 'contact_roles', 'public_links', 'messages', 'sla_timers']) db.run(`DELETE FROM ${t} WHERE record_id = ?`, [id]);
      if (module === 'contacts') { db.run('DELETE FROM contact_roles WHERE contact_id = ?', [id]); db.run('DELETE FROM portal_users WHERE contact_id = ?', [id]); }
      if (module === 'invoices') db.run('DELETE FROM payments WHERE invoice_id = ?', [id]);
      if (module === 'price_books') db.run('DELETE FROM price_entries WHERE price_book_id = ?', [id]);
      if (module === 'products') db.run('DELETE FROM price_entries WHERE product_id = ?', [id]);
      db.run('DELETE FROM search WHERE rowid = ?', [id]);
      db.run(`DELETE FROM ${table(module)} WHERE id = ?`, [id]);
      audit(ctx, reason, { module, recordId: id, name: reason === 'record.erase' ? '(erased)' : row.name });
      n++;
    }
    // Emails no longer linked to anything are removed too.
    db.run('DELETE FROM emails WHERE id NOT IN (SELECT email_id FROM email_links) AND campaign_id IS NULL AND direction = \'in\' AND account_id IN (SELECT id FROM email_accounts WHERE inbound = \'match\')');
    return n;
  });
}

/* ---------- bulk ---------- */

/** Resolve a selection (“these ids” or “everything in this view”) to ids the user may change. */
export async function resolveSelection(ctx: Ctx, module: string, sel: { ids?: number[]; query?: ListQuery }, max = 50000): Promise<number[]> {
  if (sel.ids) return sel.ids.map(Number).filter(Number.isInteger).slice(0, max);
  const w = whereFor(ctx, module, sel.query ?? {});
  const rows = await db.read(`SELECT t.id FROM ${table(module)} t WHERE ${w.sql} ORDER BY t.id DESC LIMIT ?`, [...w.params, max + 1]);
  if (rows.length > max) throw bad(`Select fewer than ${max.toLocaleString('en-US')} records`);
  return rows.map((r) => r.id);
}

export interface BulkResult { done: number; failed: number; errors: { id: number; message: string }[] }
/** Apply `fn` to many records in small transactions, letting other requests through in between. */
export async function eachRecord(ids: number[], fn: (id: number) => void, onProgress?: (n: number) => void): Promise<BulkResult> {
  const out: BulkResult = { done: 0, failed: 0, errors: [] };
  for (let i = 0; i < ids.length; i += 100) {
    db.tx(() => {
      for (const id of ids.slice(i, i + 100)) {
        try { db.tx(() => fn(id)); out.done++; } catch (e) {
          if (!(e instanceof AppError)) throw e;
          out.failed++;
          if (out.errors.length < 50) out.errors.push({ id, message: e.message });
        }
      }
    });
    onProgress?.(Math.min(ids.length, i + 100));
    await new Promise((r) => setImmediate(r));
  }
  return out;
}

export { can, hasModule, round2, usersById, fieldMap };

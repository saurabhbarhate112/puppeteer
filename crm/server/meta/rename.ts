/** Renaming a choice keeps everything that mentions it working: records, saved filters, rules, automation, reports. */
import { db, json, q } from '../db/index.ts';
import { getField, table } from './service.ts';

export interface Rename { from: string; to: string }
const WHERE: [string, string[]][] = [
  ['views', ['filter']], ['layout_rules', ['cond']], ['validation_rules', ['cond']], ['lock_rules', ['cond']], ['sharing_rules', ['cond']], ['territories', ['rules']],
  ['workflows', ['trigger_def', 'branches']], ['approval_processes', ['cond', 'on_approve', 'on_reject']], ['blueprints', ['cond', 'transitions', 'slas']], ['assignment_rules', ['entries']], ['scoring_rules', ['rules']], ['cadences', ['enrol']], ['macros', ['actions']], ['webforms', ['fields']], ['reports', ['def']], ['dashboards', ['widgets']], ['fields', ['options']],
];
/** Replace values that belong to one field inside any stored definition. `ctx` is the module the current part talks about. */
function walk(node: any, ctx: string | null, module: string, key: string, sub: (v: any) => any): any {
  if (Array.isArray(node)) return node.map((x) => walk(x, ctx, module, key, sub));
  if (!node || typeof node !== 'object') return node;
  const here = typeof node.module === 'string' ? node.module : ctx, out: any = {};
  const mine = (path: any): boolean => { if (typeof path !== 'string' || !here) return false; const [a, b] = path.split('.'); return b ? b === key && getField(here, a)?.options.module === module : a === key && here === module; };
  for (const [k, v] of Object.entries(node)) {
    if (k === 'value' && (mine(node.field) || (node.field === undefined && mine(node.key)))) out[k] = sub(v);
    else if (k === 'to' && node.on === 'field' && node.fields?.some?.(mine)) out[k] = sub(v);
    else if (k === 'values' && here === module && v && typeof v === 'object' && !Array.isArray(v)) out[k] = Object.fromEntries(Object.entries(v).map(([f, x]) => [f, f === key ? sub(x) : x]));
    else out[k] = walk(v, here, module, key, sub);
  }
  return out;
}

export function renameOptions(module: string, key: string, list: Rename[], o: { records?: boolean } = {}): void {
  const fd = getField(module, key), pairs = list.filter((x) => x.from !== x.to);
  if (!fd || !pairs.length) return;
  const map = new Map(pairs.map((x) => [x.from, x.to])), one = (v: any) => (typeof v === 'string' ? map.get(v) ?? v : v), sub = (v: any) => (Array.isArray(v) ? v.map(one) : one(v));
  if (o.records !== false) {
    const t = table(module), c = q(key), like = (v: string) => `%${JSON.stringify(v).slice(1, -1).replace(/[\\%_]/g, (x) => '\\' + x)}%`;
    // Two passes, so choices can swap names without colliding.
    const step = (from: string, to: string) => fd.type === 'multipicklist'
      ? db.run(`UPDATE ${t} SET ${c} = (SELECT json_group_array(CASE WHEN value = ? THEN ? ELSE value END) FROM json_each(${c})) WHERE ${c} LIKE ? ESCAPE '\\'`, [from, to, like(from)])
      : db.run(`UPDATE ${t} SET ${c} = ? WHERE ${c} = ?`, [to, from]);
    pairs.forEach((p, i) => step(p.from, `~renaming~${i}~`));
    pairs.forEach((p, i) => step(`~renaming~${i}~`, p.to));
    db.run('UPDATE fields SET default_value = ? WHERE id = ? AND default_value IS NOT NULL', [JSON.stringify(sub(json(db.value('SELECT default_value FROM fields WHERE id = ?', [fd.id]), null))), fd.id]);
  }
  for (const [tbl, cols] of WHERE) {
    const own = !['territories', 'dashboards'].includes(tbl);
    for (const r of db.all(`SELECT id${own ? ', module' : ''}${tbl === 'blueprints' ? ', field' : ''}, ${cols.join(', ')} FROM ${tbl}`)) {
      const next: Record<string, string> = {};
      for (const c of cols) {
        if (!r[c]) continue;
        const was = json<any>(r[c], null);
        let v = tbl === 'territories' ? Object.fromEntries(Object.entries(was ?? {}).map(([m, f]) => [m, walk(f, m, module, key, sub)])) : walk(was, own ? r.module : null, module, key, sub);
        if (tbl === 'blueprints' && r.module === module && r.field === key) v = c === 'transitions' ? v.map((x: any) => ({ ...x, from: sub(x.from), to: one(x.to) })) : c === 'slas' ? v.map((x: any) => ({ ...x, state: one(x.state), ...(x.moveTo ? { moveTo: one(x.moveTo) } : {}) })) : v;
        if (tbl === 'fields' && r.module === module && v?.dependsOn === key && v.dependency) v = { ...v, dependency: Object.fromEntries(Object.entries(v.dependency).map(([k, x]) => [one(k), x])) };
        const text = JSON.stringify(v);
        if (text !== JSON.stringify(was)) next[c] = text;
      }
      if (Object.keys(next).length) db.update(tbl, r.id, next);
    }
  }
}

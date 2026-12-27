/** Find records that describe the same person or company, and merge them without losing anything. */
import { db, marks, q } from '../db/index.ts';
import { getField, getModule, modules, table } from '../meta/service.ts';
import { can, need, needRecord, visibility, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad } from '../core/errors.ts';
import { deleteRecords, load, updateRecord } from '../core/records.ts';

const RULES: Record<string, { key: string; label: string; sql: (a: string) => string }[]> = {};
const lower = (k: string) => (a: string) => `NULLIF(LOWER(TRIM(${a}.${q(k)})), '')`;
const phone = (k: string) => (a: string) => `CASE WHEN LENGTH(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(${a}.${q(k)}, ' ', ''), '-', ''), '(', ''), ')', ''), '.', '')) >= 7 THEN SUBSTR(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(${a}.${q(k)}, ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), -9) END`;
export function dedupeRules(module: string) {
  if (RULES[module]) return RULES[module].filter((r) => getField(module, r.key));
  const m = getModule(module);
  RULES[module] = [
    ...m.fields.filter((x) => x.type === 'email' && !x.encrypted).map((x) => ({ key: x.key, label: x.label, sql: lower(x.key) })),
    ...m.fields.filter((x) => x.type === 'phone' && !x.encrypted).map((x) => ({ key: x.key, label: x.label, sql: phone(x.key) })),
    { key: 'name', label: m.features.person ? 'Full name' : getField(module, 'name')!.label, sql: lower('name') },
    ...m.fields.filter((x) => x.key === 'website' || x.key === 'code' || x.key === 'tax_id').map((x) => ({ key: x.key, label: x.label, sql: lower(x.key) })),
  ];
  return RULES[module];
}

export async function findDuplicates(ctx: Ctx, module: string, by: string): Promise<{ value: string; records: any[] }[]> {
  need(ctx, module, 'read');
  const rule = dedupeRules(module).find((r) => r.key === by);
  if (!rule) throw bad('Choose what to compare');
  const v = visibility(ctx, module, 'read');
  const extra = module === 'leads' ? ' AND t.converted_at IS NULL' : '';
  const groups = await db.read(`SELECT ${rule.sql('t')} AS v, COUNT(*) AS n, json_group_array(t.id) AS ids FROM ${table(module)} t WHERE t.deleted_at IS NULL${extra} AND ${v.sql} GROUP BY v HAVING v IS NOT NULL AND n > 1 ORDER BY n DESC, v LIMIT 100`, v.params);
  const cols = ['id', 'name', 'owner_id', 'created_at', 'modified_at', ...['email', 'phone', 'mobile', 'company', 'website'].filter((k) => getField(module, k))];
  return groups.map((g) => { const ids = (JSON.parse(g.ids) as number[]).slice(0, 10); return { value: String(g.v), records: db.all(`SELECT ${cols.map(q).join(', ')} FROM ${table(module)} WHERE id IN (${marks(ids.length)}) ORDER BY created_at`, ids) }; });
}

/** Keep `master`, fold the others into it. `values` are the field choices made on screen. */
export function mergeRecords(ctx: Ctx, module: string, master: number, others: number[], values: any): void {
  if (!others.length || others.includes(master)) throw bad('Choose at least two different records');
  need(ctx, module, 'delete');
  for (const id of [master, ...others]) needRecord(ctx, module, id, 'edit');
  db.tx(() => {
    const keep = load(module, master)!;
    const fill: any = {};
    for (const id of others) {
      const o = load(module, id)!;
      for (const fd of getModule(module).fields) {
        if (fd.readonly || fd.key === 'owner_id' || fd.type === 'subform') continue;
        const empty = (x: any) => x === null || x === undefined || x === '' || (Array.isArray(x) && !x.length);
        if (empty(keep[fd.key]) && empty(fill[fd.key]) && !empty(o[fd.key])) fill[fd.key] = o[fd.key];
      }
      // Everything that pointed at the duplicate now points at the kept record.
      for (const t of ['notes', 'attachments', 'messages', 'consents', 'stage_history']) db.run(`UPDATE ${t} SET record_id = ? WHERE record_id = ?`, [master, id]);
      for (const t of ['record_tags', 'email_links', 'record_members', 'follows', 'campaign_members', 'touchpoints', 'contact_roles']) { db.run(`UPDATE OR IGNORE ${t} SET record_id = ? WHERE record_id = ?`, [master, id]); db.run(`DELETE FROM ${t} WHERE record_id = ?`, [id]); }
      if (module === 'contacts') { db.run('UPDATE OR IGNORE contact_roles SET contact_id = ? WHERE contact_id = ?', [master, id]); db.run('DELETE FROM contact_roles WHERE contact_id = ?', [id]); db.run('UPDATE OR IGNORE portal_users SET contact_id = ? WHERE contact_id = ?', [master, id]); db.run('DELETE FROM portal_users WHERE contact_id = ?', [id]); }
      if (module === 'products') { db.run('UPDATE line_items SET product_id = ? WHERE product_id = ?', [master, id]); db.run('UPDATE OR IGNORE price_entries SET product_id = ? WHERE product_id = ?', [master, id]); db.run('UPDATE stock_moves SET product_id = ? WHERE product_id = ?', [master, id]); }
      for (const m of modules()) for (const fd of m.fields) {
        if (fd.type === 'lookup' && fd.options.module === module) db.run(`UPDATE ${table(m.key)} SET ${q(fd.key)} = ? WHERE ${q(fd.key)} = ?`, [master, id]);
        if (fd.type === 'related') db.run(`UPDATE ${table(m.key)} SET related_id = ? WHERE related_id = ?`, [master, id]);
      }
      const last = o.last_activity_at;
      if (last) db.run(`UPDATE ${table(module)} SET last_activity_at = MAX(COALESCE(last_activity_at, ''), ?) WHERE id = ?`, [last, master]);
    }
    const names = others.map((id) => load(module, id)!.name);
    deleteRecords({ ...ctx, system: true }, module, others);
    updateRecord(ctx, module, master, { ...fill, ...values }, { loose: true, transition: true, silent: true });
    audit(ctx, 'record.merge', { module, recordId: master, name: keep.name, details: { merged: names, ids: others } });
  });
}
export { can };

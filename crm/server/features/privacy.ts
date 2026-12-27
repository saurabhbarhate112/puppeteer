/** GDPR helpers: hand over, erase, and record consent. */
import { db, now } from '../db/index.ts';
import { getField, getModule, hasModule, modules, table } from '../meta/service.ts';
import { needRecord, requireAdmin, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad } from '../core/errors.ts';
import { load, purgeRecords } from '../core/records.ts';
import { displayValue } from '../core/values.ts';

const PEOPLE = ['leads', 'contacts'];
/** Everything held about one person, in a readable structure. */
export function personalData(ctx: Ctx, module: string, id: number): any {
  requireAdmin(ctx, 'data');
  needRecord(ctx, module, id);
  const rec = load(module, id)!;
  const show = (m: string, r: any) => Object.fromEntries(getModule(m).fields.map((f) => [f.label, f.type === 'related' ? displayValue(f, r.related) : displayValue(f, r[f.key])]).filter(([, v]) => v !== '' && v !== null));
  const linked: any = {};
  for (const m of modules()) {
    const cols = m.fields.filter((f) => f.type === 'lookup' && f.options.module === module);
    const rel = m.fields.some((f) => f.type === 'related');
    const where = [...cols.map((f) => `"${f.key}" = ${Number(id)}`), ...(rel ? [`related_id = ${Number(id)}`] : [])].join(' OR ');
    if (!where) continue;
    const rows = db.all(`SELECT id FROM ${table(m.key)} WHERE (${where}) AND deleted_at IS NULL LIMIT 2000`);
    if (rows.length) linked[m.plural] = rows.map((r) => show(m.key, load(m.key, r.id)));
  }
  audit(ctx, 'privacy.export', { module, recordId: id, name: rec.name });
  return {
    exported: now(), type: getModule(module).label, details: show(module, rec), linked,
    notes: db.all('SELECT body, created_at FROM notes WHERE record_id = ?', [id]),
    emails: db.all('SELECT e.direction, e.from_addr, e.to_addrs, e.subject, e.body_text, e.at FROM emails e JOIN email_links l ON l.email_id = e.id WHERE l.record_id = ? ORDER BY e.at', [id]),
    messages: db.all('SELECT channel, direction, number, body, at FROM messages WHERE record_id = ?', [id]),
    consents: db.all('SELECT purpose, basis, status, note, at FROM consents WHERE record_id = ?', [id]),
    files: db.all('SELECT f.name, f.size, a.created_at FROM attachments a JOIN files f ON f.id = a.file_id WHERE a.record_id = ?', [id]),
  };
}
/** Right to be forgotten: the person, their messages and their traces in the audit log's names. */
export function erasePerson(ctx: Ctx, module: string, id: number): void {
  requireAdmin(ctx, 'data');
  needRecord(ctx, module, id);
  if (!PEOPLE.includes(module) && !getField(module, 'email')) throw bad('Only people can be erased');
  db.tx(() => {
    const rec = load(module, id)!;
    const emails = db.all('SELECT email_id FROM email_links WHERE record_id = ?', [id]).map((r) => r.email_id);
    for (const e of emails) if (!db.get("SELECT 1 FROM email_links WHERE email_id = ? AND record_id <> ? AND module IN ('leads', 'contacts')", [e, id])) { db.run('DELETE FROM email_links WHERE email_id = ?', [e]); db.run('DELETE FROM emails WHERE id = ?', [e]); }
    // The log itself stays; what it says about the person does not.
    db.exec('DROP TRIGGER audit_no_update');
    db.run("UPDATE audit_log SET name = '(erased)', details = NULL WHERE record_id = ?", [id]);
    db.exec("CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'The audit log cannot be changed'); END");
    db.run('DELETE FROM webform_entries WHERE record_id = ?', [id]);
    db.run('DELETE FROM notifications WHERE record_id = ?', [id]);
    if (rec.email) db.run('DELETE FROM jobs WHERE record_id = ?', [id]);
    purgeRecords(ctx, module, [id], 'record.erase');
    db.reset();
  });
}
export function addConsent(ctx: Ctx, module: string, id: number, d: { purpose: string; basis: string; status: string; note?: string }): void {
  needRecord(ctx, module, id, 'edit');
  if (!hasModule(module)) throw bad('Unknown module');
  db.insert('consents', { record_id: id, module, purpose: d.purpose, basis: d.basis, status: d.status, note: d.note ?? '', at: now(), user_id: ctx.user.id });
  audit(ctx, 'privacy.consent', { module, recordId: id, details: d });
}

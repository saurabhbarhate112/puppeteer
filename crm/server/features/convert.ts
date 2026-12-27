/** Lead conversion: one lead → company + contact + (optionally) deal, carrying history across. */
import { db, now, q } from '../db/index.ts';
import { getField, getModule, pipelines } from '../meta/service.ts';
import { need, needRecord, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, notFound } from '../core/errors.ts';
import { addTags, assertUnlocked, createRecord, load, updateRecord } from '../core/records.ts';
import { today, addDays } from '../../shared/dates.ts';
import { stopCadences } from '../automation/cadences.ts';

export interface ConvertOptions { accountId?: number | null; contactId?: number | null; createDeal?: boolean; dealName?: string; amount?: number | null; closeDate?: string; pipeline?: string; stage?: string; ownerId?: number }

/** Existing records that look like this lead, so people don't create duplicates. */
export function conversionMatches(ctx: Ctx, id: number): { accounts: any[]; contacts: any[] } {
  needRecord(ctx, 'leads', id);
  const l = load('leads', id)!;
  return {
    accounts: l.company ? db.all('SELECT id, name FROM m_accounts WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL LIMIT 5', [l.company]) : [],
    contacts: l.email ? db.all('SELECT id, name FROM m_contacts WHERE email = ? AND deleted_at IS NULL LIMIT 5', [l.email]) : [],
  };
}

/** Custom fields with the same label and type are carried over. */
function customValues(from: string, to: string, rec: any): any {
  const out: any = {};
  for (const a of getModule(from).fields) {
    if (a.system || rec[a.key] === null || rec[a.key] === undefined) continue;
    const b = getModule(to).fields.find((x) => !x.readonly && x.type === a.type && x.label.toLowerCase() === a.label.toLowerCase());
    if (b) out[b.key] = rec[a.key];
  }
  return out;
}

export function convertLead(ctx: Ctx, id: number, o: ConvertOptions = {}): { accountId: number | null; contactId: number; dealId: number | null } {
  if (!ctx.system) {
    needRecord(ctx, 'leads', id, 'edit');
    need(ctx, 'contacts', 'create');
    if (!o.accountId) need(ctx, 'accounts', 'create');
    if (o.createDeal) need(ctx, 'deals', 'create');
  }
  return db.tx(() => {
    const l = load('leads', id);
    if (!l) throw notFound('That lead no longer exists');
    if (l.converted) throw bad('This lead has already been converted');
    if (!ctx.system) assertUnlocked(ctx, 'leads', l);
    const owner = o.ownerId ?? l.owner_id;
    const pick = (...keys: string[]) => Object.fromEntries(keys.filter((k) => l[k] !== null && l[k] !== undefined).map((k) => [k, l[k]]));
    const s = { loose: true };
    let accountId = o.accountId ?? null;
    if (!accountId && l.company) {
      accountId = createRecord(ctx, 'accounts', {
        name: l.company, ...pick('website', 'phone', 'industry', 'annual_revenue', 'employees'), owner_id: owner,
        billing_street: l.street, billing_city: l.city, billing_state: l.state, billing_zip: l.zip, billing_country: l.country, ...customValues('leads', 'accounts', l),
      }, s);
    }
    const contactId = o.contactId ?? createRecord(ctx, 'contacts', { ...pick('first_name', 'last_name', 'title', 'email', 'phone', 'mobile', 'source', 'street', 'city', 'state', 'zip', 'country', 'description', 'email_opt_out'), account_id: accountId, owner_id: owner, ...customValues('leads', 'contacts', l) }, s);
    let dealId: number | null = null;
    if (o.createDeal) {
      const p = pipelines().find((x) => x.name === o.pipeline) ?? pipelines().find((x) => x.isDefault)!;
      dealId = createRecord(ctx, 'deals', { name: o.dealName?.trim() || l.company || `${l.name} deal`, amount: o.amount ?? null, account_id: accountId, contact_id: contactId, close_date: o.closeDate || addDays(today(ctx.tz), 30), pipeline: p.name, stage: o.stage || p.stages[0].name, source: l.source, owner_id: owner, ...customValues('leads', 'deals', l) }, s);
    }
    // History follows the person.
    const tags = db.all('SELECT g.name FROM record_tags rt JOIN tags g ON g.id = rt.tag_id WHERE rt.record_id = ?', [id]).map((t) => t.name);
    for (const [m, to] of [['contacts', contactId], ['accounts', accountId], ['deals', dealId]] as const) if (to && tags.length) addTags(m, to, tags);
    db.run("UPDATE attachments SET module = 'contacts', record_id = ? WHERE record_id = ?", [contactId, id]);
    db.run("UPDATE OR IGNORE email_links SET module = 'contacts', record_id = ? WHERE record_id = ?", [contactId, id]);
    if (dealId) db.run("INSERT OR IGNORE INTO email_links (email_id, record_id, module) SELECT email_id, ?, 'deals' FROM email_links WHERE record_id = ?", [dealId, contactId]);
    db.run("UPDATE messages SET module = 'contacts', record_id = ? WHERE record_id = ?", [contactId, id]);
    db.run("UPDATE OR IGNORE campaign_members SET module = 'contacts', record_id = ? WHERE record_id = ?", [contactId, id]);
    db.run("UPDATE consents SET module = 'contacts', record_id = ? WHERE record_id = ?", [contactId, id]);
    const target = dealId ? { m: 'deals', id: dealId } : { m: 'contacts', id: contactId };
    db.run('UPDATE notes SET module = ?, record_id = ? WHERE record_id = ?', [target.m, target.id, id]);
    for (const t of ['tasks', 'meetings', 'calls']) db.run(`UPDATE ${q('m_' + t)} SET related_module = ?, related_id = ?, contact_id = COALESCE(contact_id, ?) WHERE related_id = ?`, [target.m, target.id, contactId, id]);
    updateRecord(ctx, 'leads', id, {}, { raw: { converted_at: now(), converted: JSON.stringify({ accountId, contactId, dealId }) }, silent: true });
    if (getField('leads', 'status')?.options.options?.some((x) => x.value === 'Qualified') && l.status !== 'Qualified') updateRecord({ ...ctx, system: true }, 'leads', id, { status: 'Qualified' }, { silent: true, transition: true });
    audit(ctx, 'lead.convert', { module: 'leads', recordId: id, name: l.name, details: { accountId, contactId, dealId } });
    db.run('DELETE FROM search WHERE rowid = ?', [id]);
    stopCadences(ctx, id, 'converted');
    return { accountId, contactId, dealId };
  });
}

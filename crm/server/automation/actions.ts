/** The one executor behind workflows, blueprints, approvals, macros and buttons. */
import type { Action } from '../../shared/types.ts';
import { addDays, addMonths, today, zonedToUtc } from '../../shared/dates.ts';
import { db, now } from '../db/index.ts';
import { getField, getModule, hasModule } from '../meta/service.ts';
import { managerOf, systemCtx, expandPeople, usersById, type Ctx } from '../core/access.ts';
import { bad } from '../core/errors.ts';
import { merge } from '../core/merge.ts';
import { notify } from '../core/notify.ts';
import { addTags, createRecord, load, updateRecord } from '../core/records.ts';
import { isEmail } from '../core/values.ts';
import { queueEmail } from '../mail/send.ts';
import { enqueue } from './jobs.ts';
import { assignByRule } from './assignment.ts';
import { enrol } from './cadences.ts';
import { convertLead } from '../features/convert.ts';

/** 'owner' | 'creator' | 'manager' | 'user:3' | 'role:2' | 'group:1' → user ids. */
export function people(tokens: string[] | string | undefined, rec: any, ctx: Ctx): number[] {
  const out: number[] = [];
  for (const t of [tokens ?? 'owner'].flat()) {
    if (t === 'owner') out.push(rec?.owner_id ?? ctx.user.id);
    else if (t === 'creator') out.push(rec?.created_by ?? ctx.user.id);
    else if (t === 'manager') { const m = managerOf(rec?.owner_id ?? ctx.user.id); if (m) out.push(m); } else if (t === 'me') out.push(ctx.user.id);
    else { const [type, id] = t.split(':'); if (['user', 'role', 'group'].includes(type)) out.push(...expandPeople([{ type, id: Number(id) }])); }
  }
  return [...new Set(out)].filter((id) => usersById().get(id)?.active);
}

const PERSON = ['contacts', 'leads'];
/** Links from an activity to the record it is about. */
export function activityLinks(module: string, rec: any): any {
  const x: any = { related: { module, id: rec.id } };
  if (module === 'contacts') x.contact_id = rec.id;
  else if (rec.contact_id && getField(module, 'contact_id')) x.contact_id = rec.contact_id;
  return x;
}
/** Best email address for a record: its own, or its contact's / company's / vendor's. */
export function emailOf(module: string, rec: any): string | null {
  if (rec.email) return rec.email;
  for (const [k, m] of [['contact_id', 'contacts'], ['account_id', 'accounts'], ['vendor_id', 'vendors']]) {
    if (getField(module, k) && rec[k]) { const r = load(m, rec[k]); if (r?.email) return r.email; }
  }
  if (rec.related?.id && hasModule(rec.related.module) && rec.related.module !== module) { const r = load(rec.related.module, rec.related.id); if (r) return emailOf(rec.related.module, r); }
  return null;
}
export function phoneOf(module: string, rec: any): string | null {
  if (rec.mobile || rec.phone) return rec.mobile || rec.phone;
  for (const [k, m] of [['contact_id', 'contacts'], ['account_id', 'accounts']]) if (getField(module, k) && rec[k]) { const r = load(m, rec[k]); if (r?.mobile || r?.phone) return r.mobile || r.phone; }
  return null;
}

/** 'today+7', '{{tag}}' or a plain value. */
function resolveValue(ctx: Ctx, module: string, key: string, v: any, rec: any, srcModule = module): any {
  const fd = getField(module, key);
  if (typeof v !== 'string' || !fd) return v;
  const rel = /^(today|now)(?:([+-]\d+)([dwm])?)?$/.exec(v);
  if (rel && (fd.type === 'date' || fd.type === 'datetime')) {
    const n = Number(rel[2] ?? 0);
    const base = today(ctx.tz);
    const d = rel[3] === 'm' ? addMonths(base, n) : addDays(base, n * (rel[3] === 'w' ? 7 : 1));
    return fd.type === 'date' ? d : rel[1] === 'now' && !n ? now() : zonedToUtc(d, '09:00', ctx.tz);
  }
  if (fd.type === 'user') return people(v, rec, ctx)[0] ?? null;
  const copy = /^\{\{\s*([a-z0-9_]+)\s*\}\}$/.exec(v);
  if (copy && getField(srcModule, copy[1])) return rec[copy[1]]; // copy the raw value, not its display text
  return v.includes('{{') ? merge(v, srcModule, rec) : v;
}

export interface RunInfo { source: string; userId?: number }

/** Run a list of actions on a record. Later actions see the effects of earlier ones. */
export function runActions(parent: Ctx, module: string, id: number, actions: Action[], info: RunInfo, given?: any): string[] {
  const ctx = systemCtx(parent.user.id, { depth: parent.depth + 1, ip: parent.ip, source: info.source });
  const log: string[] = [];
  for (const a of actions ?? []) {
    const rec = given ?? load(module, id);
    if (!rec) break;
    if (given && !['send_email', 'notify', 'webhook', 'post_chat'].includes(a.type)) continue; // record is gone: only outward actions make sense
    log.push(runOne(ctx, module, rec, a, info));
  }
  return log;
}

function runOne(ctx: Ctx, module: string, rec: any, a: Action, info: RunInfo): string {
  const id = rec.id as number;
  switch (a.type) {
    case 'update_field': {
      const fd = getField(module, a.field);
      if (!fd || fd.readonly) throw bad(`Cannot update “${a.field}”`);
      const v = resolveValue(ctx, module, a.field, a.value, rec);
      updateRecord(ctx, module, id, { [a.field]: v }, { transition: true });
      return `Updated ${fd.label}`;
    }
    case 'create_task': {
      const owner = people(a.assignTo, rec, ctx)[0] ?? ctx.user.id;
      createRecord(ctx, 'tasks', { name: merge(a.subject, module, rec).slice(0, 255) || 'Follow up', due_date: addDays(today(ctx.tz), Number(a.dueInDays) || 0), priority: a.priority || 'Normal', description: merge(a.description ?? '', module, rec), owner_id: owner, ...activityLinks(module, rec) });
      return 'Created a task';
    }
    case 'create_meeting': case 'create_call': {
      const start = zonedToUtc(addDays(today(ctx.tz), Number(a.inDays) || 0), a.time || '10:00', ctx.tz);
      const base = { name: merge(a.subject, module, rec).slice(0, 255) || (a.type === 'create_call' ? 'Call' : 'Meeting'), start_at: start, owner_id: rec.owner_id ?? ctx.user.id, ...activityLinks(module, rec) };
      if (a.type === 'create_call') createRecord(ctx, 'calls', { ...base, phone_number: phoneOf(module, rec) });
      else createRecord(ctx, 'meetings', { ...base, end_at: new Date(Date.parse(start) + (a.durationMin || 30) * 60000).toISOString() });
      return a.type === 'create_call' ? 'Scheduled a call' : 'Scheduled a meeting';
    }
    case 'create_record': {
      if (!hasModule(a.module)) throw bad('That module no longer exists');
      const values: any = { owner_id: rec.owner_id };
      for (const [k, v] of Object.entries(a.values ?? {})) values[k] = resolveValue(ctx, a.module, k, v, rec, module);
      const link = a.linkField ? getField(a.module, a.linkField) : getModule(a.module).fields.find((x) => (x.type === 'lookup' && x.options.module === module) || x.type === 'related');
      if (link) values[link.key] = link.type === 'related' ? { module, id } : id;
      if (!values.name && !getModule(a.module).features.person) values.name = rec.name;
      createRecord(ctx, a.module, values, { loose: true });
      return `Created a ${getModule(a.module).label.toLowerCase()}`;
    }
    case 'send_email': {
      const to = new Set<string>();
      for (const t of a.to ?? ['record']) {
        if (t === 'record') { const e = emailOf(module, rec); if (e) to.add(e); } else if (isEmail(t)) to.add(t);
        else if (getField(module, t)?.type === 'email') { if (rec[t]) to.add(rec[t]); } else for (const u of people(t, rec, ctx)) to.add(usersById().get(u)!.email);
      }
      if (!to.size) return 'No email address, nothing sent';
      const customer = (a.to ?? ['record']).some((t) => t === 'record' || getField(module, t)?.type === 'email');
      const n = queueEmail({ module, recordId: id, rec, to: [...to], templateId: a.templateId, subject: a.subject, body: a.body, userId: info.userId ?? rec.owner_id ?? ctx.user.id, automated: customer });
      return n ? `Emailed ${[...to].join(', ')}` : 'Skipped email: the person has opted out';
    }
    case 'send_sms': {
      const number = phoneOf(module, rec);
      if (!number) return 'No phone number, nothing sent';
      enqueue('sms.send', { module, recordId: id, number, body: merge(a.body, module, rec), channel: a.channel ?? 'sms', userId: rec.owner_id ?? ctx.user.id }, { recordId: id });
      return `Queued a message to ${number}`;
    }
    case 'notify': {
      notify(people(a.to, rec, ctx), 'automation', merge(a.message, module, rec) || rec.name, { module, recordId: id });
      return 'Sent a notification';
    }
    case 'post_chat': enqueue('chat.post', { text: merge(a.message, module, rec), module, id }, { recordId: id }); return 'Queued a chat message';
    case 'assign': {
      const owner = a.ruleId ? assignByRule(ctx, module, rec, a.ruleId)?.userId : people(a.to, rec, ctx)[0];
      if (owner && owner !== rec.owner_id) updateRecord(ctx, module, id, { owner_id: owner });
      return owner ? `Assigned to ${usersById().get(owner)?.name}` : 'Nobody available to assign';
    }
    case 'add_tags': addTags(module, id, a.tags); return `Tagged ${a.tags.join(', ')}`;
    case 'remove_tags': for (const t of a.tags) db.run('DELETE FROM record_tags WHERE record_id = ? AND tag_id = (SELECT id FROM tags WHERE name = ?)', [id, t]); return `Removed tags ${a.tags.join(', ')}`;
    case 'webhook': {
      const url = merge(a.url, module, rec, { extra: undefined });
      const { _refs, ...data } = rec;
      const body = a.method === 'GET' ? undefined : a.body?.trim() ? merge(a.body, module, rec) : JSON.stringify({ event: info.source, module, id, record: data });
      enqueue('webhook', { url, method: a.method ?? 'POST', headers: a.headers ?? {}, body }, { recordId: id });
      return `Queued webhook to ${url}`;
    }
    case 'convert_lead': if (module !== 'leads' || rec.converted) return 'Already converted'; convertLead(ctx, id, { createDeal: a.createDeal }); return 'Converted the lead';
    case 'start_cadence': return enrol(ctx, a.cadenceId, module, id) ? 'Started a cadence' : 'Already in that cadence';
    case 'add_note': db.insert('notes', { module, record_id: id, user_id: ctx.user.id, body: merge(a.body, module, rec), created_at: now() }); return 'Added a note';
    default: throw bad('Unknown action');
  }
}

/** Reject broken action lists when they are saved, not when they run. */
const ACTION_TYPES = ['update_field', 'create_task', 'create_meeting', 'create_call', 'create_record', 'send_email', 'send_sms', 'notify', 'post_chat', 'assign', 'add_tags', 'remove_tags', 'webhook', 'convert_lead', 'start_cadence', 'add_note'];
export function checkActions(module: string, actions: Action[]): Action[] {
  for (const a of actions ?? []) {
    if (!ACTION_TYPES.includes(a.type)) throw bad(`Unknown action “${String(a.type).slice(0, 40)}”`);
    if (a.type === 'add_note' && !a.body?.trim()) throw bad('Write the note');
    if (a.type === 'update_field') { const fd = getField(module, a.field); if (!fd || fd.readonly) throw bad('Choose a field to update'); }
    if (a.type === 'create_task' && !a.subject?.trim()) throw bad('Give the task a subject');
    if ((a.type === 'create_call' || a.type === 'create_meeting') && !a.subject?.trim()) throw bad(`Give the ${a.type === 'create_call' ? 'call' : 'meeting'} a subject`);
    if (a.type === 'assign' && !a.to && !a.ruleId) throw bad('Choose who becomes the owner');
    if (a.type === 'send_sms' && !a.body?.trim()) throw bad('Write the text message');
    if (a.type === 'post_chat' && !a.message?.trim()) throw bad('Write the chat message');
    if (a.type === 'send_email' && !a.templateId && !(a.subject?.trim() && a.body?.trim())) throw bad('Choose an email template or write a subject and message');
    if (a.type === 'send_email' && !a.to?.length) throw bad('Choose who receives the email');
    if (a.type === 'webhook' && !/^https?:\/\//i.test(a.url ?? '')) throw bad('Enter the full web address for the webhook');
    if (a.type === 'notify' && (!a.message?.trim() || !a.to?.length)) throw bad('Write a message and choose who to notify');
    if (a.type === 'create_record' && !hasModule(a.module)) throw bad('Choose which kind of record to create');
    if ((a.type === 'add_tags' || a.type === 'remove_tags') && !a.tags?.length) throw bad('Enter at least one tag');
    if (a.type === 'start_cadence' && !db.get('SELECT 1 FROM cadences WHERE id = ? AND module = ?', [a.cadenceId, module])) throw bad('Choose a cadence');
    if (a.type === 'convert_lead' && module !== 'leads') throw bad('Only leads can be converted');
    if (a.type === 'assign' && !a.to && !a.ruleId) throw bad('Choose who to assign to');
    if (a.type === 'send_sms' && !a.body?.trim()) throw bad('Write the text message');
    if (a.type === 'post_chat' && !a.message?.trim()) throw bad('Write the chat message');
  }
  return actions ?? [];
}
export { PERSON };

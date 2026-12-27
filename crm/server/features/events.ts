/** Everyday side effects of working with records: who gets told, notes and mentions, follow-up tasks, territories. */
import type { Filter } from '../../shared/types.ts';
import { addDays, today } from '../../shared/dates.ts';
import { db, json, now } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { canRecord, isAdmin, needRecord, systemCtx, userName, usersById, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { emit } from '../core/bus.ts';
import { bad, forbidden, notFound } from '../core/errors.ts';
import { hooks } from '../core/hooks.ts';
import { notify } from '../core/notify.ts';
import { createRecord, load, meets } from '../core/records.ts';
import { displayValue } from '../core/values.ts';
import { activityLinks } from '../automation/actions.ts';
import { followUps } from '../automation/assignment.ts';
import { touch } from '../automation/scoring.ts';
import { fireEvent } from '../automation/workflows.ts';
import { markActive } from './activities.ts';

/* ---------- territories ---------- */
let territoryCache: { id: number; rules: Record<string, Filter> }[] | null = null;
export const invalidateTerritories = () => { territoryCache = null; };
const territories = () => (territoryCache ??= db.all('SELECT id, rules FROM territories ORDER BY position, id').map((t) => ({ id: t.id, rules: json<Record<string, Filter>>(t.rules, {}) })));
export function territoryOf(ctx: Ctx, module: string, rec: any): number | null {
  return territories().find((t) => t.rules[module]?.rules?.length && meets(ctx, module, rec, t.rules[module]))?.id ?? null;
}
/** Re-run the rules over existing records, e.g. after the rules change. */
export async function applyTerritories(ctx: Ctx, module: string): Promise<number> {
  let n = 0, last = 0;
  for (;;) {
    const rows = db.all(`SELECT id FROM ${table(module)} WHERE id > ? AND deleted_at IS NULL ORDER BY id LIMIT 300`, [last]);
    if (!rows.length) return n;
    db.tx(() => {
      for (const r of rows) {
        const rec = load(module, r.id)!;
        const t = territoryOf(ctx, module, rec);
        if (t !== (rec.territory_id ?? null)) { db.run(`UPDATE ${table(module)} SET territory_id = ? WHERE id = ?`, [t, r.id]); n++; }
      }
    });
    last = rows[rows.length - 1].id;
    await new Promise((r) => setImmediate(r));
  }
}

/* ---------- notes ---------- */
export function addNote(ctx: Ctx, module: string, id: number, body: string, o: { internal?: boolean; portalAuthor?: string } = {}): number {
  if (!ctx.system) needRecord(ctx, module, id);
  const text = String(body ?? '').trim().slice(0, 20000);
  if (!text) throw bad('Write something first', { body: 'Required' });
  const rec = load(module, id);
  if (!rec) throw notFound();
  return db.tx(() => {
    const nid = db.insert('notes', { module, record_id: id, user_id: o.portalAuthor ? null : ctx.user.id, body: text, internal: o.internal !== false, portal_author: o.portalAuthor ?? null, created_at: now() });
    markActive(module, id);
    mention(ctx, module, rec, text);
    followers(ctx, module, id, `${o.portalAuthor ?? ctx.user.name} added a note to ${rec.name}`, text);
    if (module === 'leads' || module === 'contacts') touch(ctx, module, id, 'note_added');
    fireEvent(ctx, module, id, 'note');
    audit(ctx, 'note.add', { module, recordId: id, name: rec.name });
    db.afterCommit(() => emit({ type: 'record', module, ids: [id], by: ctx.user.id }));
    return nid;
  });
}
/** Mentions are stored as @[Name](id), so renaming a person never breaks old notes. */
function mention(ctx: Ctx, module: string, rec: any, text: string): void {
  const ids = [...text.matchAll(/@\[[^\]]{1,120}\]\((\d+)\)/g)].map((m) => Number(m[1]));
  const visible = ids.filter((u) => { const x = usersById().get(u); return x?.active && canRecord({ ...ctx, user: x, perms: profileOf(x.profile_id), system: false }, module, rec.id); });
  if (visible.length) notify(visible, 'mention', `${ctx.user.name} mentioned you on ${rec.name}`, { body: text.replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1'), module, recordId: rec.id, except: ctx.user.id });
}
const profileOf = (id: number) => json<any>(db.value('SELECT perms FROM profiles WHERE id = ?', [id]), { modules: {}, fields: {}, admin: {} });
export function noteFor(ctx: Ctx, noteId: number, write: boolean): any {
  const n = db.get('SELECT * FROM notes WHERE id = ?', [noteId]);
  if (!n || !hasModule(n.module)) throw notFound('That note no longer exists');
  needRecord(ctx, n.module, n.record_id);
  if (write && n.user_id !== ctx.user.id && !isAdmin(ctx)) throw forbidden('Only the author can change this note');
  return n;
}

function followers(ctx: Ctx, module: string, id: number, title: string, body: string): void {
  const ids = db.all('SELECT user_id FROM follows WHERE record_id = ?', [id]).map((r) => r.user_id);
  if (ids.length) notify(ids, 'follow', title, { body, module, recordId: id, except: ctx.system ? undefined : ctx.user.id });
}

export function registerEvents(): void {
  hooks.beforeSave.push((ctx, e) => {
    if (!getField(e.module, 'territory_id') || !territories().length) return;
    if (e.kind === 'create' ? !e.rec.territory_id : !e.changed.has('territory_id') && [...e.changed].some((k) => k !== 'owner_id')) {
      const t = territoryOf(ctx, e.module, e.rec);
      if (t !== (e.old?.territory_id ?? null)) { e.rec.territory_id = t; e.changed.add('territory_id'); }
    }
  });
  hooks.afterSave.push((ctx, e) => {
    const m = getModule(e.module);
    const task = followUps.get(e.rec);
    if (task && e.kind === 'create') {
      followUps.delete(e.rec);
      createRecord(systemCtx(e.rec.owner_id, { depth: ctx.depth + 1 }), 'tasks', { name: task.subject, due_date: addDays(today(ctx.tz), Number(task.dueInDays) || 0), owner_id: e.rec.owner_id, ...activityLinks(e.module, e.rec) });
    }
    if (e.bulk) return;
    const newOwner = e.kind === 'create' ? e.rec.owner_id : e.changed.includes('owner_id') ? e.rec.owner_id : null;
    if (newOwner && ctx.source !== 'sample' && (newOwner !== ctx.user.id || ctx.system)) {
      const who = ctx.system ? 'New' : `${ctx.user.name} assigned you a`;
      if (!(ctx.system && e.kind === 'create' && ctx.source === 'automation' && newOwner === ctx.user.id)) notify([newOwner], 'assigned', ctx.system ? `${who} ${m.label.toLowerCase()} for you: ${e.rec.name}` : `${who} ${m.label.toLowerCase()}: ${e.rec.name}`, { module: e.module, recordId: e.id, except: ctx.system ? undefined : ctx.user.id });
    }
    if (e.kind === 'update') {
      const shown = e.changed.map((k) => getField(e.module, k)).filter((f) => f && !f.readonly && !f.encrypted && f.key !== 'owner_id');
      if (shown.length) followers(ctx, e.module, e.id, `${ctx.system ? 'Automation' : ctx.user.name} changed ${e.rec.name}`, shown.slice(0, 4).map((f) => `${f!.label}: ${displayValue(f!, e.rec[f!.key]) || 'empty'}`).join('\n'));
      else if (e.changed.includes('owner_id')) followers(ctx, e.module, e.id, `${e.rec.name} now belongs to ${userName(e.rec.owner_id)}`, '');
    }
  });
}

/** The home page's queue: one thing at a time, most pressing first, each with what is needed to do it. */
import { today, zonedToUtc } from '../../shared/dates.ts';
import { can, canRecord, type Ctx } from '../core/access.ts';
import { getRecord } from '../core/records.ts';
import { db } from '../db/index.ts';
import { getField, getModule, hasModule } from '../meta/service.ts';
import type { attention } from './analytics.ts';

type Ref = { module: string; id: number; name: string };
export interface Step {
  key: string; kind: 'task' | 'deal' | 'lead' | 'invoice' | 'record'; module: string; id: number; name: string; due: string | null; high: boolean;
  about: Ref | null; person: (Ref & { phone: string; email: string }) | null; company: string; title: string;
  /** In the organization's own currency. */ amount: number | null; chance: number | null; closes: string | null; since: string | null; source: string; opens: number; number: string;
  last: { at: string; what: string; text: string } | null;
}
type Hint = Awaited<ReturnType<typeof attention>>[number];
const SHOWN = 12;

export function queue(ctx: Ctx, tasks: any[], hints: Hint[]): { items: Step[]; total: number; done: number } {
  const t = today(ctx.tz), start = zonedToUtc(t, '00:00', ctx.tz), me = ctx.user.id;
  const busy = new Set(tasks.map((x) => x.related_id).filter(Boolean));
  // Something already planned, or already done today, does not need attention again.
  const planned = (id: number) => !!db.get("SELECT 1 FROM m_tasks WHERE related_id = ? AND owner_id = ? AND deleted_at IS NULL AND due_date > ? AND status NOT IN ('Completed', 'Deferred')", [id, me, t]);
  const touched = (h: Hint) => h.module === 'deals' && (db.value<string>('SELECT last_activity_at FROM m_deals WHERE id = ?', [h.id]) ?? '') >= start;
  const rest = hints.filter((h) => !busy.has(h.id) && !touched(h) && !planned(h.id));
  const all: { module: string; id: number; row?: any }[] = [...tasks.map((row) => ({ module: 'tasks', id: row.id, row })), ...rest];
  const items = all.slice(0, 40).map((x) => ({ x, w: x.row ? (x.row.priority === 'High' ? 3 : 0) + (x.row.due_date < t ? 2 : 1) : 0 })).sort((a, b) => b.w - a.w).slice(0, SHOWN).map(({ x }) => step(ctx, x.module, x.id)).filter((s): s is Step => !!s);
  return { items, total: all.length, done: doneToday(me, start) };
}

function doneToday(me: number, start: string): number {
  const tasks = "FROM m_tasks WHERE owner_id = ? AND deleted_at IS NULL AND completed_at >= ?";
  return db.value<number>(`SELECT (SELECT COUNT(*) ${tasks}) + (SELECT COUNT(*) FROM m_calls WHERE owner_id = ? AND deleted_at IS NULL AND status = 'Completed' AND start_at >= ? AND (related_id IS NULL OR related_id NOT IN (SELECT related_id ${tasks} AND related_id IS NOT NULL)))`, [me, start, me, start, me, start]) ?? 0;
}

const safe = (ctx: Ctx, module: string | null | undefined, id: number | null | undefined): any => (module && id && hasModule(module) && canRecord(ctx, module, id) ? getRecord(ctx, module, id) : null);
const lookup = (ctx: Ctx, module: string, rec: any, key: string): any => { const f = rec?.[key] ? getField(module, key) : null; return f ? safe(ctx, f.options.module, rec[key]) : null; };

function step(ctx: Ctx, module: string, id: number): Step | null {
  const own = safe(ctx, module, id); if (!own) return null;
  const isTask = module === 'tasks', on = isTask ? own.related?.module : module, rec = isTask ? safe(ctx, on, own.related?.id) : own;
  const people = (m?: string) => !!m && hasModule(m) && !!getModule(m).features.person;
  let who: any = isTask ? lookup(ctx, 'tasks', own, 'contact_id') : null, whoIn = 'contacts';
  if (!who && rec) { if (people(on)) { who = rec; whoIn = on!; } else who = lookup(ctx, on!, rec, 'contact_id'); }
  const firm = on === 'accounts' ? rec : rec ? lookup(ctx, on!, rec, 'account_id') ?? (whoIn === 'contacts' ? lookup(ctx, 'contacts', who, 'account_id') : null) : null;
  const rate = rec?.fx_rate || 1, deal = on === 'deals' ? rec : null, money = deal ? deal.amount : on === 'invoices' ? rec?.balance : null;
  return {
    key: `${module}-${id}`, kind: isTask ? 'task' : module === 'deals' ? 'deal' : module === 'leads' ? 'lead' : module === 'invoices' ? 'invoice' : 'record', module, id, name: own.name, due: (isTask ? own.due_date : module === 'invoices' ? own.due_date : null) ?? null, high: isTask && own.priority === 'High',
    about: rec ? { module: on!, id: rec.id, name: rec.name } : null,
    person: who ? { module: whoIn, id: who.id, name: who.name, phone: who.mobile || who.phone || '', email: who.email || '' } : null,
    company: firm?.name ?? who?.company ?? '', title: who?.title ?? '', number: on === 'invoices' ? rec?.number ?? '' : '',
    amount: typeof money === 'number' ? money * rate : null, chance: deal?.probability ?? null, closes: deal?.close_date ?? null,
    since: (rec && (rec.last_activity_at || rec.created_at)) ?? null, source: on === 'leads' ? rec?.source ?? '' : '',
    opens: rec && can(ctx, on!, 'read') ? db.value<number>("SELECT e.opens FROM email_links l JOIN emails e ON e.id = l.email_id WHERE l.record_id = ? AND e.direction = 'out' ORDER BY e.at DESC LIMIT 1", [rec.id]) ?? 0 : 0,
    last: rec ? lastWord(ctx, rec.id) : null,
  };
}

/** The most recent thing somebody wrote down about a record: a note, or what a call was about. */
function lastWord(ctx: Ctx, id: number): Step['last'] {
  const note = db.get('SELECT created_at AS at, body FROM notes WHERE record_id = ? ORDER BY id DESC LIMIT 1', [id]);
  const call = can(ctx, 'calls', 'read') ? db.get("SELECT id, start_at AS at, description AS body, outcome FROM m_calls WHERE related_id = ? AND deleted_at IS NULL AND status = 'Completed' ORDER BY start_at DESC LIMIT 1", [id]) : null;
  const c = call && (call.body || call.outcome) && canRecord(ctx, 'calls', call.id) ? call : null, pick = c && (!note || c.at > note.at) ? c : note;
  if (!pick) return null;
  const text = String(pick.body || pick.outcome || '').replace(/@\[([^\]]+)\]\(\d+\)/g, '@$1').replace(/\s+/g, ' ').trim();
  return { at: pick.at, what: pick === c ? 'call' : 'note', text: text.length > 220 ? `${text.slice(0, 217).trimEnd()}…` : text };
}

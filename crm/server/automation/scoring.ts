/** Lead scoring: points for who someone is (rules) and what they do (signals such as opening an email). */
import type { Filter } from '../../shared/types.ts';
import { db, json, now } from '../db/index.ts';
import { hasModule, table } from '../meta/service.ts';
import { systemCtx, type Ctx } from '../core/access.ts';
import { hooks } from '../core/hooks.ts';
import { load, meets } from '../core/records.ts';
import { onJob } from './jobs.ts';
import { scoreChanged } from './workflows.ts';

export const SIGNALS = { email_opened: 'Opens an email', email_clicked: 'Clicks a link in an email', email_replied: 'Replies to an email', call_completed: 'A call is completed', meeting_held: 'A meeting is held', form_submitted: 'Submits a web form', note_added: 'A note is added', quote_viewed: 'Views a quote online' } as const;
export type Signal = keyof typeof SIGNALS;

export function computeScore(ctx: Ctx, module: string, rec: any): number {
  const rules = db.all('SELECT rules, signals FROM scoring_rules WHERE module = ? AND active = 1', [module]);
  if (!rules.length) return 0;
  let n = 0;
  const touch = rec.id ? new Map(db.all('SELECT signal, count FROM touchpoints WHERE record_id = ?', [rec.id]).map((t) => [t.signal, t.count])) : new Map();
  for (const r of rules) {
    for (const x of json<{ filter: Filter; points: number }[]>(r.rules, [])) if (x.filter?.rules?.length && meets(ctx, module, rec, x.filter)) n += Number(x.points) || 0;
    for (const [s, pts] of Object.entries(json<Record<string, number>>(r.signals, {}))) n += (Number(pts) || 0) * (touch.get(s) ?? 0);
  }
  return Math.round(n);
}

export function rescore(ctx: Ctx, module: string, id: number): void {
  const rec = load(module, id);
  if (!rec) return;
  const s = computeScore(ctx, module, rec);
  if (s === rec.score) return;
  db.run(`UPDATE ${table(module)} SET score = ? WHERE id = ?`, [s, id]);
  scoreChanged(ctx, module, id, rec.score, s);
}
export function touch(ctx: Ctx, module: string, id: number, signal: Signal): void {
  db.run('INSERT INTO touchpoints (record_id, signal, count, last_at) VALUES (?, ?, 1, ?) ON CONFLICT(record_id, signal) DO UPDATE SET count = count + 1, last_at = excluded.last_at', [id, signal, now()]);
  rescore(ctx, module, id);
}

export function registerScoring(): void {
  hooks.beforeSave.push((ctx, e) => {
    if (!db.get('SELECT 1 FROM scoring_rules WHERE module = ? AND active = 1', [e.module])) return;
    const s = computeScore(ctx, e.module, e.rec);
    if (s !== (e.old?.score ?? 0)) { e.rec.score = s; e.changed.add('score'); }
  });
  hooks.automate.push((ctx, e) => { if ((e.rec.score ?? 0) !== (e.old?.score ?? 0)) scoreChanged(ctx, e.module, e.id, e.old?.score ?? 0, e.rec.score); });
  onJob('scoring.recalc', async ({ module }) => {
    if (!hasModule(module)) return;
    const ctx = systemCtx();
    let last = 0;
    for (;;) {
      const rows = db.all(`SELECT id FROM ${table(module)} WHERE id > ? AND deleted_at IS NULL ORDER BY id LIMIT 300`, [last]);
      if (!rows.length) return;
      db.tx(() => { for (const r of rows) { const rec = load(module, r.id)!; const s = computeScore(ctx, module, rec); if (s !== rec.score) db.run(`UPDATE ${table(module)} SET score = ? WHERE id = ?`, [s, r.id]); } });
      last = rows[rows.length - 1].id;
      await new Promise((r) => setImmediate(r));
    }
  });
}

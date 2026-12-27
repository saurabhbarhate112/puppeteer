/** Dashboard components beyond plain reports, plus sales forecasting and built-in predictions. */
import type { Filter, Stage } from '../../shared/types.ts';
import { addDays, addMonths, diffDays, periodStart, relativeRange, shiftPeriod, today, zonedToUtc } from '../../shared/dates.ts';
import { db, marks, type Row } from '../db/index.ts';
import { getModule, pipelines, table } from '../meta/service.ts';
import { can, need, teamOf, usersById, visibility, type Ctx } from '../core/access.ts';
import { bad } from '../core/errors.ts';
import { compileFilter, dateCtx } from '../core/query.ts';
import { org } from '../core/settings.ts';
import { load } from '../core/records.ts';
import { periodLabel, runList, runSummary, type Metric, type Period, type ReportDef } from './reports.ts';

export interface Widget {
  id: string; title: string; size: 's' | 'm' | 'l' | 'f';
  type: 'kpi' | 'chart' | 'table' | 'funnel' | 'target' | 'leaderboard' | 'cohort' | 'trend' | 'quadrant' | 'top_products' | 'activity' | 'forecast' | 'stage_time' | 'report';
  module?: string; def?: ReportDef; chart?: 'column' | 'bar' | 'line' | 'area' | 'donut' | 'stacked';
  /** Date field and period for KPIs, leaderboards and funnels. */ dateField?: string; period?: string; compare?: boolean; metric?: Metric; filter?: Filter; goal?: number; pipeline?: string; reportId?: number; by?: Period;
}

const inPeriod = (field: string | undefined, period: string | undefined): any[] => (field && period && period !== 'all' ? [{ field, op: 'relative', value: period }] : []);
const and = (...rules: any[]): Filter => ({ logic: 'and', rules: rules.filter(Boolean) });

/** Range filter for the period before the chosen one (same length). */
function previous(ctx: Ctx, field: string, period: string): any | null {
  const [lo, hi] = relativeRange(period, dateCtx(ctx));
  if (!lo || !hi) return null;
  const m = /_(week|month|quarter|year)$/.exec(period);
  const from = m ? shiftPeriod(lo, m[1] as Period, -1) : addDays(lo, -diffDays(lo, hi));
  // Compare like with like: a month that is half over is compared with the first half of last month.
  const now = today(ctx.tz);
  const elapsed = now < hi && now >= lo ? diffDays(lo, now) : diffDays(lo, hi) - 1;
  const to = addDays(from, elapsed);
  return { field, op: 'date_between', value: from, value2: to < lo ? to : addDays(lo, -1) };
}

export async function widgetData(ctx: Ctx, w: Widget): Promise<any> {
  if (w.module) need(ctx, w.module, 'read');
  switch (w.type) {
    case 'kpi': {
      const metrics = [w.metric ?? { fn: 'count' as const }];
      const run = (extra: any[]) => runSummary(ctx, w.module!, { type: 'summary', metrics, filter: and(w.filter?.rules?.length ? w.filter : null, ...extra) });
      const prev = w.compare && w.dateField && w.period ? previous(ctx, w.dateField, w.period) : null;
      const [a, b] = await Promise.all([run(inPeriod(w.dateField, w.period)), prev ? run([prev]) : null]);
      let spark: (number | null)[] | null = null;
      if (w.dateField && w.compare) {
        const s = await runSummary(ctx, w.module!, { type: 'summary', metrics, groups: [{ field: w.dateField, by: 'month' }], filter: and(w.filter?.rules?.length ? w.filter : null, { field: w.dateField, op: 'date_between', value: addMonths(today(ctx.tz).slice(0, 8) + '01', -11), value2: today(ctx.tz) }) });
        const by = new Map(s.rows.map((r) => [r.keys[0], r.values[0]]));
        spark = Array.from({ length: 12 }, (_, i) => by.get(addMonths(today(ctx.tz).slice(0, 8) + '01', i - 11).slice(0, 7)) ?? 0);
      }
      return { value: a.totals[0] ?? 0, previous: b ? b.totals[0] ?? 0 : null, currency: a.columns[0].currency, spark };
    }
    case 'target': {
      const a = await runSummary(ctx, w.module!, { type: 'summary', metrics: [w.metric ?? { fn: 'count' }], filter: and(w.filter?.rules?.length ? w.filter : null, ...inPeriod(w.dateField, w.period)) });
      const [lo, hi] = relativeRange(w.period ?? 'this_month', dateCtx(ctx));
      return { value: a.totals[0] ?? 0, goal: w.goal ?? 0, currency: a.columns[0].currency, elapsed: lo && hi ? Math.min(1, Math.max(0, (diffDays(lo, today(ctx.tz)) + 1) / diffDays(lo, hi))) : null };
    }
    case 'leaderboard': return runSummary(ctx, w.module!, { type: 'summary', groups: [{ field: 'owner_id' }], metrics: [w.metric ?? { fn: 'count' }], order: 'value', limit: 10, filter: and(w.filter?.rules?.length ? w.filter : null, ...inPeriod(w.dateField, w.period)) });
    case 'chart': case 'table': {
      const def = { ...w.def!, filter: and(w.def?.filter?.rules?.length ? w.def.filter : null, ...inPeriod(w.dateField, w.period)) };
      return def.type === 'list' ? runList(ctx, w.module!, def, 1, 10) : fillPeriods(ctx, def, await runSummary(ctx, w.module!, { limit: w.type === 'chart' ? 24 : 50, ...def }));
    }
    case 'report': {
      const r = db.get('SELECT * FROM reports WHERE id = ? AND (shared = 1 OR owner_id = ?)', [w.reportId, ctx.user.id]);
      if (!r) throw bad('That report was deleted');
      const def = JSON.parse(r.def);
      need(ctx, r.module, 'read');
      return { module: r.module, def, name: r.name, result: def.type === 'list' ? await runList(ctx, r.module, def, 1, 10) : await runSummary(ctx, r.module, def) };
    }
    case 'funnel': return funnel(ctx, w);
    case 'stage_time': return stageTime(ctx, w);
    case 'cohort': return cohort(ctx);
    case 'trend': return trend(ctx, w);
    case 'quadrant': return quadrant(ctx);
    case 'top_products': return topProducts(ctx, w);
    case 'activity': return activityMix(ctx, w);
    case 'forecast': return forecast(ctx, {});
    default: throw bad('Unknown dashboard component');
  }
}

/** Months without data should appear as zero, not vanish from the axis. */
function fillPeriods(ctx: Ctx, def: ReportDef, r: any): any {
  const g = def.groups?.[0];
  if (def.groups?.length !== 1 || !g?.by || (g.by !== 'month' && g.by !== 'day' && g.by !== 'week') || r.rows.length < 2 || def.pivot) return r;
  const rows = r.rows.filter((x: any) => x.keys[0]);
  const by = new Map(rows.map((x: any) => [x.keys[0], x]));
  const out: any[] = [];
  const last = rows[rows.length - 1].keys[0];
  let k = rows[0].keys[0];
  for (let i = 0; i < 400 && k <= last; i++) {
    out.push(by.get(k) ?? { keys: [k], labels: [periodLabel(k, g.by)], values: r.totals.map(() => 0) });
    k = g.by === 'month' ? addMonths(k + '-01', 1).slice(0, 7) : addDays(k, g.by === 'week' ? 7 : 1);
  }
  void ctx;
  return { ...r, rows: out };
}

const pipe = (name?: string) => pipelines().find((p) => p.name === name) ?? pipelines().find((p) => p.isDefault) ?? pipelines()[0];

/** How many deals created in the period reached each stage or went beyond it. */
async function funnel(ctx: Ctx, w: Widget): Promise<any> {
  need(ctx, 'deals', 'read');
  const p = pipe(w.pipeline);
  const open = p.stages.filter((s) => s.kind !== 'lost');
  const v = visibility(ctx, 'deals', 'read');
  const f = compileFilter('deals', and(...inPeriod('created_at', w.period ?? 'this_year'), w.filter?.rules?.length ? w.filter : null), ctx);
  const order = JSON.stringify(Object.fromEntries(open.map((s, i) => [s.name, i])));
  const rows = await db.read(`WITH d AS (SELECT t.id, t.amount * t.fx_rate AS amt, t.stage FROM m_deals t WHERE t.deleted_at IS NULL AND (t.pipeline = ? OR (t.pipeline IS NULL AND ?)) AND ${v.sql} AND ${f.sql}),
    reach AS (SELECT d.id, d.amt, MAX(COALESCE((SELECT value FROM json_each(?) WHERE key = h.to_value), 0)) AS lvl FROM d LEFT JOIN stage_history h ON h.record_id = d.id AND h.field = 'stage' GROUP BY d.id)
    SELECT lvl, COUNT(*) AS n, SUM(amt) AS amt FROM reach GROUP BY lvl`, [p.name, p.isDefault, ...v.params, ...f.params, order]);
  const at = (i: number, k: 'n' | 'amt') => rows.filter((r) => r.lvl >= i).reduce((n, r) => n + (Number(r[k]) || 0), 0);
  return { stages: open.map((s, i) => ({ name: s.name, color: s.color, count: at(i, 'n'), amount: Math.round(at(i, 'amt')) })) };
}

async function stageTime(ctx: Ctx, w: Widget): Promise<any> {
  need(ctx, 'deals', 'read');
  const v = visibility(ctx, 'deals', 'read');
  const p = pipe(w.pipeline);
  const rows = await db.read(`SELECT h.to_value AS stage, AVG(COALESCE(h.seconds, (julianday('now') - julianday(h.at)) * 86400)) / 86400.0 AS days, COUNT(*) AS n FROM stage_history h JOIN m_deals t ON t.id = h.record_id WHERE h.module = 'deals' AND h.field = 'stage' AND t.deleted_at IS NULL AND ${v.sql} GROUP BY h.to_value`, v.params);
  return { stages: p.stages.filter((s) => s.kind === 'open').map((s) => { const r = rows.find((x) => x.stage === s.name); return { name: s.name, days: r ? Math.round(r.days * 10) / 10 : 0, count: r?.n ?? 0 }; }) };
}

/** Of the leads created each month, how many converted within 0, 1, 2… months. */
async function cohort(ctx: Ctx): Promise<any> {
  need(ctx, 'leads', 'read');
  const v = visibility(ctx, 'leads', 'read');
  const start = addMonths(today(ctx.tz).slice(0, 8) + '01', -5);
  const rows = await db.read(`SELECT substr(t.created_at, 1, 7) AS c, (CAST(substr(t.converted_at, 1, 4) AS INTEGER) - CAST(substr(t.created_at, 1, 4) AS INTEGER)) * 12 + CAST(substr(t.converted_at, 6, 2) AS INTEGER) - CAST(substr(t.created_at, 6, 2) AS INTEGER) AS k, COUNT(*) AS n FROM m_leads t WHERE t.deleted_at IS NULL AND t.created_at >= ? AND ${v.sql} GROUP BY c, k`, [start, ...v.params]);
  return {
    rows: Array.from({ length: 6 }, (_, i) => {
      const c = addMonths(start, i).slice(0, 7);
      const mine = rows.filter((r) => r.c === c);
      const size = mine.reduce((n, r) => n + r.n, 0);
      let sum = 0;
      return { label: periodLabel(c, 'month'), size, cells: Array.from({ length: 6 - i }, (_, k) => { sum += mine.find((r) => r.k === k)?.n ?? 0; return size ? Math.round((sum / size) * 1000) / 10 : null; }) };
    }),
  };
}

/** Weekly counts with the expected range; values outside it are flagged. */
async function trend(ctx: Ctx, w: Widget): Promise<any> {
  const module = w.module ?? 'leads';
  const field = w.dateField ?? 'created_at';
  const s = periodStart(today(ctx.tz), 'week', dateCtx(ctx));
  const from = addDays(s, -7 * 15);
  const r = await runSummary(ctx, module, { type: 'summary', groups: [{ field, by: 'week' }], metrics: [w.metric ?? { fn: 'count' }], filter: and(w.filter?.rules?.length ? w.filter : null, { field, op: 'date_between', value: from, value2: addDays(s, -1) }) });
  const by = new Map(r.rows.map((x) => [x.keys[0], x.values[0] ?? 0]));
  const vals = Array.from({ length: 15 }, (_, i) => by.get(addDays(from, i * 7)) ?? 0);
  const points = vals.map((v, i) => {
    const past = vals.slice(Math.max(0, i - 8), i);
    if (past.length < 4) return { label: periodLabel(addDays(from, i * 7), 'week'), value: v, low: null, high: null, odd: false };
    const m = past.reduce((a, b) => a + b, 0) / past.length;
    const sd = Math.sqrt(past.reduce((a, b) => a + (b - m) ** 2, 0) / past.length);
    const low = Math.max(0, m - 2 * Math.max(sd, m * 0.1, 0.5)), high = m + 2 * Math.max(sd, m * 0.1, 0.5);
    return { label: periodLabel(addDays(from, i * 7), 'week'), value: v, low: Math.round(low * 10) / 10, high: Math.round(high * 10) / 10, odd: v < low || v > high };
  });
  return { points, currency: r.columns.at(-1)?.currency };
}

/** People plotted by win rate and average deal size. */
async function quadrant(ctx: Ctx): Promise<any> {
  need(ctx, 'deals', 'read');
  const v = visibility(ctx, 'deals', 'read');
  const won = pipelines().flatMap((p) => p.stages.filter((s) => s.kind === 'won').map((s) => s.name));
  const rows = await db.read(`SELECT t.owner_id AS o, COUNT(*) AS n, SUM(t.stage IN (${marks(won.length)})) AS w, AVG(CASE WHEN t.stage IN (${marks(won.length)}) THEN t.amount * t.fx_rate END) AS a FROM m_deals t WHERE t.deleted_at IS NULL AND t.closed_at IS NOT NULL AND ${v.sql} GROUP BY t.owner_id`, [...won, ...won, ...v.params]);
  return { points: rows.map((r) => ({ name: usersById().get(r.o)?.name ?? 'Former user', x: Math.round((r.w / r.n) * 100), y: Math.round(r.a ?? 0), n: r.n })) };
}

async function topProducts(ctx: Ctx, w: Widget): Promise<any> {
  need(ctx, 'invoices', 'read');
  const v = visibility(ctx, 'invoices', 'read');
  const f = compileFilter('invoices', and({ field: 'status', op: 'none', value: ['Draft', 'Cancelled'] }, ...inPeriod('invoice_date', w.period ?? 'this_year')), ctx);
  return { rows: await db.read(`SELECT l.product_id AS id, l.product_name AS name, SUM(l.quantity) AS qty, ROUND(SUM(l.total * t.fx_rate), 2) AS amount FROM line_items l JOIN m_invoices t ON t.id = l.record_id WHERE t.deleted_at IS NULL AND ${v.sql} AND ${f.sql} GROUP BY COALESCE(l.product_id, l.product_name) ORDER BY amount DESC LIMIT 10`, [...v.params, ...f.params]) };
}

async function activityMix(ctx: Ctx, w: Widget): Promise<any> {
  const [lo, hi] = relativeRange(w.period ?? 'this_week', dateCtx(ctx));
  const a = zonedToUtc(lo ?? '1970-01-01', '00:00', ctx.tz), b = zonedToUtc(hi ?? '9999-01-01', '00:00', ctx.tz);
  const users = new Map<number, Row>();
  const add = (rows: Row[], k: string) => { for (const r of rows) { const x = users.get(r.o) ?? { name: usersById().get(r.o)?.name ?? 'Former user', tasks: 0, calls: 0, meetings: 0, emails: 0 }; x[k] = r.n; users.set(r.o, x); } };
  for (const [m, c, st] of [['tasks', 'completed_at', "status = 'Completed'"], ['calls', 'start_at', "status = 'Completed'"], ['meetings', 'start_at', "status = 'Held'"]]) {
    if (!can(ctx, m, 'read')) continue;
    const v = visibility(ctx, m, 'read');
    add(await db.read(`SELECT t.owner_id AS o, COUNT(*) AS n FROM ${table(m)} t WHERE t.deleted_at IS NULL AND ${st} AND t.${c} >= ? AND t.${c} < ? AND ${v.sql} GROUP BY t.owner_id`, [a, b, ...v.params]), m);
  }
  const team = teamOf(ctx.user.id);
  add(await db.read(`SELECT user_id AS o, COUNT(*) AS n FROM emails WHERE direction = 'out' AND status = 'sent' AND campaign_id IS NULL AND at >= ? AND at < ? AND user_id IN (${marks(team.length)}) GROUP BY user_id`, [a, b, ...team]), 'emails');
  return { rows: [...users.values()].sort((x, y) => y.tasks + y.calls + y.meetings + y.emails - x.tasks - x.calls - x.meetings - x.emails).slice(0, 12) };
}

/* ---------- Forecast ---------- */

export interface ForecastRow { userId: number; name: string; target: number; closed: number; commit: number; best: number; pipeline: number; deals: number }
export function forecastPeriod(ctx: Ctx, period?: string): { key: string; start: string; end: string; unit: 'month' | 'quarter'; label: string } {
  const unit = period?.startsWith('q') ? 'quarter' as const : 'month' as const;
  const d = period?.slice(2);
  const start = periodStart(d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today(ctx.tz), unit, dateCtx(ctx));
  const end = shiftPeriod(start, unit, 1);
  const y = start.slice(0, 7);
  return { key: `${unit[0]}:${start}`, start, end, unit, label: unit === 'month' ? periodLabel(y, 'month') : `${periodLabel(y, 'month').slice(0, 3)} – ${periodLabel(addMonths(start, 2).slice(0, 7), 'month')}` };
}

/** Deals count toward the people on them: shared deals follow the split, everything else goes to the owner. */
export async function forecast(ctx: Ctx, o: { period?: string; pipeline?: string; territoryId?: number }): Promise<{ period: ReturnType<typeof forecastPeriod>; rows: ForecastRow[]; total: Omit<ForecastRow, 'userId' | 'name'>; currency: string; history: { label: string; closed: number; target: number }[] }> {
  need(ctx, 'deals', 'read');
  const p = forecastPeriod(ctx, o.period);
  const cat = new Map<string, Stage['forecast']>();
  for (const x of pipelines()) for (const s of x.stages) cat.set(`${x.name}|${s.name}`, s.forecast);
  const v = visibility(ctx, 'deals', 'read');
  const def = pipelines().find((x) => x.isDefault)?.name;
  const extra: any[] = [];
  let where = '';
  if (o.pipeline) { where += ' AND COALESCE(t.pipeline, ?) = ?'; extra.push(def, o.pipeline); }
  if (o.territoryId) { where += ' AND t.territory_id = ?'; extra.push(o.territoryId); }
  const sum = (from: string, to: string) => db.read(`SELECT u, pipeline, stage, SUM(amt) AS amt, COUNT(DISTINCT id) AS n FROM (
      SELECT t.id, t.owner_id AS u, COALESCE(t.pipeline, ?) AS pipeline, t.stage, COALESCE(t.amount, 0) * t.fx_rate * (1 - COALESCE((SELECT SUM(m.split) FROM record_members m WHERE m.record_id = t.id AND m.user_id <> t.owner_id), 0) / 100.0) AS amt FROM m_deals t WHERE t.deleted_at IS NULL AND t.close_date >= ? AND t.close_date < ? AND ${v.sql}${where}
      UNION ALL
      SELECT t.id, m.user_id, COALESCE(t.pipeline, ?), t.stage, COALESCE(t.amount, 0) * t.fx_rate * m.split / 100.0 FROM m_deals t JOIN record_members m ON m.record_id = t.id AND m.split > 0 AND m.user_id <> t.owner_id WHERE t.deleted_at IS NULL AND t.close_date >= ? AND t.close_date < ? AND ${v.sql}${where}
    ) GROUP BY u, pipeline, stage`, [def, from, to, ...v.params, ...extra, def, from, to, ...v.params, ...extra]);
  const rows = await sum(p.start, p.end);
  const by = new Map<number, ForecastRow>();
  const blank = (id: number): ForecastRow => ({ userId: id, name: usersById().get(id)?.name ?? 'Former user', target: 0, closed: 0, commit: 0, best: 0, pipeline: 0, deals: 0 });
  for (const id of teamOf(ctx.user.id)) if (usersById().get(id)?.active) by.set(id, blank(id));
  if (v.sql === '1') for (const u of usersById().values()) if (u.active) by.set(u.id, by.get(u.id) ?? blank(u.id));
  for (const r of rows) {
    const c = cat.get(`${r.pipeline}|${r.stage}`) ?? 'pipeline';
    if (c === 'omitted' || !r.u) continue;
    const x = by.get(r.u) ?? blank(r.u);
    x[c === 'closed' ? 'closed' : c] += Number(r.amt);
    x.deals += r.n;
    by.set(r.u, x);
  }
  const ids = [...by.keys()];
  const targets = db.all(`SELECT user_id, amount FROM forecast_targets WHERE period = ? AND user_id IN (${marks(ids.length)})`, [p.key, ...ids]);
  for (const t of targets) by.get(t.user_id)!.target = t.amount;
  const out = [...by.values()].map((r) => ({ ...r, closed: Math.round(r.closed), commit: Math.round(r.commit), best: Math.round(r.best), pipeline: Math.round(r.pipeline) })).sort((a, b) => b.closed + b.commit - a.closed - a.commit || a.name.localeCompare(b.name));
  const total = out.reduce((t, r) => ({ target: t.target + r.target, closed: t.closed + r.closed, commit: t.commit + r.commit, best: t.best + r.best, pipeline: t.pipeline + r.pipeline, deals: t.deals + r.deals }), { target: 0, closed: 0, commit: 0, best: 0, pipeline: 0, deals: 0 });
  const history = await Promise.all([5, 4, 3, 2, 1, 0].map(async (k) => {
    const s = shiftPeriod(p.start, p.unit, -k);
    const x = await sum(s, shiftPeriod(s, p.unit, 1));
    return { label: p.unit === 'month' ? periodLabel(s.slice(0, 7), 'month') : periodLabel(s.slice(0, 7), 'month').replace(/^/, 'From '), closed: Math.round(x.filter((r) => cat.get(`${r.pipeline}|${r.stage}`) === 'closed').reduce((n, r) => n + Number(r.amt), 0)), target: Number(db.value(`SELECT COALESCE(SUM(amount), 0) FROM forecast_targets WHERE period = ? AND user_id IN (${marks(ids.length)})`, [`${p.unit[0]}:${s}`, ...ids])) };
  }));
  return { period: p, rows: out, total, currency: org().currency, history };
}

/* ---------- Predictions (local, explainable – no data leaves the machine) ---------- */

export interface Prediction { chance: number; level: 'high' | 'medium' | 'low'; reasons: { text: string; good: boolean }[]; next: string | null; bestTime: string | null }

/** Chance of winning a deal, learned from your own closed deals and adjusted for recent behaviour. */
export function predictDeal(ctx: Ctx, id: number): Prediction | null {
  const d = load('deals', id);
  if (!d || d.closed_at) return null;
  const p = pipe(d.pipeline);
  const won = p.stages.filter((s) => s.kind === 'won').map((s) => s.name);
  const reasons: Prediction['reasons'] = [];
  const rate = (sql: string, params: any[]): { r: number; n: number } => { const x = db.get(`SELECT COUNT(*) AS n, SUM(t.stage IN (${marks(won.length)})) AS w FROM m_deals t WHERE t.deleted_at IS NULL AND t.closed_at IS NOT NULL AND ${sql}`, [...won, ...params])!; return { r: x.n ? x.w / x.n : 0, n: x.n }; };
  const logit = (x: number) => Math.log(Math.min(0.97, Math.max(0.03, x)) / (1 - Math.min(0.97, Math.max(0.03, x))));
  const stage = p.stages.find((s) => s.name === d.stage);
  // Prior: stage probability, pulled toward what really happened to deals that reached this stage.
  const seen = rate("t.id IN (SELECT record_id FROM stage_history WHERE field = 'stage' AND to_value = ?)", [d.stage]);
  const prior = ((stage?.probability ?? 30) / 100 * 10 + seen.r * seen.n) / (10 + seen.n);
  let s = logit(prior);
  if (seen.n >= 5) reasons.push({ text: `${Math.round(seen.r * 100)}% of past deals that reached “${d.stage}” were won`, good: seen.r >= 0.5 });
  const all = rate('1', []);
  const compare = (r: { r: number; n: number }, text: (up: boolean, pct: number) => string) => { if (r.n < 8 || all.n < 15) return; const diff = (logit(r.r) - logit(all.r)) * (r.n / (r.n + 15)); s += diff * 0.7; if (Math.abs(diff) > 0.25) reasons.push({ text: text(diff > 0, Math.round(r.r * 100)), good: diff > 0 }); };
  if (d.source) compare(rate('t.source = ?', [d.source]), (up, x) => `Deals from ${d.source} are won ${up ? 'more' : 'less'} often (${x}%)`);
  if (d.owner_id) compare(rate('t.owner_id = ?', [d.owner_id]), (up, x) => `${usersById().get(d.owner_id)?.name.split(' ')[0]} wins ${up ? 'more' : 'fewer'} deals than average (${x}%)`);
  if (d.account_id) { const r = rate('t.account_id = ?', [d.account_id]); if (r.n && r.r > 0) { s += 0.5; reasons.push({ text: 'They have bought from you before', good: true }); } }
  const t = today(ctx.tz);
  const quiet = diffDays((d.last_activity_at || d.created_at).slice(0, 10), t);
  if (quiet > 14) { s -= Math.min(1.2, quiet / 30); reasons.push({ text: `No activity for ${quiet} days`, good: false }); } else if (d.last_activity_at && quiet <= 3) { s += 0.3; reasons.push({ text: 'Active in the last few days', good: true }); }
  if (d.close_date && d.close_date < t) { s -= 0.7; reasons.push({ text: `Expected close date passed ${diffDays(d.close_date, t)} days ago`, good: false }); }
  const pushed = Number(db.value(`SELECT COUNT(*) FROM audit_log WHERE record_id = ? AND action = 'record.update' AND details LIKE '%"close_date"%'`, [id]));
  if (pushed >= 3) { s -= 0.4; reasons.push({ text: `Close date was moved ${pushed} times`, good: false }); }
  const replied = db.get("SELECT 1 FROM emails e JOIN email_links l ON l.email_id = e.id WHERE l.record_id = ? AND e.direction = 'in' AND e.at > ?", [id, new Date(Date.now() - 14 * 864e5).toISOString()]);
  if (replied) { s += 0.4; reasons.push({ text: 'Replied to an email in the last two weeks', good: true }); }
  const chance = Math.round((1 / (1 + Math.exp(-s))) * 100);
  const open = db.get("SELECT 1 FROM m_tasks WHERE related_id = ? AND completed_at IS NULL AND deleted_at IS NULL UNION ALL SELECT 1 FROM m_meetings WHERE related_id = ? AND start_at > ? AND deleted_at IS NULL UNION ALL SELECT 1 FROM m_calls WHERE related_id = ? AND status = 'Planned' AND deleted_at IS NULL LIMIT 1", [id, id, new Date().toISOString(), id]);
  const next = d.close_date && d.close_date < t ? 'Update the expected close date' : !open ? 'Plan the next step: nothing is scheduled' : quiet > 14 ? 'Get in touch: this deal has gone quiet' : !d.amount ? 'Add an amount so it counts in the forecast' : null;
  return { chance, level: chance >= 60 ? 'high' : chance >= 30 ? 'medium' : 'low', reasons: reasons.slice(0, 5), next, bestTime: d.contact_id ? bestTime(ctx, d.contact_id) : null };
}

/** The part of the week when a person usually answers, once there is enough evidence. */
export function bestTime(ctx: Ctx, recordId: number): string | null {
  const at = db.all("SELECT ev.at FROM email_events ev JOIN email_links l ON l.email_id = ev.email_id WHERE l.record_id = ? UNION ALL SELECT e.at FROM emails e JOIN email_links l ON l.email_id = e.id WHERE l.record_id = ? AND e.direction = 'in' UNION ALL SELECT start_at FROM m_calls WHERE (contact_id = ? OR related_id = ?) AND status = 'Completed' AND outcome IN ('Interested', 'Call back')", [recordId, recordId, recordId, recordId]).map((r) => r.at).filter(Boolean);
  if (at.length < 4) return null;
  const f = new Intl.DateTimeFormat('en-US', { timeZone: ctx.tz, weekday: 'long', hour: 'numeric', hourCycle: 'h23' });
  const n = new Map<string, number>();
  for (const x of at) { const p = Object.fromEntries(f.formatToParts(new Date(x)).map((y) => [y.type, y.value])); const h = Number(p.hour); const k = `${p.weekday} ${h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}`; n.set(k, (n.get(k) ?? 0) + 1); }
  const [k, c] = [...n].sort((a, b) => b[1] - a[1])[0];
  return c >= 2 && c / at.length >= 0.3 ? k : null;
}

/** Things that deserve attention today, for the home page. */
export async function attention(ctx: Ctx): Promise<{ id: number; module: string; name: string; reason: string }[]> {
  const out: { id: number; module: string; name: string; reason: string }[] = [];
  const t = today(ctx.tz);
  if (can(ctx, 'deals', 'read')) {
    for (const d of await db.read('SELECT id, name, close_date, last_activity_at, created_at FROM m_deals WHERE owner_id = ? AND deleted_at IS NULL AND closed_at IS NULL AND (close_date < ? OR COALESCE(last_activity_at, created_at) < ?) ORDER BY amount DESC LIMIT 6', [ctx.user.id, t, zonedToUtc(addDays(t, -14), '00:00', ctx.tz)])) out.push({ id: d.id, module: 'deals', name: d.name, reason: d.close_date && d.close_date < t ? `Expected to close ${diffDays(d.close_date, t)} days ago` : `Quiet for ${diffDays((d.last_activity_at || d.created_at).slice(0, 10), t)} days` });
  }
  if (can(ctx, 'leads', 'read')) for (const l of await db.read("SELECT id, name, created_at FROM m_leads WHERE owner_id = ? AND deleted_at IS NULL AND converted_at IS NULL AND last_activity_at IS NULL AND status = 'New' AND created_at < ? ORDER BY score DESC, created_at LIMIT 4", [ctx.user.id, new Date(Date.now() - 864e5).toISOString()])) out.push({ id: l.id, module: 'leads', name: l.name, reason: `New for ${diffDays(l.created_at.slice(0, 10), t)} days without contact` });
  if (can(ctx, 'invoices', 'read')) for (const i of await db.read("SELECT id, name, number, due_date FROM m_invoices WHERE owner_id = ? AND deleted_at IS NULL AND status = 'Overdue' ORDER BY due_date LIMIT 3", [ctx.user.id])) out.push({ id: i.id, module: 'invoices', name: `${i.number} ${i.name}`, reason: `Payment ${diffDays(i.due_date, t)} days late` });
  return out;
}
export { getModule };

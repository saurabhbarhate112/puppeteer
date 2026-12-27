/** The clock: per-minute and nightly housekeeping. Catches up after the computer has been asleep or off. */
import { addDays, dateIn, diffDays, partsIn, today, zonedToUtc } from '../../shared/dates.ts';
import { config } from '../config.ts';
import { db, json, now } from '../db/index.ts';
import { modules, table } from '../meta/service.ts';
import { ctxFor, systemCtx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { collectGarbage } from '../core/files.ts';
import { notify } from '../core/notify.ts';
import { escapeHtml } from '../core/merge.ts';
import { purgeRecords, recalc, volatileModules } from '../core/records.ts';
import { getSetting, org, security, setSetting, type BackupSettings } from '../core/settings.ts';
import { createBackup, restoring } from '../features/backup.ts';
import { runReminders } from '../features/activities.ts';
import { ageDocuments } from '../features/inventory.ts';
import { reportTable, tableFile } from '../features/exporter.ts';
import { runList, runSummary, type ReportDef } from '../features/reports.ts';
import { syncAll } from '../mail/inbound.ts';
import { systemEmail } from '../mail/send.ts';
import { runSlas } from './blueprint.ts';
import { runCadences } from './cadences.ts';
import { enqueue } from './jobs.ts';
import { runDateWorkflows } from './workflows.ts';

let timer: NodeJS.Timeout | null = null;
let ticking = false;
const guard = async (name: string, fn: () => unknown) => { try { await fn(); } catch (e) { console.error(`[scheduler] ${name}:`, (e as Error).message); } };

export function startScheduler(): void { timer = setInterval(() => void tick(), 60000); timer.unref(); setTimeout(() => void tick(), 3000).unref(); }
export function stopScheduler(): void { if (timer) clearInterval(timer); timer = null; }

export async function tick(): Promise<void> {
  if (ticking || restoring || !getSetting('installed')) return;
  ticking = true;
  try {
    await guard('reminders', runReminders);
    await guard('cadences', runCadences);
    await guard('process deadlines', runSlas);
    await guard('date rules', dateRules);
    await guard('reports', sendScheduledReports);
    const m = new Date().getUTCMinutes();
    if (m % Math.max(1, Number(getSetting('mail')?.syncMinutes) || 5) === 0) await guard('mail', syncAll);
    await guard('nightly', nightly);
  } finally { ticking = false; }
}

function dateRules(): void {
  const tz = org().timezone;
  const t = today(tz);
  const last = getSetting<string>('dateRulesDay');
  // Days the server was off are processed first (at most two weeks back).
  if (last && last < t) for (let i = Math.min(13, diffDays(last, t)); i >= 1; i--) runDateWorkflows(new Date(zonedToUtc(addDays(t, -i), '23:59', tz)));
  runDateWorkflows();
  if (last !== t) setSetting('dateRulesDay', t);
}

/** Runs once per local day, at or after the backup hour. */
export async function nightly(force = false): Promise<void> {
  const tz = org().timezone;
  const t = today(tz);
  const b = getSetting<BackupSettings>('backup');
  if (!force && (getSetting('nightlyDay') === t || partsIn(new Date(), tz).h < b.hour)) return;
  setSetting('nightlyDay', t);
  if (b.enabled) await guard('backup', async () => {
    try { await createBackup('nightly'); setSetting('backupError', null); } catch (e) {
      setSetting('backupError', { at: now(), message: (e as Error).message });
      notify(db.all("SELECT u.id FROM users u JOIN profiles p ON p.id = u.profile_id WHERE json_extract(p.perms, '$.admin.setup') = 1").map((u) => u.id), 'data', 'The nightly backup failed', { body: (e as Error).message });
      throw e;
    }
  });
  await guard('ageing', ageDocuments);
  await guard('formulas', async () => {
    for (const m of volatileModules()) {
      const ctx = systemCtx();
      const ids = db.all(`SELECT id FROM ${table(m.key)} WHERE deleted_at IS NULL`).map((r) => r.id);
      for (let i = 0; i < ids.length; i += 300) { db.tx(() => ids.slice(i, i + 300).forEach((id) => recalc(ctx, m.key, id))); await new Promise((r) => setImmediate(r)); }
    }
  });
  await guard('scores', () => { for (const r of db.all('SELECT DISTINCT module FROM scoring_rules WHERE active = 1')) enqueue('scoring.recalc', { module: r.module }); });
  await guard('recycle bin', () => {
    const cut = new Date(Date.now() - 60 * 864e5).toISOString();
    for (const m of modules()) { const ids = db.all(`SELECT id FROM ${table(m.key)} WHERE deleted_at IS NOT NULL AND deleted_at < ? LIMIT 5000`, [cut]).map((r) => r.id); if (ids.length) purgeRecords(systemCtx(), m.key, ids); }
  });
  await guard('cleanup', () => {
    const old = (d: number) => new Date(Date.now() - d * 864e5).toISOString();
    db.run('DELETE FROM sessions WHERE expires_at < ?', [now()]);
    db.run('DELETE FROM portal_sessions WHERE expires_at < ?', [now()]);
    db.run("DELETE FROM jobs WHERE status IN ('done', 'cancelled') AND created_at < ?", [old(7)]);
    db.run("DELETE FROM jobs WHERE status = 'failed' AND created_at < ?", [old(60)]);
    db.run('DELETE FROM notifications WHERE at < ?', [old(90)]);
    db.run("DELETE FROM workflow_runs WHERE at < ? AND key IS NULL", [old(90)]);
    db.run('DELETE FROM recents WHERE at < ?', [old(90)]);
    const keep = security().auditDays;
    if (keep > 0) { const n = db.run('DELETE FROM audit_log WHERE at < ?', [old(keep)]).changes; if (n) audit(null, 'audit.trim', { details: { removed: n, olderThanDays: keep } }); }
    collectGarbage();
    db.run("DELETE FROM settings WHERE key LIKE 'upload:%'");
    db.run("DELETE FROM settings WHERE key LIKE 'reset:%' AND value = 'null'");
    db.exec('PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE)');
  });
  if (!config.quiet) console.log(`[nightly] done for ${t}`);
}

/* ---------- scheduled reports ---------- */
export function nextRun(s: { frequency: string; day: number; time: string }, tz: string, after = new Date()): string {
  const base = dateIn(after, tz);
  for (let i = 0; i < 400; i++) {
    const d = addDays(base, i);
    const wd = new Date(d + 'T00:00:00Z').getUTCDay();
    const last = Number(addDays(d.slice(0, 8) + '28', 4).slice(8)) ? new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate() : 28;
    const hit = s.frequency === 'daily' || (s.frequency === 'weekdays' && wd > 0 && wd < 6) || (s.frequency === 'weekly' && wd === s.day % 7) || (s.frequency === 'monthly' && Number(d.slice(8)) === Math.min(s.day, last));
    if (!hit) continue;
    const at = zonedToUtc(d, s.time, tz);
    if (at > after.toISOString()) return at;
  }
  return zonedToUtc(addDays(base, 1), s.time, tz);
}
export async function sendReport(scheduleId: number): Promise<void> {
  const s = db.get('SELECT s.*, r.name, r.module, r.def FROM report_schedules s JOIN reports r ON r.id = s.report_id WHERE s.id = ?', [scheduleId]);
  if (!s) return;
  // Runs with the rights of the person who scheduled it.
  const ctx = ctxFor(s.user_id);
  const def = json<ReportDef>(s.def, { type: 'list' });
  const result = def.type === 'list' ? await runList(ctx, s.module, def, 1, 10000) : await runSummary(ctx, s.module, def);
  const rows = reportTable(ctx, result);
  const file = await tableFile(rows, s.format);
  const preview = rows.slice(0, 16);
  systemEmail(json<string[]>(s.recipients, []), `${s.name} – ${today(ctx.tz)}`, `<p>Here is your scheduled report <b>${escapeHtml(s.name)}</b>. The full report is attached.</p><table cellpadding="6" style="border-collapse:collapse;font-size:13px">${preview.map((r, i) => `<tr>${r.slice(0, 8).map((c) => `<${i ? 'td' : 'th'} style="border-bottom:1px solid #ddd;text-align:left">${escapeHtml(c ?? '')}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}</table>`, { attachments: [{ filename: `${s.name.replace(/[^\w -]+/g, '')}.${s.format}`, path: file }] });
}
async function sendScheduledReports(): Promise<void> {
  for (const s of db.all('SELECT s.*, u.timezone FROM report_schedules s JOIN users u ON u.id = s.user_id AND u.active = 1 WHERE s.active = 1 AND s.next_run_at <= ?', [now()])) {
    db.run('UPDATE report_schedules SET last_run_at = ?, next_run_at = ? WHERE id = ?', [now(), nextRun(s as any, s.timezone || org().timezone), s.id]);
    await guard(`report ${s.id}`, () => sendReport(s.id));
  }
}

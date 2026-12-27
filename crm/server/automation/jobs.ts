/** Durable background queue. Jobs survive restarts, retry with back-off and can be scheduled ahead. */
import { db, json, now } from '../db/index.ts';

export interface Job { id: number; type: string; payload: any; attempts: number; max_attempts: number; key: string | null; record_id: number | null }
type Handler = (payload: any, job: Job) => void | Promise<void>;
const handlers = new Map<string, Handler>();
export const onJob = (type: string, h: Handler) => { handlers.set(type, h); };

/** Throw this to fail a job without retrying. */
export class Permanent extends Error {}

export function enqueue(type: string, payload: any, o: { runAt?: string | Date; key?: string; recordId?: number; maxAttempts?: number } = {}): number {
  const runAt = o.runAt instanceof Date ? o.runAt.toISOString() : o.runAt ?? now();
  const id = db.insert('jobs', { type, payload: JSON.stringify(payload), run_at: runAt, key: o.key ?? null, record_id: o.recordId ?? null, max_attempts: o.maxAttempts ?? 5, created_at: now() });
  if (runAt <= now()) db.afterCommit(kick);
  return id;
}
export const cancelJobs = (key: string) => db.run("UPDATE jobs SET status = 'cancelled', done_at = ? WHERE key = ? AND status = 'pending'", [now(), key]).changes;

const BACKOFF = [30, 120, 600, 3600, 4 * 3600];
const LIMIT = 6;
let running = 0;
let timer: NodeJS.Timeout | null = null;
let stopped = true;
let queued = false;

function kick(): void { if (!stopped && !queued) { queued = true; setImmediate(() => { queued = false; void pump(); }); } }

async function pump(): Promise<void> {
  while (!stopped && running < LIMIT) {
    const row = db.get("SELECT * FROM jobs WHERE status = 'pending' AND run_at <= ? ORDER BY run_at, id LIMIT 1", [now()]);
    if (!row) return;
    db.run("UPDATE jobs SET status = 'running', attempts = attempts + 1 WHERE id = ?", [row.id]);
    running++;
    void execute({ ...row, attempts: row.attempts + 1, payload: json(row.payload, {}) } as unknown as Job).finally(() => { running--; kick(); });
  }
}
async function execute(job: Job): Promise<void> {
  try {
    const h = handlers.get(job.type);
    if (!h) throw new Permanent(`No handler for ${job.type}`);
    await h(job.payload, job);
    if (!stopped) db.run("UPDATE jobs SET status = 'done', done_at = ?, error = NULL WHERE id = ?", [now(), job.id]);
  } catch (e) {
    if (stopped) return;
    const msg = ((e as Error).message || String(e)).slice(0, 500);
    const retry = !(e instanceof Permanent) && job.attempts < job.max_attempts;
    if (retry) db.run("UPDATE jobs SET status = 'pending', error = ?, run_at = ? WHERE id = ?", [msg, new Date(Date.now() + BACKOFF[Math.min(job.attempts - 1, BACKOFF.length - 1)] * 1000).toISOString(), job.id]);
    else db.run("UPDATE jobs SET status = 'failed', error = ?, done_at = ? WHERE id = ?", [msg, now(), job.id]);
  }
}

export function startJobs(): void {
  stopped = false;
  db.run("UPDATE jobs SET status = 'pending' WHERE status = 'running'");
  timer = setInterval(kick, 1000);
  timer.unref();
  kick();
}
export async function stopJobs(): Promise<void> {
  stopped = true;
  if (timer) clearInterval(timer);
  for (let i = 0; i < 100 && running; i++) await new Promise((r) => setTimeout(r, 50));
}
/** Run everything that is due and wait for it – used by tests and before a backup. */
export async function drainJobs(max = 15000): Promise<void> {
  const until = Date.now() + max;
  while (Date.now() < until) {
    kick();
    await new Promise((r) => setTimeout(r, 15));
    if (!running && !queued && !db.get("SELECT 1 FROM jobs WHERE status = 'pending' AND run_at <= ?", [now()])) return;
  }
}

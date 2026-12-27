/**
 * Thin wrapper around Node's built-in SQLite. Everything database-specific lives here, so the
 * rest of the code never touches the driver directly.
 *
 *  - `db.all/get/run` are synchronous and used for transactional work.
 *  - `db.read` runs a SELECT on a read-only worker thread, so big reports never block other users.
 */
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import os from 'node:os';

type Param = string | number | bigint | null | boolean | undefined | Uint8Array;
export type Row = Record<string, any>;

const PRAGMAS = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA temp_store = MEMORY;
  PRAGMA cache_size = -65536;
  PRAGMA mmap_size = 268435456;
`;

interface Pending { resolve: (rows: Row[]) => void; reject: (e: Error) => void }

class Db {
  private conn!: DatabaseSync;
  private cache = new Map<string, StatementSync>();
  private depth = 0;
  private hooks: (() => void)[] = [];
  private workers: { w: Worker; busy: number }[] = [];
  private pending = new Map<number, Pending>();
  private seq = 0;
  file = '';

  open(file: string, workers = Math.max(1, Math.min(4, os.availableParallelism() - 1))): void {
    this.file = file;
    this.conn = new DatabaseSync(file);
    this.conn.exec(PRAGMAS);
    if (file !== ':memory:') for (let i = 0; i < workers; i++) this.spawn();
  }

  private spawn(): void {
    const url = new URL(import.meta.url.endsWith('.ts') ? './worker.ts' : './worker.js', import.meta.url);
    const w = new Worker(url, { workerData: { file: this.file }, execArgv: ['--disable-warning=ExperimentalWarning'] });
    const slot = { w, busy: 0 };
    w.unref();
    w.on('message', (m: { id: number; rows?: Row[]; error?: string }) => {
      slot.busy--;
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (m.error) p?.reject(new Error(m.error)); else p?.resolve(m.rows!);
    });
    w.on('error', (e) => {
      this.workers = this.workers.filter((x) => x !== slot);
      for (const [id, p] of this.pending) { p.reject(e as Error); this.pending.delete(id); }
      if (this.file) this.spawn();
    });
    this.workers.push(slot);
  }

  async close(): Promise<void> {
    const ws = this.workers;
    this.workers = [];
    await Promise.all(ws.map((x) => x.w.terminate()));
    this.cache.clear();
    if (this.conn?.isOpen) {
      try { this.conn.exec('PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* best effort */ }
      this.conn.close();
    }
    this.file = '';
  }

  get raw(): DatabaseSync { return this.conn; }

  private prep(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (s) { this.cache.delete(sql); this.cache.set(sql, s); return s; }
    s = this.conn.prepare(sql);
    this.cache.set(sql, s);
    if (this.cache.size > 600) this.cache.delete(this.cache.keys().next().value!);
    return s;
  }
  /** Drop cached statements after a schema change. */
  reset(): void { this.cache.clear(); }

  all<T = Row>(sql: string, params: Param[] = []): T[] { return this.prep(sql).all(...(bind(params) as any)) as T[]; }
  get<T = Row>(sql: string, params: Param[] = []): T | undefined { return this.prep(sql).get(...(bind(params) as any)) as T | undefined; }
  run(sql: string, params: Param[] = []): { changes: number; lastInsertRowid: number } {
    const r = this.prep(sql).run(...(bind(params) as any));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }
  exec(sql: string): void { this.conn.exec(sql); }
  value<T = any>(sql: string, params: Param[] = []): T {
    const r = this.get(sql, params);
    return (r ? Object.values(r)[0] : undefined) as T;
  }

  /** Keys that are undefined are left out, so the column default applies. */
  insert(table: string, values: Row): number {
    const keys = Object.keys(values).filter((k) => values[k] !== undefined);
    return this.run(`INSERT INTO ${q(table)} (${keys.map(q).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => values[k])).lastInsertRowid;
  }
  update(table: string, id: number | string, values: Row, idCol = 'id'): number {
    const keys = Object.keys(values).filter((k) => values[k] !== undefined);
    if (!keys.length) return 0;
    return this.run(`UPDATE ${q(table)} SET ${keys.map((k) => `${q(k)}=?`).join(',')} WHERE ${q(idCol)}=?`, [...keys.map((k) => values[k]), id]).changes;
  }

  get inTx(): boolean { return this.depth > 0; }

  /** Synchronous transaction; nests with savepoints. */
  tx<T>(fn: () => T): T {
    const outer = this.depth === 0;
    const sp = `sp${this.depth}`;
    const mark = this.hooks.length;
    this.conn.exec(outer ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
    this.depth++;
    let result: T;
    try {
      result = fn();
      if (result instanceof Promise) throw new Error('db.tx callback must be synchronous');
    } catch (e) {
      this.depth--;
      this.hooks.length = mark;
      if (outer) { if (this.conn.isTransaction) this.conn.exec('ROLLBACK'); } else this.conn.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`);
      throw e;
    }
    this.depth--;
    this.conn.exec(outer ? 'COMMIT' : `RELEASE ${sp}`);
    if (outer) {
      const hooks = this.hooks;
      this.hooks = [];
      for (const h of hooks) { try { h(); } catch (e) { console.error('after-commit hook failed', e); } }
    }
    return result;
  }
  /** Run once the outermost transaction has committed (immediately when not in one). */
  afterCommit(fn: () => void): void { if (this.depth === 0) fn(); else this.hooks.push(fn); }

  /** SELECT on a worker thread. Falls back to the main connection for in-memory databases. */
  read<T = Row>(sql: string, params: Param[] = []): Promise<T[]> {
    if (!this.workers.length || this.depth > 0) {
      try { return Promise.resolve(this.all<T>(sql, params)); } catch (e) { return Promise.reject(e); }
    }
    const slot = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    slot.busy++;
    const id = ++this.seq;
    return new Promise<T[]>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as any, reject });
      slot.w.postMessage({ id, sql, params: bind(params) });
    });
  }
}

export const db = new Db();

function bind(params: Param[]): (string | number | bigint | null | Uint8Array)[] {
  return params.map((p) => (p === undefined || p === null ? null : p === true ? 1 : p === false ? 0 : p));
}

/** Quote an identifier. Only [a-z0-9_] ever reaches SQL as a name. */
export function q(name: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error(`Invalid identifier: ${name}`);
  return `"${name}"`;
}
export const marks = (n: number) => Array(n).fill('?').join(',');
export const now = () => new Date().toISOString();
export function json<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined || v === '') return fallback;
  if (typeof v !== 'string') return v as T;
  try { return JSON.parse(v) as T; } catch { return fallback; }
}
/** Escape LIKE wildcards; use with ESCAPE '\\'. */
export const like = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

/** A moment in which other requests get their turn. */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 4));
/** Work through a long list in transactions of about 25 ms, so nobody else notices.
 *  `inside` runs at the end of each transaction with the number done so far; `between` runs after it and may return false to stop. */
export async function inSlices<T>(items: T[], each: (x: T, i: number) => void, o: { inside?: (done: number) => void; between?: (done: number) => boolean | void } = {}): Promise<void> {
  for (let i = 0; i < items.length;) {
    db.tx(() => { const end = performance.now() + 25; do each(items[i], i++); while (i < items.length && performance.now() < end); o.inside?.(i); });
    if (o.between?.(i) === false) return;
    await breathe();
  }
}
export const groupsOf = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n));

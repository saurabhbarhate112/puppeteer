/**
 * Backups. Each snapshot is a consistent copy of the database plus a list of the files it needs;
 * attachments are kept once in a shared pool, so nightly backups stay small.
 * A download is a single .tar.gz that restores on any machine.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import { PassThrough, Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { config } from '../config.ts';
import { db, now } from '../db/index.ts';
import { migrate } from '../db/schema.ts';
import { invalidateMeta } from '../meta/service.ts';
import { invalidateAccess } from '../core/access.ts';
import { bad, notFound } from '../core/errors.ts';
import { filePath } from '../core/files.ts';
import { clearSettings, getSetting, type BackupSettings } from '../core/settings.ts';
import { masterKey, replaceKey } from '../security/crypto.ts';
import { startJobs, stopJobs } from '../automation/jobs.ts';
import { closeMail } from '../mail/send.ts';

interface Manifest { version: 1; app: string; created: string; reason: string; key: string; files: string[]; dbBytes: number; records: number }
const ID = /^\d{8}-\d{6}(-[a-z]+)?$/;
const pool = () => path.join(config.backupDir, 'files');
const snap = (id: string) => path.join(config.backupDir, id);

export interface BackupInfo { id: string; created: string; reason: string; size: number; records: number; files: number }
export function listBackups(): BackupInfo[] {
  return fs.readdirSync(config.backupDir).filter((d) => ID.test(d) && fs.existsSync(path.join(snap(d), 'manifest.json'))).map((id) => {
    const m: Manifest = JSON.parse(fs.readFileSync(path.join(snap(id), 'manifest.json'), 'utf8'));
    return { id, created: m.created, reason: m.reason, records: m.records, files: m.files.length, size: fs.statSync(path.join(snap(id), 'crm.db.gz')).size };
  }).sort((a, b) => b.id.localeCompare(a.id));
}

let working: Promise<string> | null = null;
export function createBackup(reason = 'manual'): Promise<string> {
  return (working ??= make(reason).finally(() => { working = null; }));
}
async function make(reason: string): Promise<string> {
  const id = now().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + (reason === 'manual' || reason === 'nightly' ? '' : `-${reason.replace(/[^a-z]/g, '')}`);
  const dir = snap(id);
  if (fs.existsSync(dir)) return id;
  const tmp = dir + '.part';
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true, mode: 0o700 });
  try {
    const copy = path.join(tmp, 'crm.db');
    await sqliteBackup(db.raw, copy, { rate: 2000 });
    // Verify before trusting it.
    const d = new DatabaseSync(copy);
    const ok = (d.prepare('PRAGMA quick_check').get() as any).quick_check === 'ok';
    const shas = d.prepare('SELECT DISTINCT sha FROM files').all().map((r: any) => r.sha as string);
    const records = Number((d.prepare('SELECT COUNT(*) AS n FROM search').get() as any).n);
    d.exec('PRAGMA journal_mode = DELETE');
    d.close();
    if (!ok) throw new Error('The backup failed its integrity check');
    const dbBytes = fs.statSync(copy).size;
    await pipeline(fs.createReadStream(copy), zlib.createGzip({ level: 5 }), fs.createWriteStream(path.join(tmp, 'crm.db.gz'), { mode: 0o600 }));
    fs.rmSync(copy);
    fs.mkdirSync(pool(), { recursive: true, mode: 0o700 });
    const files: string[] = [];
    for (const sha of shas) {
      const src = filePath(sha), dest = path.join(pool(), sha);
      if (!fs.existsSync(src)) continue;
      if (!fs.existsSync(dest)) { await fs.promises.copyFile(src, dest + '.part'); fs.renameSync(dest + '.part', dest); }
      files.push(sha);
    }
    const m: Manifest = { version: 1, app: config.version, created: now(), reason, key: masterKey().toString('hex'), files, dbBytes, records };
    fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(m), { mode: 0o600 });
    fs.renameSync(tmp, dir);
  } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); throw e; }
  const s = getSetting<BackupSettings>('backup');
  if (s.extraDir) { fs.mkdirSync(s.extraDir, { recursive: true }); await pipeline(await download(id), fs.createWriteStream(path.join(s.extraDir, `hearth-backup-${id}.tar.gz`), { mode: 0o600 })); pruneExtra(s.extraDir, s.keep); }
  prune(s.keep);
  return id;
}
function pruneExtra(dir: string, keep: number): void {
  for (const f of fs.readdirSync(dir).filter((x) => /^hearth-backup-\d{8}-\d{6}.*\.tar\.gz$/.test(x)).sort().reverse().slice(Math.max(1, keep))) fs.rmSync(path.join(dir, f), { force: true });
}
function prune(keep: number): void {
  const all = listBackups();
  for (const b of all.slice(Math.max(1, keep))) fs.rmSync(snap(b.id), { recursive: true, force: true });
  sweepPool();
}
function sweepPool(): void {
  if (!fs.existsSync(pool())) return;
  // Every folder with a manifest counts, including a snapshot that is set aside while it is being restored.
  const used = new Set(fs.readdirSync(config.backupDir).map((d) => path.join(config.backupDir, d, 'manifest.json')).filter((f) => fs.existsSync(f)).flatMap((f) => (JSON.parse(fs.readFileSync(f, 'utf8')) as Manifest).files));
  for (const f of fs.readdirSync(pool())) if (!used.has(f)) fs.rmSync(path.join(pool(), f), { force: true });
}
export function deleteBackup(id: string): void {
  if (!ID.test(id) || !fs.existsSync(snap(id))) throw notFound('That backup no longer exists');
  fs.rmSync(snap(id), { recursive: true, force: true });
  sweepPool();
}

/* ---------- single-file format: tar + gzip, optionally encrypted with a passphrase ---------- */

function header(name: string, size: number): Buffer {
  const b = Buffer.alloc(512);
  b.write(name, 0, 100);
  b.write('0000600\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116);
  if (size < 8 ** 11) b.write(size.toString(8).padStart(11, '0') + '\0', 124); else { b[124] = 0x80; b.writeBigUInt64BE(BigInt(size), 128); }
  b.write(Math.floor(Date.now() / 1000).toString(8).padStart(11, '0') + '\0', 136);
  b.write('        ', 148); b.write('0', 156); b.write('ustar\u000000', 257);
  b.write([...b].reduce((n, x) => n + x, 0).toString(8).padStart(6, '0') + '\0 ', 148);
  return b;
}
async function* tar(entries: [string, string][]): AsyncGenerator<Buffer> {
  for (const [name, file] of entries) {
    const size = fs.statSync(file).size;
    yield header(name, size);
    for await (const c of fs.createReadStream(file)) yield c as Buffer;
    if (size % 512) yield Buffer.alloc(512 - (size % 512));
  }
  yield Buffer.alloc(1024);
}
/** Several files as one .tar.gz stream. */
export function pack(entries: [string, string][]): Readable {
  const out = new PassThrough();
  pipeline(Readable.from(tar(entries)), zlib.createGzip({ level: 1 }), out).catch((e) => out.destroy(e));
  return out;
}
const MAGIC = Buffer.from('HEARTHENC1');
const keyFrom = (pass: string, salt: Buffer) => crypto.scryptSync(pass, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export async function download(id: string, passphrase?: string): Promise<Readable> {
  if (!ID.test(id) || !fs.existsSync(snap(id))) throw notFound('That backup no longer exists');
  const m: Manifest = JSON.parse(fs.readFileSync(path.join(snap(id), 'manifest.json'), 'utf8'));
  const entries: [string, string][] = [['manifest.json', path.join(snap(id), 'manifest.json')], ['crm.db.gz', path.join(snap(id), 'crm.db.gz')], ...m.files.map((f): [string, string] => [`files/${f}`, path.join(pool(), f)])];
  const gz = zlib.createGzip({ level: 1 });
  const out = new PassThrough();
  const chain: any[] = [Readable.from(tar(entries)), gz];
  if (passphrase) {
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', keyFrom(passphrase, salt), iv);
    out.write(Buffer.concat([MAGIC, salt, iv]));
    chain.push(new Transform({ transform(ch, _e, cb) { cb(null, c.update(ch)); }, flush(cb) { this.push(c.final()); this.push(c.getAuthTag()); cb(); } }));
  }
  pipeline([...chain, out] as any).catch((e) => out.destroy(e));
  return out;
}

/** Unpack an uploaded backup into the backup list. Returns its id. */
export async function importBackup(file: string, passphrase?: string): Promise<string> {
  const head = Buffer.alloc(38);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, head, 0, 38, 0);
  fs.closeSync(fd);
  let src: Readable = fs.createReadStream(file);
  const steps: any[] = [];
  if (head.subarray(0, 10).equals(MAGIC)) {
    if (!passphrase) throw bad('This backup is protected. Enter its passphrase.', { passphrase: 'Required' });
    const size = fs.statSync(file).size;
    const tag = Buffer.alloc(16);
    const f2 = fs.openSync(file, 'r'); fs.readSync(f2, tag, 0, 16, size - 16); fs.closeSync(f2);
    const d = crypto.createDecipheriv('aes-256-gcm', keyFrom(passphrase, head.subarray(10, 26)), head.subarray(26, 38));
    d.setAuthTag(tag);
    src = fs.createReadStream(file, { start: 38, end: size - 17 });
    steps.push(d);
  }
  // Some browsers unpack .gz files while downloading them, so a bare tar file is fine too.
  if (steps.length || (head[0] === 0x1f && head[1] === 0x8b)) steps.push(zlib.createGunzip());
  const tmp = path.join(config.tmpDir, crypto.randomUUID());
  fs.mkdirSync(path.join(tmp, 'files'), { recursive: true, mode: 0o700 });
  try {
    try { await pipeline([src, ...steps, untar(tmp)] as any); } catch (e: any) {
      if (e?.status) throw e;
      throw bad(steps.length > 1 ? 'Wrong passphrase, or the file is damaged' : 'That file is not a Hearth backup', { passphrase: 'Check the passphrase' });
    }
    if (!fs.existsSync(path.join(tmp, 'manifest.json')) || !fs.existsSync(path.join(tmp, 'crm.db.gz'))) throw bad('That file is not a Hearth backup');
    const m: Manifest = JSON.parse(fs.readFileSync(path.join(tmp, 'manifest.json'), 'utf8'));
    if (m.version !== 1 || !/^[0-9a-f]{64}$/.test(m.key) || !m.files.every((f) => /^[0-9a-f]{64}$/.test(f))) throw bad('That backup was made by an incompatible version');
    fs.mkdirSync(pool(), { recursive: true, mode: 0o700 });
    for (const f of m.files) { const p = path.join(tmp, 'files', f); if (fs.existsSync(p) && !fs.existsSync(path.join(pool(), f))) fs.renameSync(p, path.join(pool(), f)); }
    let id = m.created.replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + '-uploaded';
    if (!ID.test(id)) id = now().replace(/[-:]/g, '').replace('T', '-').slice(0, 15) + '-uploaded';
    fs.rmSync(snap(id), { recursive: true, force: true });
    fs.mkdirSync(snap(id), { mode: 0o700 });
    fs.renameSync(path.join(tmp, 'crm.db.gz'), path.join(snap(id), 'crm.db.gz'));
    fs.writeFileSync(path.join(snap(id), 'manifest.json'), JSON.stringify({ ...m, reason: 'uploaded' }), { mode: 0o600 });
    return id;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
/** Streaming tar reader. Only the three expected names are ever written – no path from the archive is trusted. */
function untar(dir: string): Transform {
  let buf: Buffer = Buffer.alloc(0), left = 0, pad = 0;
  let out: number | null = null;
  return new Transform({
    transform(chunk, _e, cb) {
      try {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        for (;;) {
          if (left > 0) { const n = Math.min(left, buf.length); if (!n) break; if (out !== null) fs.writeSync(out, buf, 0, n); buf = buf.subarray(n); left -= n; if (!left && out !== null) { fs.closeSync(out); out = null; } if (left) break; }
          if (pad) { const n = Math.min(pad, buf.length); buf = buf.subarray(n); pad -= n; if (pad) break; }
          if (buf.length < 512) break;
          const h = buf.subarray(0, 512);
          buf = buf.subarray(512);
          const name = h.toString('utf8', 0, 100).replace(/\0.*$/s, '');
          if (!name) continue;
          const size = h[124] & 0x80 ? Number(h.readBigUInt64BE(128)) : parseInt(h.toString('ascii', 124, 136).replace(/[\0 ]/g, '') || '0', 8);
          if (!Number.isFinite(size) || size < 0) throw bad('That file is not a Hearth backup');
          left = size; pad = (512 - (size % 512)) % 512;
          const ok = name === 'manifest.json' || name === 'crm.db.gz' || /^files\/[0-9a-f]{64}$/.test(name);
          out = ok ? fs.openSync(path.join(dir, name), 'w', 0o600) : null;
          if (!size && out !== null) { fs.closeSync(out); out = null; }
        }
        cb();
      } catch (e) { cb(e as Error); }
    },
  });
}

export let restoring = false;
/** Replace all data with a snapshot. The current state is backed up first, so a restore can itself be undone. */
export async function restoreBackup(id: string, reset: () => void): Promise<string> {
  if (!ID.test(id) || !fs.existsSync(snap(id))) throw notFound('That backup no longer exists');
  const m: Manifest = JSON.parse(fs.readFileSync(path.join(snap(id), 'manifest.json'), 'utf8'));
  // Unpack and check the snapshot before touching live data.
  const fresh = path.join(config.tmpDir, `restore-${crypto.randomUUID()}.db`);
  await pipeline(fs.createReadStream(path.join(snap(id), 'crm.db.gz')), zlib.createGunzip(), fs.createWriteStream(fresh, { mode: 0o600 }));
  try {
    const d = new DatabaseSync(fresh);
    const ok = (d.prepare('PRAGMA integrity_check').get() as any).integrity_check === 'ok' && !!d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'schema_version'").get();
    d.close();
    if (!ok) throw 0;
  } catch { fs.rmSync(fresh, { force: true }); throw bad('That backup is damaged and was not restored. Your current data is unchanged.'); }
  // Keep the snapshot being restored even if the safety copy pushes it past the retention limit.
  const held = snap(id) + '.hold';
  fs.renameSync(snap(id), held);
  let safety: string;
  try { safety = await createBackup('beforerestore'); } finally { fs.renameSync(held, snap(id)); }
  restoring = true;
  try {
    await stopJobs();
    closeMail();
    await db.close();
    for (const x of ['', '-wal', '-shm']) fs.rmSync(config.dbFile + x, { force: true });
    fs.renameSync(fresh, config.dbFile);
    for (const f of m.files) { const dest = filePath(f), src = path.join(pool(), f); if (!fs.existsSync(dest) && fs.existsSync(src)) { fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 }); fs.copyFileSync(src, dest); } }
    replaceKey(m.key);
    db.open(config.dbFile);
    migrate();
    clearSettings();
    invalidateMeta();
    invalidateAccess();
    reset();
    db.run('DELETE FROM sessions');
    // Messages that were waiting when the backup was made have probably gone out since. Never send them twice.
    const due = [now()];
    db.run("UPDATE emails SET status = 'failed', error = 'Not sent, because a backup was restored. Send it again if it is still needed.' WHERE status = 'queued' OR (status = 'scheduled' AND at <= ?)", due);
    db.run("UPDATE jobs SET status = 'cancelled', done_at = ?1 WHERE status = 'pending' AND run_at <= ?1 AND type IN ('email.send', 'email.system', 'sms.send', 'webhook', 'mailing.run')", due);
    startJobs();
  } finally { restoring = false; }
  return safety;
}

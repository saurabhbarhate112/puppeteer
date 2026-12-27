/** Attachments live on disk, named by content hash: identical files are stored once and backups stay small. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { config } from '../config.ts';
import { db, now } from '../db/index.ts';
import { bad } from './errors.ts';

export const filePath = (sha: string) => path.join(config.filesDir, sha.slice(0, 2), sha);
const cleanName = (n: string) => path.basename(String(n || 'file').replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')).slice(0, 200) || 'file';

/** Only these types are ever displayed in the browser; everything else downloads. */
export const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain']);
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', doc: 'application/msword', xls: 'application/vnd.ms-excel', zip: 'application/zip', mp3: 'audio/mpeg', mp4: 'video/mp4', eml: 'message/rfc822', svg: 'image/svg+xml', html: 'text/html' };
const mimeOf = (name: string) => MIME[name.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';

function register(sha: string, size: number, name: string, userId: number | null): number {
  const n = cleanName(name);
  return db.insert('files', { sha, name: n, mime: mimeOf(n), size, user_id: userId, created_at: now() });
}
function place(tmp: string, sha: string): void {
  const dest = filePath(sha);
  if (fs.existsSync(dest)) { fs.rmSync(tmp, { force: true }); return; }
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  fs.renameSync(tmp, dest);
}
export function saveBuffer(buf: Buffer, name: string, userId: number | null): number {
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const tmp = path.join(config.tmpDir, crypto.randomUUID());
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  place(tmp, sha);
  return register(sha, buf.length, name, userId);
}
/** Stream an upload to disk while hashing it. */
export async function saveStream(stream: Readable & { truncated?: boolean }, name: string, userId: number | null): Promise<number> {
  const tmp = await toTemp(stream);
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(tmp), h);
  const sha = h.digest('hex');
  const size = fs.statSync(tmp).size;
  if (!size) { fs.rmSync(tmp, { force: true }); throw bad('That file is empty'); }
  place(tmp, sha);
  return register(sha, size, name, userId);
}
export async function toTemp(stream: Readable & { truncated?: boolean }): Promise<string> {
  const tmp = path.join(config.tmpDir, crypto.randomUUID());
  try { await pipeline(stream, fs.createWriteStream(tmp, { mode: 0o600 })); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  if (stream.truncated) { fs.rmSync(tmp, { force: true }); throw bad(`Files can be up to ${Math.round(config.maxUpload / 1048576)} MB`); }
  return tmp;
}
export const getFile = (id: number) => db.get('SELECT * FROM files WHERE id = ?', [id]);
export const readFile = (id: number): Buffer | null => { const f = getFile(id); return f && fs.existsSync(filePath(f.sha)) ? fs.readFileSync(filePath(f.sha)) : null; };

/** Remove file rows nothing points at any more, then their contents. Runs nightly. */
export function collectGarbage(): number {
  const used = new Set<number>(db.all('SELECT file_id AS id FROM attachments UNION SELECT file_id FROM documents').map((r) => r.id));
  for (const r of db.all("SELECT file_ids FROM emails WHERE file_ids <> '[]'")) for (const id of JSON.parse(r.file_ids)) used.add(id);
  for (const r of db.all('SELECT history FROM documents')) for (const h of JSON.parse(r.history)) used.add(h.file_id);
  for (const r of db.all("SELECT json_extract(data, '$._file') AS id FROM webform_entries WHERE status = 'pending'")) if (r.id) used.add(Number(r.id));
  const logo = db.value("SELECT json_extract(value, '$.logoFileId') FROM settings WHERE key = 'org'");
  if (logo) used.add(Number(logo));
  for (const f of db.all("SELECT module, key FROM fields WHERE type = 'file'")) for (const r of db.all(`SELECT "${f.key}" AS v FROM "m_${f.module}" WHERE "${f.key}" IS NOT NULL`)) for (const x of JSON.parse(r.v)) used.add(x.id);
  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  let n = 0;
  for (const f of db.all('SELECT id, sha FROM files WHERE created_at < ?', [dayAgo])) {
    if (used.has(f.id)) continue;
    db.run('DELETE FROM files WHERE id = ?', [f.id]);
    if (!db.get('SELECT 1 FROM files WHERE sha = ?', [f.sha])) fs.rmSync(filePath(f.sha), { force: true });
    n++;
  }
  for (const t of fs.readdirSync(config.tmpDir)) { const p = path.join(config.tmpDir, t); if (fs.statSync(p).mtimeMs < Date.now() - 864e5) fs.rmSync(p, { force: true, recursive: true }); }
  return n;
}

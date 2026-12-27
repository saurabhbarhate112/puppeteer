/** CSV and Excel import: preview, automatic column matching, duplicate handling, error report and one-click undo. */
import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import readXlsx from 'read-excel-file/node';
import type { FieldDef } from '../../shared/types.ts';
import { config } from '../config.ts';
import { db, json, now, q } from '../db/index.ts';
import { getField, getModule, hasModule, modules, table } from '../meta/service.ts';
import { ctxFor, fieldAccess, need, usersById, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { emit } from '../core/bus.ts';
import { AppError, bad, notFound } from '../core/errors.ts';
import { notify } from '../core/notify.ts';
import { addTags, createRecord, deleteRecords, refreshRollup, updateRecord } from '../core/records.ts';
import { org } from '../core/settings.ts';
import { isDate, zonedToUtc } from '../../shared/dates.ts';
import { onJob } from '../automation/jobs.ts';

export interface ImportOptions {
  file: string; mapping: Record<string, string>; mode: 'create' | 'update' | 'upsert' | 'skip'; matchBy: string; dateOrder: 'dmy' | 'mdy' | 'ymd';
  createLinked: boolean; runAutomation: boolean; assign: 'me' | 'rules' | 'column' | number; tags: string[];
}

const HEADERS_MAX = 300;
type Table = { headers: string[]; rows: any[][] };

export async function parseFile(file: string, name: string): Promise<Table> {
  let rows: any[][];
  const head = Buffer.alloc(4);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, head, 0, 4, 0);
  fs.closeSync(fd);
  if (head[0] === 0x50 && head[1] === 0x4b) {
    try { const r: any = await readXlsx(file as any); rows = Array.isArray(r[0]) ? r : r[0]?.data ?? []; } catch { throw bad('That Excel file could not be read. Save it again as .xlsx or .csv.'); }
  } else if (/\.xls$/i.test(name) || head.toString('hex') === 'd0cf11e0') throw bad('Old .xls files are not supported. In Excel, choose Save As → .xlsx.');
  else {
    const buf = fs.readFileSync(file);
    let text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8');
    if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(buf);
    text = text.replace(/^\uFEFF/, '');
    rows = Papa.parse<string[]>(text, { skipEmptyLines: 'greedy' }).data;
  }
  rows = rows.filter((r) => r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''));
  if (rows.length < 2) throw bad('The file needs a header row and at least one row of data');
  const seen = new Map<string, number>();
  const headers = rows[0].slice(0, HEADERS_MAX).map((h, i) => { let n = String(h ?? '').trim() || `Column ${i + 1}`; const c = seen.get(n) ?? 0; seen.set(n, c + 1); if (c) n = `${n} (${c + 1})`; return n; });
  return { headers, rows: rows.slice(1) };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Names other systems (Zoho, Salesforce, HubSpot, spreadsheets) use for the same thing. */
const ALIASES: Record<string, string[]> = {
  name: ['fullname', 'dealname', 'accountname', 'companyname', 'opportunityname', 'subject', 'title', 'productname', 'vendorname', 'campaignname', 'taskname'], first_name: ['firstname', 'givenname', 'forename'], last_name: ['lastname', 'surname', 'familyname'],
  email: ['emailaddress', 'mail', 'workemail', 'primaryemail', 'email1'], phone: ['phonenumber', 'telephone', 'tel', 'workphone', 'businessphone'], mobile: ['mobilephone', 'cell', 'cellphone', 'mobilenumber'], company: ['companyname', 'organization', 'organisation', 'account', 'accountname'],
  account_id: ['accountname', 'company', 'companyname', 'organization', 'organisation', 'account'], contact_id: ['contactname', 'contact', 'primarycontact'], owner_id: ['owner', 'assignedto', 'leadowner', 'contactowner', 'dealowner', 'accountowner', 'recordowner', 'salesrep'], title: ['jobtitle', 'designation', 'position'], source: ['leadsource', 'origin'],
  status: ['leadstatus', 'taskstatus', 'stage'], amount: ['value', 'dealvalue', 'dealamount', 'revenue'], close_date: ['closingdate', 'expectedclosedate', 'closedate'], stage: ['dealstage', 'salesstage'], website: ['url', 'web', 'domain', 'companydomainname'], zip: ['zipcode', 'postcode', 'postalcode', 'pincode', 'mailingzip'], street: ['address', 'streetaddress', 'mailingstreet', 'address1'], city: ['mailingcity', 'town'], state: ['province', 'region', 'mailingstate', 'county'], country: ['mailingcountry'],
  unit_price: ['price', 'saleprice'], code: ['sku', 'productcode'], employees: ['noofemployees', 'numberofemployees', 'employeecount'], description: ['notes', 'comments', 'about'], industry: ['sector'], tags: ['tag', 'labels'],
};
export function autoMap(ctx: Ctx, module: string, headers: string[]): Record<string, string> {
  const fields = importable(ctx, module);
  const out: Record<string, string> = {};
  const used = new Set<string>();
  const take = (h: string, k?: string) => { if (k && !used.has(k) && !out[h]) { out[h] = k; used.add(k); } };
  for (const h of headers) take(h, fields.find((x) => norm(x.label) === norm(h) || norm(x.key) === norm(h))?.key);
  for (const h of headers) { if (norm(h) === 'tags' || norm(h) === 'tag') take(h, 'tags'); take(h, fields.find((x) => ALIASES[x.key]?.includes(norm(h)))?.key); }
  if (getModule(module).features.person && !used.has('last_name')) for (const h of headers) if (['name', 'fullname', 'contactname', 'leadname'].includes(norm(h))) { out[h] = '_full_name'; break; }
  return out;
}
export const importable = (ctx: Ctx, module: string): FieldDef[] => getModule(module).fields.filter((x) => (!x.readonly || x.key === 'created_at' || x.type === 'autonumber') && !['subform', 'file'].includes(x.type) && fieldAccess(ctx, module, x.key) === 'edit');

function parseDate(v: any, order: string): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return ok(m[1], m[2], m[3]);
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})/.exec(s);
  if (m) { const y = m[3].length === 2 ? (Number(m[3]) > 60 ? '19' : '20') + m[3] : m[3]; return order === 'mdy' ? ok(y, m[1], m[2]) : ok(y, m[2], m[1]); }
  m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,]+(\d{2,4})/.exec(s) ?? null;
  const M = 'janfebmaraprmayjunjulaugsepoctnovdec';
  if (m) return ok(m[3].length === 2 ? '20' + m[3] : m[3], String(M.indexOf(m[2].slice(0, 3).toLowerCase()) / 3 + 1), m[1]);
  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/.exec(s);
  if (m) return ok(m[3], String(M.indexOf(m[1].slice(0, 3).toLowerCase()) / 3 + 1), m[2]);
  return null;
  function ok(y: string, mo: string, d: string) { const x = `${y.padStart(4, '0')}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`; return isDate(x) ? x : null; }
}

/** One spreadsheet cell → a value the record engine understands. */
function convertCell(ctx: Ctx, fd: FieldDef, v: any, o: ImportOptions, cache: Map<string, any>): any {
  if (v === null || v === undefined || String(v).trim() === '') return undefined;
  const s = v instanceof Date ? v.toISOString() : String(v).trim();
  switch (fd.type) {
    case 'number': case 'decimal': case 'currency': case 'percent': {
      if (typeof v === 'number') return fd.type === 'number' ? Math.round(v) : v;
      const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^[^\d(-]+/, ''));
      let t = s.replace(/[^\d.,]/g, '');
      if (/,\d{1,2}$/.test(t) && !/\.\d/.test(t.slice(t.lastIndexOf(',')))) t = t.replace(/\./g, '').replace(',', '.'); // 1.234,50
      const n = Number(t.replace(/,/g, ''));
      if (!t || Number.isNaN(n)) throw bad(`${fd.label}: “${s}” is not a number`);
      return (fd.type === 'number' ? Math.round(n) : n) * (neg ? -1 : 1);
    }
    case 'date': { const d = parseDate(v, o.dateOrder); if (!d) throw bad(`${fd.label}: “${s}” is not a date`); return d; }
    case 'datetime': {
      if (v instanceof Date) return zonedToUtc(s.slice(0, 10), s.slice(11, 16), ctx.tz);
      if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d\d:?\d\d)$/.test(s)) return s;
      const d = parseDate(s, o.dateOrder);
      if (!d) throw bad(`${fd.label}: “${s}” is not a date and time`);
      const t = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?/i.exec(s);
      let h = t ? Number(t[1]) : 0;
      if (t?.[3]) h = (h % 12) + (/pm/i.test(t[3]) ? 12 : 0);
      return zonedToUtc(d, `${String(h).padStart(2, '0')}:${t?.[2] ?? '00'}`, ctx.tz);
    }
    case 'boolean': return /^(true|1|yes|y|on|x|✓)$/i.test(s);
    case 'user': {
      const k = 'user:' + s.toLowerCase();
      if (!cache.has(k)) cache.set(k, [...usersById().values()].find((u) => u.active && (u.email.toLowerCase() === s.toLowerCase() || u.name.toLowerCase() === s.toLowerCase()))?.id ?? null);
      const id = cache.get(k);
      if (!id) throw bad(`${fd.label}: there is no active user called “${s}”`);
      return id;
    }
    case 'lookup': case 'related': {
      const target = fd.type === 'related' ? '' : fd.options.module!;
      if (fd.type === 'related') {
        for (const m of modules()) if (m.fields.some((x) => x.type === 'autonumber') || ['leads', 'contacts', 'accounts', 'deals'].includes(m.key)) { const r = db.get(`SELECT id FROM ${table(m.key)} WHERE name = ? COLLATE NOCASE AND deleted_at IS NULL LIMIT 1`, [s]); if (r) return { module: m.key, id: r.id }; }
        throw bad(`${fd.label}: no record called “${s}”`);
      }
      const k = `${target}:${s.toLowerCase()}`;
      if (cache.has(k)) return cache.get(k);
      const byEmail = s.includes('@') && getField(target, 'email');
      const num = getModule(target).fields.find((x) => x.type === 'autonumber');
      let id = db.get(`SELECT id FROM ${table(target)} WHERE (name = ? COLLATE NOCASE${byEmail ? ' OR email = ?' : ''}${num ? ` OR ${q(num.key)} = ?` : ''}) AND deleted_at IS NULL ORDER BY id LIMIT 1`, [s, ...(byEmail ? [s.toLowerCase()] : []), ...(num ? [s] : [])])?.id;
      if (!id) {
        if (!o.createLinked || !['accounts', 'contacts', 'vendors', 'products', 'campaigns'].includes(target) && !getModule(target).custom) throw bad(`${fd.label}: no ${getModule(target).label.toLowerCase()} called “${s}”`);
        const i = s.lastIndexOf(' ');
        id = createRecord(ctx, target, getModule(target).features.person ? { first_name: i > 0 ? s.slice(0, i) : null, last_name: s.slice(i + 1) } : { name: s }, { silent: true, bulk: true, importId: cache.get('_import') });
      }
      cache.set(k, id);
      return id;
    }
    default: return s;
  }
}

export function registerImports(): void { onJob('import.run', ({ id }) => runImport(id)); }

export async function runImport(id: number): Promise<void> {
  const row = db.get('SELECT * FROM imports WHERE id = ?', [id]);
  if (!row || row.status !== 'queued' || !hasModule(row.module)) return;
  const o = json<ImportOptions>(row.options, {} as any);
  const file = path.join(config.tmpDir, path.basename(o.file));
  const module = row.module as string;
  const m = getModule(module);
  const user = ctxFor(row.user_id);
  const ctx: Ctx = { ...user, source: 'import' };
  const st = { created: 0, updated: 0, skipped: 0, failed: 0 };
  const errors: { row: number; message: string }[] = [];
  try {
    const { headers, rows } = await parseFile(file, row.file_name);
    db.run("UPDATE imports SET status = 'running', total = ? WHERE id = ?", [rows.length, id]);
    const cols = headers.map((h, i) => ({ i, key: o.mapping[h] })).filter((c) => c.key).map((c) => ({ ...c, fd: getField(module, c.key) }));
    const match = o.matchBy ? getField(module, o.matchBy) : undefined;
    const cache = new Map<string, any>([['_import', id]]);
    const CHUNK = 250;
    for (let i = 0; i < rows.length; i += CHUNK) {
      db.tx(() => {
        rows.slice(i, i + CHUNK).forEach((r, j) => {
          const n = i + j + 2;
          try {
            db.tx(() => {
              const v: any = {};
              let tags = [...(o.tags ?? [])];
              let createdAt: string | null = null, number: string | null = null;
              for (const c of cols) {
                const cell = r[c.i];
                if (cell === null || cell === undefined || String(cell).trim() === '') continue;
                if (c.key === '_full_name') { const s = String(cell).trim(); const k = s.lastIndexOf(' '); v.first_name ??= k > 0 ? s.slice(0, k) : undefined; v.last_name ??= s.slice(k + 1); continue; }
                if (c.key === 'tags') { tags = tags.concat(String(cell).split(/[;,]/)); continue; }
                if (c.key === 'created_at') { createdAt = convertCell(ctx, c.fd!, cell, o, cache); continue; }
                if (c.fd?.type === 'autonumber') { number = String(cell).trim().slice(0, 40); continue; }
                if (c.fd) v[c.key] = convertCell(ctx, c.fd, cell, o, cache);
              }
              if (m.features.person && !v.last_name && v.first_name) { v.last_name = v.first_name; delete v.first_name; }
              if (!v.owner_id) { if (o.assign === 'me' || (o.assign === 'column')) v.owner_id = ctx.user.id; else if (typeof o.assign === 'number') v.owner_id = o.assign; }
              const key = match && v[match.key] !== undefined ? v[match.key] : null;
              const hit = match && key !== null && o.mode !== 'create' ? db.get(`SELECT id FROM ${table(module)} WHERE ${q(match.key)} = ?${typeof key === 'string' ? ' COLLATE NOCASE' : ''} AND deleted_at IS NULL LIMIT 1`, [match.type === 'email' ? String(key).toLowerCase() : key]) : null;
              if (hit) {
                if (o.mode === 'skip') { st.skipped++; return; }
                delete v[match!.key];
                if (!cols.some((c) => c.key === 'owner_id')) delete v.owner_id;
                updateRecord(ctx, module, hit.id, v, { silent: !o.runAutomation, bulk: true, importId: id });
                if (tags.length) addTags(module, hit.id, tags);
                st.updated++;
              } else if (o.mode === 'update') st.skipped++;
              else {
                const rid = createRecord(ctx, module, v, { silent: !o.runAutomation, bulk: true, importId: id, tags });
                if (createdAt && createdAt <= now()) db.run(`UPDATE ${table(module)} SET created_at = ? WHERE id = ?`, [createdAt, rid]);
                const nf = number && m.fields.find((x) => x.type === 'autonumber');
                if (nf) db.run(`UPDATE ${table(module)} SET ${q(nf.key)} = ? WHERE id = ?`, [number, rid]);
                st.created++;
              }
            });
          } catch (e) {
            if (!(e instanceof AppError)) throw e;
            st.failed++;
            if (errors.length < 1000) errors.push({ row: n, message: e.message });
          }
        });
        db.run('UPDATE imports SET created = ?, updated = ?, skipped = ?, failed = ?, errors = ? WHERE id = ?', [st.created, st.updated, st.skipped, st.failed, JSON.stringify(errors), id]);
      });
      emit({ type: 'progress', userId: row.user_id, data: { kind: 'import', id, done: Math.min(rows.length, i + CHUNK), total: rows.length } });
      await new Promise((r) => setImmediate(r));
      if (db.value('SELECT status FROM imports WHERE id = ?', [id]) === 'cancelled') break;
    }
    for (const x of modules()) for (const fd of x.fields) if (fd.type === 'rollup' && fd.options.rollup?.module === module) refreshRollup(ctx, fd);
    db.run("UPDATE imports SET status = CASE status WHEN 'cancelled' THEN 'cancelled' ELSE 'done' END, done_at = ? WHERE id = ?", [now(), id]);
    db.exec('PRAGMA optimize');
    audit(ctx, 'data.import', { module, details: { file: row.file_name, ...st } });
    notify([row.user_id], 'data', `Import finished: ${st.created} added, ${st.updated} updated`, { body: [st.skipped ? `${st.skipped} skipped` : '', st.failed ? `${st.failed} could not be imported` : ''].filter(Boolean).join(', ') });
  } catch (e) {
    db.run("UPDATE imports SET status = 'failed', done_at = ?, errors = ? WHERE id = ?", [now(), JSON.stringify([{ row: 0, message: (e as Error).message }]), id]);
    notify([row.user_id], 'data', 'Import failed', { body: (e as Error).message });
  } finally {
    fs.rmSync(file, { force: true });
    emit({ type: 'progress', userId: row.user_id, data: { kind: 'import', id, done: 1, total: 1, finished: true } });
    emit({ type: 'record', module, ids: [], by: 0 });
  }
}

/** Remove everything an import added (records it updated are left alone). */
export function undoImport(ctx: Ctx, id: number): number {
  const r = db.get('SELECT * FROM imports WHERE id = ?', [id]);
  if (!r || (r.user_id !== ctx.user.id && !ctx.perms.admin.setup)) throw notFound();
  if (!['done', 'cancelled'].includes(r.status)) throw bad(r.status === 'undone' ? 'This import was already undone' : 'Wait for the import to finish');
  need(ctx, r.module, 'delete');
  let n = 0;
  db.tx(() => {
    for (const m of modules()) {
      const ids = db.all(`SELECT id FROM ${table(m.key)} WHERE import_id = ? AND deleted_at IS NULL`, [id]).map((x) => x.id);
      if (ids.length) n += deleteRecords({ ...ctx, system: true }, m.key, ids);
    }
    db.run("UPDATE imports SET status = 'undone' WHERE id = ?", [id]);
    audit(ctx, 'data.import.undo', { module: r.module, details: { file: r.file_name, removed: n } });
  });
  return n;
}
export const defaultDateOrder = () => org().dateFormat;

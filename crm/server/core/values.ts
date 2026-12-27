/** Conversion between what users type, what the API returns and what is stored. */
import type { FieldDef } from '../../shared/types.ts';
import { kindOf } from '../../shared/filter.ts';
import { isDate, zonedToUtc } from '../../shared/dates.ts';
import { db, json, type Row } from '../db/index.ts';
import { getField, getModule, hasModule, table } from '../meta/service.ts';
import { canRecord, fieldAccess, usersById, type Ctx } from './access.ts';
import { decrypt, encrypt, isEncrypted } from '../security/crypto.ts';

/** Database row → API object. Removes fields the user may not see. */
export function hydrate(module: string, row: Row, ctx?: Ctx): any {
  const out: any = { ...row };
  for (const fd of getModule(module).fields) {
    if (fd.type === 'related') {
      if ('related_id' in out) { out.related = out.related_id ? { module: out.related_module, id: out.related_id } : null; delete out.related_id; delete out.related_module; }
      if (ctx && fieldAccess(ctx, module, fd.key) === 'hidden') delete out.related;
      continue;
    }
    if (!(fd.key in out)) continue;
    if (ctx && fieldAccess(ctx, module, fd.key) === 'hidden') { delete out[fd.key]; continue; }
    const v = out[fd.key];
    if (v === null) { if (fd.type === 'boolean') out[fd.key] = false; continue; }
    if (fd.type === 'boolean' || (fd.type === 'formula' && fd.options.result === 'boolean')) out[fd.key] = !!v;
    else if (fd.type === 'multipicklist' || fd.type === 'subform' || fd.type === 'file') out[fd.key] = json(v, []);
    else if (fd.encrypted && isEncrypted(v)) { try { out[fd.key] = decrypt(v); } catch { out[fd.key] = '••••••'; } }
  }
  if ('locked' in out) out.locked = !!out.locked;
  if ('converted' in out) out.converted = json(out.converted, null);
  return out;
}

/** API object → columns. */
export function dehydrate(module: string, values: any): Row {
  const row: Row = {};
  for (const [k, v] of Object.entries(values)) {
    const fd = getField(module, k);
    if (!fd) { row[k] = v; continue; }
    if (fd.type === 'related') { row.related_module = (v as any)?.module ?? null; row.related_id = (v as any)?.id ?? null; } else if (v === null || v === undefined || v === '') row[k] = null;
    else if (fd.type === 'multipicklist' || fd.type === 'subform' || fd.type === 'file') row[k] = (v as any[]).length ? JSON.stringify(v) : null;
    else if (typeof v === 'boolean') row[k] = v ? 1 : 0;
    else if (fd.encrypted) row[k] = encrypt(String(v));
    else row[k] = v as any;
  }
  return row;
}

export class ValueError extends Error {}
const fail = (m: string): never => { throw new ValueError(m); };
const EMAIL = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\.]+(\.[^\s@<>(),;:"[\]\\.]+)+$/;
export const isEmail = (s: string) => s.length <= 254 && EMAIL.test(s);
// eslint-disable-next-line no-control-regex
const clean = (s: any) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

/** Validate and normalise one value. Throws ValueError with a message meant for people. */
export function parseValue(ctx: Ctx, fd: FieldDef, v: any, old: any = null, loose = false): any {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return fd.type === 'boolean' ? false : null;
  const o = fd.options;
  switch (fd.type) {
    case 'text': case 'textarea': case 'richtext': {
      if (typeof v === 'object') fail('Enter text');
      const s = fd.type === 'text' ? clean(v).replace(/\s*[\r\n]+\s*/g, ' ').trim() : clean(v).replace(/\r\n?/g, '\n').trimEnd();
      const max = o.maxLength ?? (fd.type === 'text' ? 255 : 65000);
      if (s.length > max) fail(`Use at most ${max.toLocaleString('en-US')} characters`);
      return s || null;
    }
    case 'email': { const s = clean(v).trim().toLowerCase(); return isEmail(s) ? s : fail('Enter a valid email address'); }
    case 'phone': { const s = clean(v).trim(); return /^[+()\d\s\-./x#*,ext]{3,40}$/i.test(s) && /\d{2,}/.test(s) ? s : fail('Enter a valid phone number'); }
    case 'url': {
      let s = clean(v).trim();
      if (!/^[a-z][a-z0-9+.-]*:/i.test(s) || /^[^/]+:\d+/.test(s)) s = 'https://' + s;
      try { const u = new URL(s); if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !/\.|^localhost$/.test(u.hostname) || s.length > 2000) throw 0; return s; } catch { return fail('Enter a valid web address'); }
    }
    case 'number': case 'decimal': case 'currency': case 'percent': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[\s,]/g, ''));
      if (!Number.isFinite(n) || Math.abs(n) > 1e15) fail('Enter a number');
      if (fd.type === 'number' && !Number.isInteger(n)) fail('Enter a whole number');
      if (o.min !== undefined && n < o.min) fail(`Must be at least ${o.min}`);
      if (o.max !== undefined && n > o.max) fail(`Must be at most ${o.max}`);
      return fd.type === 'number' ? n : Math.round(n * 1e6) / 1e6;
    }
    case 'date': { const s = String(v).slice(0, 10); return isDate(s) ? s : fail('Choose a valid date'); }
    case 'datetime': {
      const s = String(v);
      if (/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?)?$/.test(s)) { if (!isDate(s.slice(0, 10))) fail('Choose a valid date and time'); return zonedToUtc(s.slice(0, 10), s.slice(11, 16) || '00:00', ctx.tz); }
      const d = new Date(s);
      return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1900 || d.getUTCFullYear() > 9999 ? fail('Choose a valid date and time') : d.toISOString();
    }
    case 'boolean': return v === true || v === 1 || /^(true|1|yes|y|on|x)$/i.test(String(v));
    case 'picklist': {
      const s = String(v);
      const hit = o.options?.find((x) => x.value === s) ?? o.options?.find((x) => x.value.toLowerCase() === s.trim().toLowerCase());
      return hit ? hit.value : s === old || loose ? s : fail(`“${s.slice(0, 60)}” is not one of the options`);
    }
    case 'multipicklist': {
      const vals = (Array.isArray(v) ? v : String(v).split(/[;,]/)).map((x) => String(x).trim()).filter(Boolean);
      return [...new Set(vals.map((s) => o.options?.find((x) => x.value.toLowerCase() === s.toLowerCase())?.value ?? (Array.isArray(old) && old.includes(s) ? s : fail(`“${s.slice(0, 60)}” is not one of the options`))))];
    }
    case 'lookup': {
      const id = Number(typeof v === 'object' ? v.id : v);
      if (id === old) return id;
      if (o.module === '_territories') return db.get('SELECT 1 FROM territories WHERE id = ?', [id]) ? id : fail('That territory does not exist');
      const ok = Number.isInteger(id) && hasModule(o.module!) && (ctx.system ? db.get(`SELECT 1 FROM ${table(o.module!)} WHERE id = ? AND deleted_at IS NULL`, [id]) : canRecord(ctx, o.module!, id));
      return ok ? id : fail(`Choose an existing ${hasModule(o.module!) ? getModule(o.module!).label.toLowerCase() : 'record'}`);
    }
    case 'user': {
      const id = v === 'me' ? ctx.user.id : Number(typeof v === 'object' ? v.id : v);
      const u = usersById().get(id);
      return u && (u.active || id === old) ? id : fail('Choose an active user');
    }
    case 'related': {
      const id = Number(v.id), module = String(v.module ?? '');
      if (old && old.id === id && old.module === module) return { module, id };
      const ok = Number.isInteger(id) && hasModule(module) && (ctx.system ? db.get(`SELECT 1 FROM ${table(module)} WHERE id = ? AND deleted_at IS NULL`, [id]) : canRecord(ctx, module, id));
      return ok ? { module, id } : fail('Choose an existing record');
    }
    case 'file': {
      const ids = (Array.isArray(v) ? v : [v]).map((x) => Number(typeof x === 'object' ? x.id : x));
      if (ids.length > 20) fail('Attach at most 20 files');
      const had = new Set((Array.isArray(old) ? old : []).map((x: any) => x.id));
      return ids.map((id) => { const f = db.get('SELECT id, name, size, user_id FROM files WHERE id = ?', [id]); return f && (had.has(id) || ctx.system || f.user_id === ctx.user.id) ? { id: f.id, name: f.name, size: f.size } : fail('Upload the file again'); });
    }
    case 'subform': {
      if (!Array.isArray(v)) fail('Invalid rows');
      if (v.length > 200) fail('Add at most 200 rows');
      return v.map((r: any, i: number) => {
        const row: any = {};
        for (const c of o.columns ?? []) {
          const x = r?.[c.key];
          if (x === undefined || x === null || x === '') { row[c.key] = null; continue; }
          if (c.type === 'number' || c.type === 'currency') { const n = Number(x); if (!Number.isFinite(n)) fail(`Row ${i + 1}: ${c.label} must be a number`); row[c.key] = n; } else if (c.type === 'boolean') row[c.key] = !!x;
          else if (c.type === 'date') { if (!isDate(String(x))) fail(`Row ${i + 1}: ${c.label} must be a date`); row[c.key] = x; } else if (c.type === 'picklist') { if (!c.options?.includes(String(x))) fail(`Row ${i + 1}: choose a listed ${c.label.toLowerCase()}`); row[c.key] = String(x); } else row[c.key] = clean(x).slice(0, 1000);
        }
        return row;
      });
    }
    default: return kindOf(fd.type) === 'number' ? Number(v) : v;
  }
}

/** Human-readable value for notes, exports, emails and change history. */
export function displayValue(fd: FieldDef, v: any, refs?: Record<string, string>): string {
  if (v === null || v === undefined || v === '') return '';
  if (fd.type === 'lookup') return refs?.[fd.key] ?? (v ? String(db.value(`SELECT name FROM ${table(fd.options.module!)} WHERE id = ?`, [v]) ?? '') : '');
  if (fd.type === 'user') return usersById().get(Number(v))?.name ?? 'Former user';
  if (fd.type === 'related') return v.name ?? (hasModule(v.module) ? String(db.value(`SELECT name FROM ${table(v.module)} WHERE id = ?`, [v.id]) ?? '') : '');
  if (fd.type === 'boolean' || (fd.type === 'formula' && fd.options.result === 'boolean')) return v ? 'Yes' : 'No';
  if (fd.type === 'multipicklist') return (Array.isArray(v) ? v : json<string[]>(v, [])).join('; ');
  if (fd.type === 'file') return (v as any[]).map((x) => x.name).join('; ');
  if (fd.type === 'subform') return `${(v as any[]).length} rows`;
  return String(v);
}

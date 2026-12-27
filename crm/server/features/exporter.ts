/** CSV and Excel export, streamed in pages so large lists do not exhaust memory. */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import writeXlsx from 'write-excel-file/node';
import { kindOf } from '../../shared/filter.ts';
import { dateIn, timeIn } from '../../shared/dates.ts';
import { config } from '../config.ts';
import { getModule } from '../meta/service.ts';
import { fieldAccess, type Ctx } from '../core/access.ts';
import { bad } from '../core/errors.ts';
import { column, listRecords, type ListQuery } from '../core/query.ts';
import { displayValue } from '../core/values.ts';
import type { FieldDef } from '../../shared/types.ts';
import type { ListResult, SummaryResult } from './reports.ts';

/** Prefix cells a spreadsheet would run as a formula (CSV injection). */
export function csvCell(v: any): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const line = (cells: any[]) => cells.map(csvCell).join(',') + '\r\n';

function cell(ctx: Ctx, fd: FieldDef, key: string, r: any): string | number | boolean | null {
  const v = r[key];
  if (v === null || v === undefined || v === '') return null;
  const kind = kindOf(fd.type, fd.options.result);
  if (kind === 'number') return Number(v);
  if (kind === 'datetime') return `${dateIn(v, ctx.tz)} ${timeIn(v, ctx.tz)}`;
  if (fd.type === 'lookup' || fd.type === 'user') return r._refs?.[key] ?? '';
  return displayValue(fd, v, r._refs);
}

export const tempName = (ext: string) => path.join(config.tmpDir, `${crypto.randomUUID()}.${ext}`);
const XLSX_MAX = 100000;

export async function exportRecords(ctx: Ctx, module: string, query: ListQuery, format: 'csv' | 'xlsx', columns?: string[]): Promise<{ file: string; count: number }> {
  const m = getModule(module);
  const keys = columns?.length ? columns : ['id', ...m.fields.filter((x) => x.type !== 'subform' && fieldAccess(ctx, module, x.key) !== 'hidden').map((x) => x.key), 'tags'];
  const cols = keys.map((k) => (k === 'id' ? { k, label: 'Record ID', fd: null } : k === 'tags' ? { k, label: 'Tags', fd: null } : { k, label: column(ctx, module, k).field.label, fd: column(ctx, module, k).field }));
  const file = tempName(format);
  const out = format === 'csv' ? fs.openSync(file, 'w', 0o600) : null;
  const sheet: any[][] = [];
  if (out) fs.writeSync(out, '\uFEFF' + line(cols.map((c) => c.label))); else sheet.push(cols.map((c) => ({ value: c.label, fontWeight: 'bold' })));
  let count = 0;
  try {
    for (let page = 1; ; page++) {
      const { rows, hasMore } = await listRecords(ctx, module, { ...query, page, pageSize: 500, columns: keys.filter((k) => k !== 'id'), sort: query.sort?.length ? query.sort : [{ field: 'created_at', dir: 'asc' }] });
      for (const r of rows) {
        const vals = cols.map((c) => (c.k === 'id' ? r.id : c.k === 'tags' ? (r.tags ?? []).map((t: any) => t.name).join('; ') : cell(ctx, c.fd!, c.k, r)));
        if (out) fs.writeSync(out, line(vals)); else sheet.push(vals.map((v) => xl(v)));
      }
      count += rows.length;
      if (!out && count > XLSX_MAX) throw bad(`Excel files can hold up to ${XLSX_MAX.toLocaleString('en-US')} rows here. Choose CSV for larger exports.`);
      if (!hasMore) break;
    }
  } finally { if (out) fs.closeSync(out); }
  if (!out) await writeXlsx(sheet as any, { stickyRowsCount: 1, columns: cols.map(() => ({ width: 20 })) } as any).toFile(file);
  return { file, count };
}
const xl = (v: any) => (v === null || v === '' ? null : typeof v === 'number' ? { value: v, type: Number } : { value: String(v).slice(0, 32000), type: String });

/** A report as a flat table. */
export function reportTable(ctx: Ctx, r: ListResult | SummaryResult): any[][] {
  if (r.type === 'list') return [r.columns.map((c) => c.label), ...r.rows.map((x) => r.columns.map((c) => cell(ctx, c.field, c.key, x)))];
  const groups = r.columns.filter((c) => c.kind === 'group'), metrics = r.columns.filter((c) => c.kind === 'metric');
  if (r.pivots.length) {
    const head = [...groups.map((g) => g.label), ...r.pivots.flatMap((p) => metrics.map((m) => (metrics.length > 1 ? `${p.label} – ${m.label}` : p.label))), ...metrics.map((m) => (metrics.length > 1 ? `Total – ${m.label}` : 'Total'))];
    return [head, ...r.rows.map((x) => [...x.labels, ...r.pivots.flatMap((p) => metrics.map((_, i) => x.pivot?.[p.key]?.[i] ?? null)), ...x.values])];
  }
  return [[...groups.map((g) => g.label), ...metrics.map((m) => m.label)], ...r.rows.map((x) => [...x.labels, ...x.values]), [...groups.map((_, i) => (i ? null : 'Total')), ...r.totals]];
}
export async function tableFile(rows: any[][], format: 'csv' | 'xlsx'): Promise<string> {
  const file = tempName(format);
  if (format === 'csv') fs.writeFileSync(file, '\uFEFF' + rows.map(line).join(''), { mode: 0o600 });
  else await writeXlsx(rows.map((r, i) => r.map((v) => (i ? xl(v) : { value: String(v ?? ''), fontWeight: 'bold' }))) as any, { stickyRowsCount: 1, columns: rows[0].map(() => ({ width: 22 })) } as any).toFile(file);
  return file;
}

import { Download, Paperclip } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { dateIn, timeIn } from '../../../shared/dates.ts';
import type { FieldDef } from '../../../shared/types.ts';
import { useApp, type App } from '../lib/app.tsx';
import { Avatar, size, Tag } from '../ui/kit.tsx';

export const STATUS_COLOR: Record<string, string> = { High: 'red', Highest: 'red', Urgent: 'red', Normal: 'gray', Low: 'gray' };
export const optionColor = (app: App, f: FieldDef, v: any): string | undefined => (f.module === 'deals' && f.key === 'stage' ? app.pipelines.flatMap((p) => p.stages).find((s) => s.name === v)?.color : f.options.options?.find((o) => o.value === v)?.color);
/** ISO time → what a date-and-time box expects, in the user's own time zone. */
export const toLocal = (v: any, tz: string) => (v ? (/Z$|[+-]\d\d:\d\d$/.test(v) ? `${dateIn(v, tz)}T${timeIn(v, tz)}` : String(v).slice(0, 16)) : '');
export const fromPath = (app: App, module: string, path: string): FieldDef | undefined => { const [a, b] = path.split('.'); const f = app.field(module, a); return b ? app.field(f?.options.module ?? '', b) : f; };
export const pathLabel = (app: App, module: string, path: string): string => { if (path === 'tags') return 'Tags'; const [a, b] = path.split('.'); const f = app.field(module, a); return b ? `${f?.label ?? a}: ${app.field(f?.options.module ?? '', b)?.label ?? b}` : f?.label ?? path; };
export const isNum = (f?: FieldDef) => !!f && (['number', 'decimal', 'currency', 'percent', 'rollup'].includes(f.type) || (f.type === 'formula' && ['number', 'currency', 'percent', undefined].includes(f.options.result as any)));
export const safeUrl = (v: string) => { const u = /^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`; return /^https?:/i.test(u) ? u : undefined; };

/** One value, shown the way its type deserves. `plain` leaves out links (inside clickable rows). */
export function Value({ f, rec, value, plain, path, long }: { f: FieldDef; rec: any; value?: any; plain?: boolean; path?: string; long?: boolean }): ReactNode {
  const app = useApp(), key = path ?? f.key, v = value !== undefined ? value : rec?.[key];
  if (f.type === 'boolean' || (f.type === 'formula' && f.options.result === 'boolean')) return v ? 'Yes' : <span className="faint">No</span>;
  if (f.key === 'related' || f.type === 'related') return rec?.related ? (plain ? rec.related.name : <Link href={`/m/${rec.related.module}/${rec.related.id}`}>{rec.related.name || 'Open'}</Link>) : null;
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return null;
  switch (f.type) {
    case 'lookup': { const name = rec?._refs?.[key] ?? '…'; return plain || !app.mod(f.options.module!) ? name : <Link href={`/m/${f.options.module}/${v}`} onClick={(e) => e.stopPropagation()}>{name}</Link>; }
    case 'user': { const name = rec?._refs?.[key] ?? app.person(v); return <span className="row g6"><Avatar name={name || '?'} size="s" /><span className="clip">{name}</span></span>; }
    case 'picklist': { const c = optionColor(app, f, v); return c || f.options.colored !== false ? <Tag color={c}>{v}</Tag> : v; }
    case 'multipicklist': return <span className="row g4 wrap">{v.map((x: string) => <Tag key={x} color={optionColor(app, f, x)}>{x}</Tag>)}</span>;
    case 'email': return plain ? v : <a href={`mailto:${v}`} onClick={(e) => e.stopPropagation()}>{v}</a>;
    case 'phone': return plain ? v : <a href={`tel:${String(v).replace(/[^\d+*#]/g, '')}`} className="num" onClick={(e) => e.stopPropagation()}>{v}</a>;
    case 'url': return plain || !safeUrl(v) ? v : <a href={safeUrl(v)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>{String(v).replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>;
    case 'textarea': return long ? <span className="pre">{v}</span> : String(v).replace(/\s+/g, ' ');
    case 'subform': return long ? <SubTable f={f} rows={v} /> : `${v.length} ${v.length === 1 ? 'row' : 'rows'}`;
    case 'file': return long ? <span className="col g4">{v.map((x: any) => <a key={x.id} href={`/api/records/${f.module}/${rec.id}/field-file/${f.key}/${x.id}?download=1`} className="row g6"><Download size={13} />{x.name}<span className="faint small">{size(x.size)}</span></a>)}</span> : <span className="row g4"><Paperclip size={13} />{v.length}</span>;
    default: return <span className={isNum(f) ? 'num' : undefined}>{app.fmt.field(f, v, rec?.currency)}</span>;
  }
}
function SubTable({ f, rows }: { f: FieldDef; rows: any[] }) {
  const { fmt } = useApp(), cols = f.options.columns ?? [];
  return <div className="tbl-wrap"><table className="tbl tight"><thead><tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c.key} className={['number', 'currency'].includes(c.type) ? 'r' : ''}>{c.type === 'currency' ? fmt.money(r[c.key]) : c.type === 'date' ? fmt.date(r[c.key]) : c.type === 'boolean' ? (r[c.key] ? 'Yes' : 'No') : c.type === 'number' ? fmt.num(r[c.key]) : r[c.key]}</td>)}</tr>)}</tbody></table></div>;
}

/** Merge tags: {{first_name}}, {{account_id.name}}, {{owner.name}}, {{company.name}}, with an optional fallback {{first_name|there}}. */
import { formatField, type FormatOptions } from '../../shared/format.ts';
import { db } from '../db/index.ts';
import { getModule } from '../meta/service.ts';
import { usersById, type Ctx } from './access.ts';
import { fieldAt, getter } from './records.ts';
import { getSetting, org } from './settings.ts';
import { displayValue } from './values.ts';

export const escapeHtml = (s: any) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const formatOptions = (tz = org().timezone): FormatOptions => ({ locale: org().locale, currency: org().currency, tz, dateFormat: org().dateFormat });

/** Values the company defines itself in Settings → Company, used as {{our.key}}. */
export const ownValues = (): { key: string; label: string; value: string }[] => getSetting<any>('values', null)?.list ?? [];

export function resolveTag(path: string, module: string, rec: any, userId?: number): string {
  const f = formatOptions();
  const [head, tail] = path.split('.');
  // A lead's own “company” field wins over ours; {{company.name}} is always us.
  if (head === 'company' && (tail || !rec || !fieldAt(module, 'company'))) { const o = org() as any; return String({ name: o.company, address: o.address, phone: o.phone, email: o.email, website: o.website }[tail ?? 'name'] ?? ''); }
  if (head === 'our') return ownValues().find((v) => v.key === tail)?.value ?? '';
  if (head === 'owner' || head === 'user') {
    const id = head === 'owner' ? rec?.owner_id : userId ?? rec?.owner_id;
    const u = id ? db.get('SELECT name, email, phone, title, signature FROM users WHERE id = ?', [id]) : null;
    return u ? String(u[tail ?? 'name'] ?? '') : '';
  }
  if (path === 'today') return formatField({ type: 'date', options: {} }, new Date().toISOString().slice(0, 10), f);
  if (!rec) return '';
  if (path === 'id') return String(rec.id);
  let p = path;
  let fd = fieldAt(module, p);
  if (!fd) { // allow the label people see on screen
    const byLabel = getModule(module).fields.find((x) => x.label.toLowerCase() === head.toLowerCase());
    if (!byLabel) return '';
    p = byLabel.key + (tail ? '.' + tail : '');
    fd = fieldAt(module, p);
    if (!fd) return '';
  }
  const v = getter(module, rec)(p);
  if (v === null || v === undefined || v === '') return '';
  if (['lookup', 'user', 'related', 'file', 'subform'].includes(fd.type)) return fd.type === 'related' ? displayValue(fd, rec.related) : displayValue(fd, v);
  return formatField(fd, v, f, rec.currency);
}

export function merge(text: string, module: string, rec: any, o: { html?: boolean; userId?: number; extra?: Record<string, string> } = {}): string {
  return String(text ?? '').replace(/\{\{\s*([^{}|]{1,80}?)\s*(?:\|([^{}]{0,80}))?\}\}/g, (_, path: string, fallback?: string) => {
    if (o.extra && path in o.extra) return o.extra[path];
    const v = resolveTag(path, module, rec, o.userId) || fallback?.trim() || '';
    if (path.endsWith('.signature')) return v;
    return o.html ? escapeHtml(v).replace(/\n/g, '<br>') : v;
  });
}

export const link = (base: string, module: string, id: number) => `${base}/${module}/${id}`;
export function ownerEmail(ctx: Ctx, id: number): string | null { return usersById().get(id)?.email ?? ctx.user.email; }

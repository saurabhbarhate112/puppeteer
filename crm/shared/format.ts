/** Display formatting shared by screens, emails and PDFs. */
import { dateIn, timeIn } from './dates.ts';
import type { FieldDef } from './types.ts';

export interface FormatOptions { locale: string; currency: string; tz: string; dateFormat: 'dmy' | 'mdy' | 'ymd' }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const nf = new Map<string, Intl.NumberFormat>();
function numberFormat(locale: string, o: Intl.NumberFormatOptions): Intl.NumberFormat {
  const k = locale + JSON.stringify(o);
  let f = nf.get(k);
  if (!f) { try { f = new Intl.NumberFormat(locale, o); } catch { f = new Intl.NumberFormat('en-US', { ...o, currency: o.style === 'currency' ? 'USD' : undefined }); } nf.set(k, f); }
  return f;
}
export function money(v: number | null | undefined, currency: string, f: Pick<FormatOptions, 'locale'>, compact = false): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '';
  const n = Number(v);
  const whole = Number.isInteger(n) || Math.abs(n) >= 100000;
  return numberFormat(f.locale, { style: 'currency', currency: currency || 'USD', currencyDisplay: 'narrowSymbol', ...(compact && Math.abs(n) >= 10000 ? { notation: 'compact', maximumFractionDigits: 1 } : { minimumFractionDigits: whole ? 0 : undefined, maximumFractionDigits: whole ? 0 : undefined }) }).format(n);
}
export function exactMoney(v: number | null | undefined, currency: string, f: Pick<FormatOptions, 'locale'>): string {
  return numberFormat(f.locale, { style: 'currency', currency: currency || 'USD', currencyDisplay: 'narrowSymbol' }).format(Number(v) || 0);
}
export const number = (v: any, f: Pick<FormatOptions, 'locale'>, digits = 2) => (v === null || v === undefined || v === '' ? '' : numberFormat(f.locale, { maximumFractionDigits: digits }).format(Number(v)));
export function date(v: string | null | undefined, f: Pick<FormatOptions, 'dateFormat'>): string {
  if (!v) return '';
  const [y, m, d] = v.slice(0, 10).split('-').map(Number);
  const mon = MONTHS[m - 1] ?? '';
  return f.dateFormat === 'mdy' ? `${mon} ${d}, ${y}` : f.dateFormat === 'ymd' ? v.slice(0, 10) : `${d} ${mon} ${y}`;
}
export const time = (v: string, f: Pick<FormatOptions, 'tz' | 'locale'>) => {
  const t = timeIn(v, f.tz);
  if (!/^en-(US|IN|AU|CA|NZ|PH)$/.test(f.locale)) return t;
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
export const dateTime = (v: string | null | undefined, f: FormatOptions) => (v ? `${date(dateIn(v, f.tz), f)}, ${time(v, f)}` : '');

export function formatField(fd: Pick<FieldDef, 'type' | 'options'>, v: any, f: FormatOptions, currency?: string): string {
  if (v === null || v === undefined || v === '') return '';
  const type = fd.type === 'formula' ? fd.options.result ?? 'number' : fd.type;
  switch (type) {
    case 'currency': return money(Number(v), currency || f.currency, f);
    case 'percent': return `${number(v, f)}%`;
    case 'number': case 'decimal': case 'rollup': return number(v, f, 4);
    case 'date': return date(v, f);
    case 'datetime': return dateTime(v, f);
    case 'boolean': return v ? 'Yes' : 'No';
    case 'multipicklist': return Array.isArray(v) ? v.join(', ') : String(v);
    default: return typeof v === 'object' ? '' : String(v);
  }
}

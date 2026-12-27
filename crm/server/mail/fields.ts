/** Reads “Name: value” lines out of an email, as website forms and order systems send them, and turns them into fields. */
import type { FieldDef } from '../../shared/types.ts';
import type { Ctx } from '../core/access.ts';
import { AppError } from '../core/errors.ts';
import { convertCell, defaultDateOrder } from '../features/importer.ts';
import { getModule } from '../meta/service.ts';

const TYPES = new Set(['text', 'textarea', 'email', 'phone', 'url', 'number', 'decimal', 'currency', 'percent', 'date', 'boolean', 'picklist', 'multipicklist']);
const ALSO: Record<string, string> = {
  'e-mail': 'email', mail: 'email', 'email address': 'email', 'your email': 'email', tel: 'phone', telephone: 'phone', 'phone number': 'phone', 'your phone': 'phone', cell: 'mobile', 'mobile number': 'mobile',
  organisation: 'company', organization: 'company', business: 'company', 'company name': 'company', firstname: 'first_name', forename: 'first_name', lastname: 'last_name', surname: 'last_name', message: 'description', comments: 'description', comment: 'description', enquiry: 'description', inquiry: 'description', 'your message': 'description', web: 'website', zip: 'zip', postcode: 'zip', 'postal code': 'zip', town: 'city', position: 'title', 'job title': 'title',
};
export function fieldsFromText(ctx: Ctx, module: string, text: string): Record<string, any> | null {
  const m = getModule(module), out: Record<string, any> = {}, usable = m.fields.filter((f) => TYPES.has(f.type) && !f.readonly && !f.encrypted && f.key !== 'name');
  const find = (label: string): FieldDef | undefined => { const l = label.toLowerCase().replace(/\s+/g, ' ').trim(); return usable.find((f) => f.label.toLowerCase() === l || f.key === l.replace(/ /g, '_')) ?? usable.find((f) => f.key === ALSO[l]); };
  let n = 0, long: string | null = null;
  for (const line of text.slice(0, 20000).split(/\r?\n/).slice(0, 200)) {
    const x = /^[\s>*•-]*([\p{L}][\p{L}\p{N} _/-]{1,39}?)\*?\s*[:=]\s*(.*)$/u.exec(line), label = x?.[1] ?? '', value = (x?.[2] ?? '').replace(/^\*+|\*+$/g, '').trim();
    if (x && m.features.person && /^(full |your |contact )?name$/i.test(label) && value) { const i = value.lastIndexOf(' '); out.first_name ??= i > 0 ? value.slice(0, i) : null; out.last_name ??= value.slice(i + 1); n++; long = null; continue; }
    const f = x ? find(label) : undefined;
    if (!f) { if (long && line.trim() && !/^--\s*$/.test(line)) out[long] = `${out[long] ? out[long] + '\n' : ''}${line.trim()}`.slice(0, 5000); else if (/^--\s*$/.test(line)) break; continue; }
    long = f.type === 'textarea' ? f.key : null;
    if (f.key in out) continue;
    if (long) { out[f.key] = value; n++; continue; } // the text may go on over the next lines
    if (!value) continue;
    try { const v = convertCell(ctx, f, value, { dateOrder: defaultDateOrder() } as any, new Map()); if (v !== undefined) { out[f.key] = f.type === 'email' ? String(v).toLowerCase() : v; n++; } } catch (e) { if (!(e instanceof AppError)) throw e; }
  }
  // One such line can happen in any letter. Two or more is a form.
  return n >= 2 && (module !== 'leads' || out.last_name || out.email) ? out : null;
}

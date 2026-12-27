import type { App } from '../lib/app.tsx';
import type { MenuItem } from '../ui/kit.tsx';

/** Placeholders that are filled in when a message is sent: the record's own fields, its links, you and the company. */
export function mergeItems(app: App, module?: string | null): MenuItem[] {
  const m = module ? app.mod(module) : undefined, out: MenuItem[] = [], tag = (label: string, t: string): MenuItem => ({ label, hint: `{{${t}}}` });
  const skip = (t: string) => ['subform', 'file', 'related', 'textarea'].includes(t);
  if (m) {
    out.push({ head: m.label });
    for (const f of m.fields.filter((x) => !skip(x.type) && x.type !== 'lookup' && !x.encrypted).slice(0, 28)) out.push(tag(f.label, f.key));
    for (const f of m.fields.filter((x) => x.type === 'lookup')) { const t = app.mod(f.options.module!); if (!t) continue; out.push({ head: f.label }, tag('Name', `${f.key}.name`)); for (const k of ['first_name', 'last_name', 'email', 'phone']) { const x = app.field(t.key, k); if (x) out.push(tag(x.label, `${f.key}.${k}`)); } }
    if (['quotes', 'sales_orders', 'invoices'].includes(m.key)) out.push({ head: 'Document' }, tag('Link to view online', 'document_link'));
    out.push({ head: 'Owner' }, tag('Owner name', 'owner.name'), tag('Owner email', 'owner.email'));
  } else out.push({ head: 'Person' }, tag('First name', 'first_name|there'), tag('Last name', 'last_name'), tag('Email', 'email'));
  out.push({ head: 'You and your company' }, tag('Your name', 'user.name'), tag('Company', 'company.name'), ...(app.ownValues ?? []).map((v) => tag(v.label, `our.${v.key}`)));
  return out;
}

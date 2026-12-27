/** Links that let a customer open a quote, order or invoice without signing in. */
import { db, now } from '../db/index.ts';
import type { Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad } from '../core/errors.ts';
import { baseUrl } from '../core/settings.ts';
import { token } from '../security/crypto.ts';

export const SHAREABLE = ['quotes', 'sales_orders', 'invoices'];
export function shareLink(ctx: Pick<Ctx, 'user' | 'ip'> | null, module: string, id: number): string {
  if (!SHAREABLE.includes(module)) throw bad('Only quotes, orders and invoices can be shared');
  let t = db.value<string>('SELECT token FROM public_links WHERE record_id = ?', [id]);
  if (!t) { t = token(18); db.insert('public_links', { token: t, module, record_id: id, created_at: now() }); audit(ctx, 'link.create', { module, recordId: id }); }
  return `${baseUrl()}/q/${t}`;
}

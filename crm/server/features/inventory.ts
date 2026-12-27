/** Quotes → orders → invoices → payments, price books and stock. */
import { addDays, today } from '../../shared/dates.ts';
import { round2, type LineItem } from '../../shared/money.ts';
import { db, now } from '../db/index.ts';
import { getField, getModule, table } from '../meta/service.ts';
import { need, needRecord, systemCtx, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, notFound } from '../core/errors.ts';
import { hooks } from '../core/hooks.ts';
import { notify } from '../core/notify.ts';
import { createRecord, lineItems, load, updateRecord } from '../core/records.ts';
import { org } from '../core/settings.ts';

/** Price for a quantity: the price book's best matching tier, otherwise the list price. */
export function priceFor(productId: number, qty: number, priceBookId?: number | null): { unit_price: number; tax_rate: number; name: string; description: string; from: 'book' | 'list' } {
  const p = load('products', productId);
  if (!p) throw notFound('That product no longer exists');
  const base = { tax_rate: Number(p.tax_rate) || 0, name: p.name, description: p.description ?? '' };
  if (priceBookId && load('price_books', priceBookId)?.active) {
    const e = db.get('SELECT price, discount FROM price_entries WHERE price_book_id = ? AND product_id = ? AND min_qty <= ? ORDER BY min_qty DESC LIMIT 1', [priceBookId, productId, qty]);
    if (e) return { ...base, unit_price: e.price ?? round2((Number(p.unit_price) || 0) * (1 - (e.discount ?? 0) / 100)), from: 'book' };
  }
  return { ...base, unit_price: Number(p.unit_price) || 0, from: 'list' };
}

const NEXT: Record<string, string[]> = { deals: ['quotes', 'invoices'], quotes: ['sales_orders', 'invoices'], sales_orders: ['invoices', 'purchase_orders'], invoices: [], purchase_orders: [] };
const COPY = ['name', 'account_id', 'contact_id', 'deal_id', 'price_book_id', 'discount', 'discount_type', 'shipping', 'adjustment', 'terms', 'description', ...['billing', 'shipping'].flatMap((p) => ['street', 'city', 'state', 'zip', 'country'].map((x) => `${p}_${x}`))];

/** Create the next document in the chain, copying customer details and rows. */
export function convertDocument(ctx: Ctx, from: string, id: number, to: string, extra: any = {}): number {
  if (!NEXT[from]?.includes(to)) throw bad('That conversion is not available');
  needRecord(ctx, from, id);
  need(ctx, to, 'create');
  const r = load(from, id)!;
  const v: any = {};
  for (const k of COPY) if (getField(to, k) && r[k] !== undefined && r[k] !== null) v[k] = r[k];
  if (from === 'deals') {
    v.deal_id = id;
    const a = r.account_id ? load('accounts', r.account_id) : null;
    if (a) for (const k of COPY) if (k.startsWith('billing_') || k.startsWith('shipping_')) v[k] = a[k];
    delete v.description;
  }
  if (from === 'quotes' && getField(to, 'quote_id')) v.quote_id = id;
  if (from === 'sales_orders' && to === 'invoices') v.sales_order_id = id;
  if (to === 'purchase_orders') { delete v.terms; v.order_date = today(ctx.tz); }
  if (to === 'invoices') { v.invoice_date = today(ctx.tz); v.due_date = addDays(v.invoice_date, 30); }
  if (to === 'quotes') { v.valid_until = addDays(today(ctx.tz), 30); if (org().terms) v.terms = org().terms; }
  v.owner_id = r.owner_id;
  let items: LineItem[] = from === 'deals' ? [] : lineItems(id);
  if (to === 'purchase_orders') items = items.map((l) => ({ ...l, unit_price: l.product_id ? Number(load('products', l.product_id)?.cost_price) || 0 : 0, discount: 0 }));
  const nid = createRecord(ctx, to, { ...v, ...extra, currency: r.currency }, { lineItems: items, loose: true });
  if (from === 'quotes' && r.status !== 'Accepted') updateRecord(ctx, 'quotes', id, { status: 'Accepted' }, { transition: true });
  audit(ctx, 'record.convert', { module: from, recordId: id, name: r.name, details: { to, id: nid } });
  return nid;
}

export function addPayment(ctx: Ctx, invoiceId: number, d: { amount: number; paid_on: string; method?: string; reference?: string }): void {
  needRecord(ctx, 'invoices', invoiceId, 'edit');
  const inv = load('invoices', invoiceId)!;
  if (inv.status === 'Cancelled') throw bad('This invoice is cancelled');
  if (!(d.amount > 0)) throw bad('Enter the amount received', { amount: 'Must be more than zero' });
  if (round2(d.amount) > round2(inv.total - (inv.amount_paid ?? 0))) throw bad('That is more than the balance due', { amount: 'More than the balance due' });
  db.tx(() => {
    db.insert('payments', { invoice_id: invoiceId, paid_on: d.paid_on, amount: round2(d.amount), method: d.method ?? '', reference: d.reference ?? '', user_id: ctx.user.id, created_at: now() });
    settle(ctx, invoiceId);
    audit(ctx, 'payment.add', { module: 'invoices', recordId: invoiceId, name: inv.name, details: { amount: d.amount } });
  });
}
export function deletePayment(ctx: Ctx, id: number): void {
  const p = db.get('SELECT * FROM payments WHERE id = ?', [id]);
  if (!p) throw notFound();
  needRecord(ctx, 'invoices', p.invoice_id, 'edit');
  db.tx(() => {
    db.run('DELETE FROM payments WHERE id = ?', [id]);
    settle(ctx, p.invoice_id);
    audit(ctx, 'payment.delete', { module: 'invoices', recordId: p.invoice_id, details: { amount: p.amount } });
  });
}
function settle(ctx: Ctx, id: number): void {
  const inv = load('invoices', id)!;
  const paid = round2(Number(db.value('SELECT COALESCE(SUM(amount), 0) FROM payments WHERE invoice_id = ?', [id])));
  const status = paid >= round2(inv.total) && inv.total > 0 ? 'Paid' : paid > 0 ? 'Part paid' : inv.status === 'Draft' ? 'Draft' : inv.due_date && inv.due_date < today(ctx.tz) ? 'Overdue' : 'Sent';
  updateRecord(systemCtx(ctx.user.id), 'invoices', id, { status }, { raw: { amount_paid: paid }, transition: true });
}

/** Bring stock in line with a document. Safe to call repeatedly: only the difference is booked. */
function syncStock(ctx: Ctx, module: string, id: number, live: boolean): void {
  const sign = getModule(module).features.stock === 'in' ? 1 : -1;
  const want = new Map<number, number>();
  if (live) for (const l of lineItems(id)) if (l.product_id) want.set(l.product_id, (want.get(l.product_id) ?? 0) + sign * l.quantity);
  const have = new Map<number, number>(db.all('SELECT product_id, SUM(qty) AS n FROM stock_moves WHERE record_id = ? GROUP BY product_id', [id]).map((r) => [r.product_id, r.n]));
  for (const pid of new Set([...want.keys(), ...have.keys()])) {
    const d = (want.get(pid) ?? 0) - (have.get(pid) ?? 0);
    if (Math.abs(d) < 1e-9) continue;
    const p = load('products', pid, true);
    if (!p?.track_stock) continue;
    moveStock(ctx, p, d, live ? (sign < 0 ? 'Invoiced' : 'Received') : 'Reversed', module, id);
  }
}
export function moveStock(ctx: Ctx, p: any, qty: number, reason: string, module?: string, recordId?: number): void {
  db.insert('stock_moves', { product_id: p.id, qty, reason, module: module ?? null, record_id: recordId ?? null, user_id: ctx.user.id, at: now() });
  const before = Number(p.qty_in_stock) || 0, after = round2(before + qty);
  db.run('UPDATE m_products SET qty_in_stock = ? WHERE id = ?', [after, p.id]);
  if (p.reorder_level !== null && after <= p.reorder_level && before > p.reorder_level) notify([p.owner_id], 'automation', `${p.name} is running low: ${after} left`, { module: 'products', recordId: p.id });
}
const LIVE: Record<string, (s: string) => boolean> = { invoices: (s) => s !== 'Draft' && s !== 'Cancelled', purchase_orders: (s) => s === 'Received' };

export function registerInventory(): void {
  hooks.afterSave.push((ctx, e) => {
    if (LIVE[e.module]) {
      // Rows are saved before this hook runs, so the document is complete here.
      syncStock(ctx, e.module, e.id, LIVE[e.module](e.rec.status));
      if (e.module === 'invoices' && e.kind === 'update' && e.changed.includes('total') && e.rec.amount_paid > 0) settle(ctx, e.id);
    }
    if (e.module === 'products' && e.changed.includes('qty_in_stock') && e.rec.track_stock) {
      const d = (Number(e.rec.qty_in_stock) || 0) - (Number(e.old?.qty_in_stock) || 0);
      if (d) db.insert('stock_moves', { product_id: e.id, qty: d, reason: e.kind === 'create' ? 'Opening stock' : 'Manual change', user_id: ctx.user.id, at: now() });
    }
  });
  hooks.deleted.push((ctx, module, recs) => { if (LIVE[module]) for (const r of recs) syncStock(ctx, module, r.id, false); });
  hooks.restored.push((ctx, module, recs) => { if (LIVE[module]) for (const r of recs) syncStock(ctx, module, r.id, LIVE[module](r.status)); });
}

/** Nightly: late invoices become Overdue, lapsed quotes become Expired. */
export function ageDocuments(): void {
  const t = today(org().timezone);
  const ctx = systemCtx();
  for (const r of db.all(`SELECT id FROM ${table('invoices')} WHERE deleted_at IS NULL AND status IN ('Sent', 'Part paid') AND due_date < ?`, [t])) updateRecord(ctx, 'invoices', r.id, { status: 'Overdue' }, { transition: true });
  for (const r of db.all(`SELECT id FROM ${table('quotes')} WHERE deleted_at IS NULL AND status IN ('Draft', 'Sent') AND valid_until < ?`, [t])) updateRecord(ctx, 'quotes', r.id, { status: 'Expired' }, { transition: true });
}

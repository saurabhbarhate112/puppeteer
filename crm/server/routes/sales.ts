/** Quotes to cash: prices, conversions, payments, stock, PDFs and customer links. */
import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.ts';
import { getModule } from '../meta/service.ts';
import { canRecord, need, needRecord, userName, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad, notFound } from '../core/errors.ts';
import { load, updateRecord } from '../core/records.ts';
import { addPayment, convertDocument, deletePayment, moveStock, priceFor } from '../features/inventory.ts';
import { documentPdf } from '../features/pdf.ts';
import { shareLink } from '../features/share.ts';
import { id, num, parse, text, z } from '../http.ts';

export default async function sales(api: FastifyInstance): Promise<void> {
  api.get('/price', async (req: any) => { need(req.ctx, 'products', 'read'); return priceFor(num(req.query.product), Math.max(0.0001, Number(req.query.qty) || 1), Number(req.query.book) || null); });
  api.post('/records/:module/:id/convert-to/:to', async (req: any) => ({ id: convertDocument(req.ctx, req.params.module, num(req.params.id), req.params.to), module: req.params.to }));
  /** A quote prepared from a deal, with its company and contact filled in. */
  api.post('/deals/:id/quote', async (req: any) => {
    const did = num(req.params.id);
    needRecord(req.ctx, 'deals', did);
    need(req.ctx, 'quotes', 'create');
    const d = load('deals', did)!, a = d.account_id ? load('accounts', d.account_id) : null;
    return { values: { name: d.name, deal_id: did, account_id: d.account_id, contact_id: d.contact_id, currency: d.currency, ...(a ? Object.fromEntries(Object.entries(a).filter(([k]) => /^(billing|shipping)_/.test(k))) : {}) } };
  });
  api.post('/invoices/:id/payments', async (req: any) => {
    const b = parse(z.object({ amount: z.number().refine((n) => n > 0, 'Enter an amount above zero'), paid_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), method: text(60).default(''), reference: text(120).default('') }), req.body);
    addPayment(req.ctx, num(req.params.id), b);
    return { ok: true };
  });
  api.delete('/payments/:id', async (req: any) => { deletePayment(req.ctx, num(req.params.id)); return { ok: true }; });
  api.get('/records/:module/:id/pdf', async (req: any, reply) => {
    const { module } = req.params, rid = num(req.params.id);
    needRecord(req.ctx, module, rid);
    if (!getModule(module).features.lineItems) throw bad('This record has no document');
    const f = await documentPdf(module, rid);
    return reply.type('application/pdf').header('content-disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${f.name.replace(/[^\w .-]/g, '_')}"`).header('cache-control', 'no-store').send(f.data);
  });
  api.post('/records/:module/:id/link', async (req: any) => { const rid = num(req.params.id); needRecord(req.ctx, req.params.module, rid, 'edit'); return { url: shareLink(req.ctx, req.params.module, rid) }; });
  api.delete('/records/:module/:id/link', async (req: any) => { const rid = num(req.params.id); needRecord(req.ctx, req.params.module, rid, 'edit'); db.run('DELETE FROM public_links WHERE record_id = ?', [rid]); audit(req.ctx, 'link.delete', { module: req.params.module, recordId: rid }); return { ok: true }; });
  api.post('/records/:module/:id/mark-sent', async (req: any) => { updateRecord(req.ctx, req.params.module, num(req.params.id), { status: 'Sent' }); return { ok: true }; });

  /* ---------- stock ---------- */
  api.get('/products/:id/stock', async (req: any) => { const pid = num(req.params.id); needRecord(req.ctx, 'products', pid); return db.all('SELECT * FROM stock_moves WHERE product_id = ? ORDER BY id DESC LIMIT 200', [pid]).map((m) => ({ ...m, by: userName(m.user_id), name: m.record_id && m.module && canRecord(req.ctx, m.module, m.record_id) ? load(m.module, m.record_id)?.number ?? null : null })); });
  api.post('/products/:id/stock', async (req: any) => {
    const ctx: Ctx = req.ctx, pid = num(req.params.id);
    needRecord(ctx, 'products', pid, 'edit');
    const b = parse(z.object({ qty: z.number().refine((n) => n !== 0 && Math.abs(n) < 1e9, 'Enter how many were added or removed'), reason: z.string().trim().min(1).max(200) }), req.body), p = load('products', pid)!;
    if (!p.track_stock) throw bad('Turn on “Track stock” for this product first');
    db.tx(() => { moveStock(ctx, p, b.qty, b.reason); audit(ctx, 'stock.adjust', { module: 'products', recordId: pid, name: p.name, details: { quantity: b.qty, reason: b.reason } }); });
    return { ok: true };
  });

  /* ---------- price books ---------- */
  api.get('/price-books/:id/entries', async (req: any) => { const bid = num(req.params.id); needRecord(req.ctx, 'price_books', bid); return db.all('SELECT e.id, e.product_id, e.min_qty, e.price, e.discount, p.name, p.code, p.unit_price FROM price_entries e JOIN m_products p ON p.id = e.product_id AND p.deleted_at IS NULL WHERE e.price_book_id = ? ORDER BY p.name, e.min_qty', [bid]); });
  api.put('/price-books/:id/entries', async (req: any) => {
    const bid = num(req.params.id);
    needRecord(req.ctx, 'price_books', bid, 'edit');
    const list = parse(z.array(z.object({ product_id: id, min_qty: z.number().min(0.0001).default(1), price: z.number().min(0).nullish(), discount: z.number().min(0).max(100).nullish() })).max(5000), req.body);
    const keys = list.map((e) => `${e.product_id}:${e.min_qty}`);
    if (new Set(keys).size !== keys.length) throw bad('The same product and quantity appears twice');
    if (list.some((e) => (e.price ?? null) === null && (e.discount ?? null) === null)) throw bad('Every line needs a price or a discount');
    db.tx(() => { db.run('DELETE FROM price_entries WHERE price_book_id = ?', [bid]); for (const e of list) db.insert('price_entries', { price_book_id: bid, product_id: e.product_id, min_qty: e.min_qty, price: e.price ?? null, discount: e.discount ?? null }); });
    audit(req.ctx, 'pricebook.save', { module: 'price_books', recordId: bid, details: { lines: list.length } });
    return { ok: true };
  });
  /** Products bought by, or offered to, a customer. */
  api.get('/records/:module/:id/products', async (req: any) => {
    const { module } = req.params, rid = num(req.params.id), col = ({ accounts: 'account_id', contacts: 'contact_id', deals: 'deal_id' } as Record<string, string>)[module];
    needRecord(req.ctx, module, rid);
    if (!col) throw notFound();
    need(req.ctx, 'invoices', 'read');
    return db.all(`SELECT l.product_id AS id, l.product_name AS name, SUM(l.quantity) AS qty, SUM(l.total * i.fx_rate) AS amount, MAX(i.invoice_date) AS last FROM line_items l JOIN m_invoices i ON i.id = l.record_id WHERE i.${col} = ? AND i.deleted_at IS NULL AND i.status NOT IN ('Draft', 'Cancelled') GROUP BY COALESCE(l.product_id, l.product_name) ORDER BY amount DESC LIMIT 50`, [rid]);
  });
}

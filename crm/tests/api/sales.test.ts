/** From lead to cash: conversion, prices, quotes, orders, invoices, payments, stock, currencies, PDFs. */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client, colleague, day, db, finish, rule, scheduler, setup } from '../helper.ts';

let a: Client;
before(async () => { a = await setup(); });
after(finish);
const near = (x: number, y: number, m = '') => assert.ok(Math.abs(x - y) < 0.005, `${m} ${x} ≠ ${y}`);

test('a lead becomes a company, contact and deal, and its history moves along', async () => {
  const id = await a.add('leads', { first_name: 'Lena', last_name: 'Lead', company: 'Lead GmbH', email: 'lena@lead.example', phone: '030 1', industry: 'Energy', source: 'Referral' }, { tags: ['Fair'] });
  await a.post(`/records/leads/${id}/notes`, { body: 'Met at the fair' });
  await a.add('tasks', { name: 'Follow up', related: { module: 'leads', id } });
  await a.get(`/leads/${id}/conversion`);
  const r = await a.post(`/leads/${id}/convert`, { createDeal: true, dealName: 'First deal', amount: 900, closeDate: day(20) });
  assert.ok(r.contactId && r.accountId && r.dealId, JSON.stringify(r));
  const c = await a.get(`/records/contacts/${r.contactId}`);
  assert.equal(c.record.email, 'lena@lead.example'); assert.equal(c.record._refs.account_id, 'Lead GmbH'); assert.deepEqual(c.record.tags.map((t: any) => t.name), ['Fair']);
  assert.ok((await a.get(`/records/contacts/${r.contactId}/timeline`)).items.some((i: any) => i.body === 'Met at the fair'));
  assert.equal((await a.rec('deals', r.dealId)).amount, 900);
  assert.equal((await a.list('leads')).length, 0, 'converted leads leave the list');
  await a.fails(400, 'POST', `/leads/${id}/convert`, {});
  const two = await a.add('leads', { last_name: 'Second', company: 'Lead GmbH', email: 'two@lead.example' });
  const look = await a.get(`/leads/${two}/conversion`);
  assert.ok(look.accounts.some((x: any) => x.id === r.accountId), 'suggests the company that already exists');
  assert.equal((await a.post(`/leads/${two}/convert`, { accountId: r.accountId })).accountId, r.accountId);
});

test('prices come from price books, with quantity breaks', async () => {
  const p = await a.add('products', { name: 'Chair', code: 'CH1', unit_price: 100, tax_rate: 20 });
  const b = await a.add('price_books', { name: 'Dealers', active: true });
  await a.put(`/price-books/${b}/entries`, [{ product_id: p, min_qty: 1, price: 90 }, { product_id: p, min_qty: 10, discount: 25 }]);
  assert.equal((await a.get(`/price?product=${p}&qty=1`)).unit_price, 100);
  assert.equal((await a.get(`/price?product=${p}&qty=5&book=${b}`)).unit_price, 90);
  assert.equal((await a.get(`/price?product=${p}&qty=10&book=${b}`)).unit_price, 75);
  await a.fails(400, 'PUT', `/price-books/${b}/entries`, [{ product_id: p, min_qty: 1, price: 1 }, { product_id: p, min_qty: 1, price: 2 }]);
  assert.equal((await a.get(`/price-books/${b}/entries`)).length, 2);
});

test('quote → order → invoice → payments, with exact totals and stock', async () => {
  const acc = await a.add('accounts', { name: 'Buyer AG', billing_city: 'Berlin' });
  const deal = await a.add('deals', { name: 'Furniture', close_date: day(9), account_id: acc });
  const p = await a.add('products', { name: 'Desk', code: 'D1', unit_price: 333.33, tax_rate: 19, track_stock: true });
  await a.post(`/products/${p}/stock`, { qty: 10, reason: 'Opening stock' });
  const { values } = await a.post(`/deals/${deal}/quote`);
  assert.equal(values.account_id, acc); assert.equal(values.billing_city, 'Berlin');
  const q = await a.add('quotes', { ...values, discount: 10, shipping: 15 }, { lineItems: [{ product_id: p, product_name: 'Desk', quantity: 3, unit_price: 333.33, discount: 5, discount_type: 'percent', tax_rate: 19 }, { product_name: 'Assembly', quantity: 1, unit_price: 50, tax_rate: 0 }] });
  const r = await a.rec('quotes', q);
  const page = await a.get(`/records/quotes/${q}`);
  assert.equal(page.lineItems.length, 2);
  near(r.subtotal, page.lineItems.reduce((n: number, l: any) => n + l.total, 0) - 0, 'subtotal');
  assert.ok(r.total > 1000 && r.total < 1300, `total ${r.total}`);
  assert.ok(r.number);
  const so = await a.post(`/records/quotes/${q}/convert-to/sales_orders`);
  assert.equal((await a.rec('sales_orders', so.id)).total, r.total);
  const inv = await a.post(`/records/sales_orders/${so.id}/convert-to/invoices`);
  let i = await a.rec('invoices', inv.id);
  assert.equal(i.total, r.total); assert.equal(i.balance, r.total);
  await a.post(`/records/invoices/${inv.id}/mark-sent`);
  assert.equal((await a.rec('products', p)).qty_in_stock, 7, 'stock goes out once');
  await a.post(`/invoices/${inv.id}/payments`, { amount: 100, paid_on: day(0), method: 'Cash' });
  i = await a.rec('invoices', inv.id); near(i.balance, r.total - 100); assert.equal(i.status, 'Part paid');
  await a.fails(400, 'POST', `/invoices/${inv.id}/payments`, { amount: -5, paid_on: day(0) });
  await a.post(`/invoices/${inv.id}/payments`, { amount: Math.round((r.total - 100) * 100) / 100, paid_on: day(0) });
  i = await a.rec('invoices', inv.id); assert.equal(i.status, 'Paid'); near(i.balance, 0);
  const pays = (await a.get(`/records/invoices/${inv.id}`)).payments;
  await a.del(`/payments/${pays[0].id}`);
  assert.notEqual((await a.rec('invoices', inv.id)).status, 'Paid');
  assert.equal((await a.get(`/records/accounts/${acc}/products`))[0].name, 'Desk');
  assert.ok((await a.get(`/products/${p}/stock`)).length >= 2);
});

test('receiving a purchase order adds stock', async () => {
  const v = await a.add('vendors', { name: 'Supplier' }), p = await a.add('products', { name: 'Bolt', unit_price: 1, track_stock: true });
  const po = await a.add('purchase_orders', { name: 'Bolts', vendor_id: v }, { lineItems: [{ product_id: p, product_name: 'Bolt', quantity: 100, unit_price: 0.5 }] });
  assert.equal((await a.rec('products', p)).qty_in_stock, 0);
  await a.edit('purchase_orders', po, { status: 'Received' });
  assert.equal((await a.rec('products', p)).qty_in_stock, 100);
  await a.edit('purchase_orders', po, { status: 'Received' });
  assert.equal((await a.rec('products', p)).qty_in_stock, 100);
});

test('totals follow the line items and ignore values sent by the browser', async () => {
  const q = await a.add('quotes', { name: 'Tamper', total: 1, subtotal: 1 }, { lineItems: [{ product_name: 'X', quantity: 2, unit_price: 10, total: 0.01, tax_rate: 10 }] });
  near((await a.rec('quotes', q)).total, 22);
  await a.edit('quotes', q, {}, { lineItems: [{ product_name: 'X', quantity: 3, unit_price: 10, tax_rate: 10 }] });
  near((await a.rec('quotes', q)).total, 33);
  await a.fails(400, 'POST', '/records/quotes', { values: { name: 'Bad' }, lineItems: [{ product_name: 'X', quantity: 'many', unit_price: 1 }] });
});

test('documents become PDFs that open', async () => {
  for (const [m, v] of [['quotes', { name: 'PDF ünïcode Łódź Ελλάδα' }], ['invoices', { name: 'Inv', invoice_date: day(0) }]] as const) {
    const id = await a.add(m, v, { lineItems: Array.from({ length: 60 }, (_, i) => ({ product_name: `Line ${i} – a long product description that wraps around the column`, description: 'Second line', quantity: 1, unit_price: 9.99, tax_rate: 19 })) });
    const r = await a.raw('GET', `/api/records/${m}/${id}/pdf`), buf = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 200); assert.equal(buf.subarray(0, 5).toString(), '%PDF-'); assert.ok(buf.length > 10000);
  }
  const l = await a.add('leads', { last_name: 'No doc' }); await a.fails(400, 'GET', `/records/leads/${l}/pdf`);
});

test('deals in other currencies are added up in our own', async () => {
  await a.put('/admin/currencies/USD', { rate: 0.5, active: true });
  await a.add('deals', { name: 'US deal', amount: 1000, currency: 'USD', close_date: day(4) }); await a.add('deals', { name: 'EU deal', amount: 1000, close_date: day(4) });
  const t = await a.post('/records/deals/totals', { filter: { logic: 'and', rules: [rule('name', 'ends', ' deal'), rule('name', 'not_contains', 'First')] }, columns: ['amount'] });
  assert.equal(t.sums.amount, 1500);
  await a.fails(400, 'PUT', '/admin/currencies/EUR', { rate: 3, active: true });
});

test('overdue invoices are marked, and quotes expire', async () => {
  const i = await a.add('invoices', { name: 'Late', invoice_date: day(-40), due_date: day(-10), status: 'Sent' }, { lineItems: [{ product_name: 'x', quantity: 1, unit_price: 5 }] });
  const q = await a.add('quotes', { name: 'Old', valid_until: day(-2), status: 'Sent' }, { lineItems: [{ product_name: 'x', quantity: 1, unit_price: 5 }] });
  await scheduler.nightly(true);
  assert.equal((await a.rec('invoices', i)).status, 'Overdue'); assert.equal((await a.rec('quotes', q)).status, 'Expired');
});

test('customers accept a quote through a private link', async () => {
  const q = await a.add('quotes', { name: 'Offer', valid_until: day(10) }, { lineItems: [{ product_name: 'Work', quantity: 1, unit_price: 500 }] });
  const { url } = await a.post(`/records/quotes/${q}/link`), path = new URL(url).pathname, c = new Client();
  const html = await (await c.raw('GET', path)).text(); assert.match(html, /500/); assert.match(html, /Accept/);
  assert.equal((await c.raw('GET', path + '/pdf')).headers.get('content-type'), 'application/pdf');
  const form = (b: string) => c.raw('POST', path, b, { 'content-type': 'application/x-www-form-urlencoded' });
  assert.match(await (await form('decision=accept&by=')).text(), /full name/);
  assert.equal((await form('decision=accept&by=Carla+Customer')).status, 303);
  assert.equal((await a.rec('quotes', q)).status, 'Accepted');
  await form('decision=decline&by=Carla+Customer'); assert.equal((await a.rec('quotes', q)).status, 'Accepted', 'a decision is final');
  assert.ok((await a.get('/notifications')).some((n: any) => /accepted quote/.test(n.title)));
  await a.del(`/records/quotes/${q}/link`);
  assert.equal((await c.raw('GET', path)).status, 404); assert.equal((await c.raw('GET', '/q/guess')).status, 404);
});

test('unit prices need permission; stock needs tracking', async () => {
  const p = await a.add('products', { name: 'Service', unit_price: 10 });
  await a.fails(400, 'POST', `/products/${p}/stock`, { qty: 1, reason: 'x' });
  const v = await colleague(a, 'Vi Viewer', { profile: 'Read only' });
  await v.fails(403, 'POST', `/products/${p}/stock`, { qty: 1, reason: 'x' });
  assert.equal(db.value('SELECT COUNT(*) FROM stock_moves WHERE product_id = ?', [p]), 0);
});

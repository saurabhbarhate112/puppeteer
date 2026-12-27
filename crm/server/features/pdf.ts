/** Clean, printable PDFs for quotes, orders and invoices. */
import path from 'node:path';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { exactMoney, date as fmtDate, number } from '../../shared/format.ts';
import { getField, getModule } from '../meta/service.ts';
import { readFile } from '../core/files.ts';
import { formatOptions } from '../core/merge.ts';
import { lineItems, load } from '../core/records.ts';
import { getSetting, org } from '../core/settings.ts';
import { displayValue } from '../core/values.ts';

const fonts = path.join(path.dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
export const ACCENTS: Record<string, string> = { navy: '#1a2151', pine: '#1f6b52', blue: '#2458b8', plum: '#7a3b86', brick: '#b0452c', slate: '#3b4754', ochre: '#94660f' };

export interface PdfSettings { titles: Record<string, string>; showCode: boolean; showDiscount: boolean; showTax: boolean; showSignature: boolean; footer: string }
export const pdfSettings = (): PdfSettings => ({ titles: {}, showCode: false, showDiscount: true, showTax: true, showSignature: false, footer: '', ...getSetting('pdf', {}) });

export async function documentPdf(module: string, id: number): Promise<{ name: string; data: Buffer }> {
  const m = getModule(module);
  const r = load(module, id)!;
  const o = org();
  const s = pdfSettings();
  const f = formatOptions();
  const accent = ACCENTS[o.accent] ?? ACCENTS.navy;
  const items = lineItems(id);
  const cur = (v: any) => exactMoney(v, r.currency, f);
  const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 60, left: 48, right: 48 }, bufferPages: true, info: { Title: `${m.label} ${r.number ?? ''}`.trim(), Author: o.company } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((res) => doc.on('end', () => res()));
  doc.registerFont('r', path.join(fonts, 'DejaVuSansCondensed.ttf')).registerFont('b', path.join(fonts, 'DejaVuSansCondensed-Bold.ttf'));
  const L = 48, R = doc.page.width - 48, W = R - L;
  const ink = '#1b1f1d', mute = '#6b7370', line = '#dfe3e1';
  const bottom = () => doc.page.height - 72;

  // Header
  const logo = o.logoFileId ? readFile(o.logoFileId) : null;
  let y = 48;
  let drawn = false;
  if (logo) try { doc.image(logo, L, y, { fit: [150, 52] }); drawn = true; } catch { /* unsupported image type */ }
  if (!drawn) doc.font('b').fontSize(17).fillColor(ink).text(o.company, L, y, { width: W / 2 });
  doc.font('b').fontSize(20).fillColor(accent).text(s.titles[module] || m.label, L + W / 2, y, { width: W / 2, align: 'right' });
  if (r.number) doc.font('r').fontSize(10).fillColor(mute).text(r.number, L + W / 2, y + 26, { width: W / 2, align: 'right' });
  y = 112;
  const from = [drawn ? o.company : '', o.address, o.phone, o.email, o.taxId ? `Tax no. ${o.taxId}` : ''].filter(Boolean).join('\n');
  doc.font('r').fontSize(8.5).fillColor(mute).text(from, L, y, { width: W * 0.45, lineGap: 1.5 });
  const meta: [string, string][] = [];
  for (const k of ['invoice_date', 'order_date', 'valid_until', 'due_date', 'customer_po', 'status']) { const fd = getField(module, k); if (fd && r[k]) meta.push([fd.label, fd.type === 'date' ? fmtDate(r[k], f) : String(r[k])]); }
  let my = y;
  for (const [k, v] of meta) { doc.font('r').fontSize(8.5).fillColor(mute).text(k, L + W * 0.55, my, { width: W * 0.22 }); doc.font('b').fillColor(ink).text(v, L + W * 0.77, my, { width: W * 0.23, align: 'right' }); my = Math.max(my + 15, doc.y + 3); }
  y = Math.max(doc.y, my, y + doc.heightOfString(from || ' ', { width: W * 0.45 })) + 18;

  // Parties
  const party = (title: string, lines: string, x: number) => { doc.font('b').fontSize(8).fillColor(accent).text(title, x, y, { width: W / 2 - 12 }); doc.font('r').fontSize(9.5).fillColor(ink).text(lines || '—', x, y + 13, { width: W / 2 - 12, lineGap: 1.5 }); return doc.y; };
  const addr = (p: string) => [r[`${p}_street`], [r[`${p}_zip`], r[`${p}_city`]].filter(Boolean).join(' '), [r[`${p}_state`], r[`${p}_country`]].filter(Boolean).join(', ')].filter(Boolean).join('\n');
  const acc = r.account_id ? load('accounts', r.account_id, true) : null;
  const who = module === 'purchase_orders' ? displayValue(getField(module, 'vendor_id')!, r.vendor_id) : [acc?.name, r.contact_id ? displayValue(getField(module, 'contact_id')!, r.contact_id) : ''].filter(Boolean).join('\n');
  const y1 = party(module === 'purchase_orders' ? 'Vendor' : 'Bill to', [who, addr('billing'), acc?.tax_id ? `Tax no. ${acc.tax_id}` : ''].filter(Boolean).join('\n'), L);
  const y2 = addr('shipping') ? party('Ship to', addr('shipping'), L + W / 2 + 12) : y;
  y = Math.max(y1, y2) + 20;
  if (r.name) { doc.font('b').fontSize(10.5).fillColor(ink).text(r.name, L, y, { width: W }); y = doc.y + 10; }

  // Rows
  const cols: { t: string; w: number; a: 'left' | 'right'; v: (l: any) => string }[] = [
    { t: 'Description', w: 0, a: 'left', v: (l) => l.product_name }, { t: 'Qty', w: 46, a: 'right', v: (l) => number(l.quantity, f) }, { t: 'Price', w: 82, a: 'right', v: (l) => cur(l.unit_price) },
    ...(s.showDiscount && items.some((l) => l.discount) ? [{ t: 'Discount', w: 62, a: 'right' as const, v: (l: any) => (l.discount ? (l.discount_type === 'amount' ? cur(l.discount) : `${number(l.discount, f)}%`) : '') }] : []),
    ...(s.showTax && items.some((l) => l.tax_rate) ? [{ t: 'Tax', w: 44, a: 'right' as const, v: (l: any) => (l.tax_rate ? `${number(l.tax_rate, f)}%` : '') }] : []), { t: 'Amount', w: 88, a: 'right', v: (l) => cur(l.total) },
  ];
  cols[0].w = W - cols.reduce((n, c) => n + c.w, 0);
  const head = () => { let x = L; doc.font('b').fontSize(8.5).fillColor(mute); for (const c of cols) { doc.text(c.t, x, y, { width: c.w, align: c.a }); x += c.w; } y += 15; doc.moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor(ink).stroke(); y += 7; };
  head();
  for (const l of items) {
    const code = s.showCode && l.product_id ? load('products', l.product_id, true)?.code : '';
    const sub = [code, l.description].filter(Boolean).join('\n');
    doc.font('b').fontSize(9.5);
    let h = doc.heightOfString(l.product_name || ' ', { width: cols[0].w - 10 });
    doc.font('r').fontSize(8.5);
    if (sub) h += doc.heightOfString(sub, { width: cols[0].w - 10 }) + 2;
    if (y + Math.min(h, 400) > bottom()) { doc.addPage(); y = 48; head(); }
    let x = L;
    cols.forEach((c, i) => {
      doc.font(i ? 'r' : 'b').fontSize(9.5).fillColor(ink).text(c.v(l), x, y, { width: i ? c.w : c.w - 10, align: c.a });
      if (!i && sub) doc.font('r').fontSize(8.5).fillColor(mute).text(sub, x, doc.y + 2, { width: c.w - 10 });
      x += c.w;
    });
    y += h + 8;
    doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).strokeColor(line).stroke();
    y += 8;
  }

  // Totals
  const rows: [string, string, boolean?][] = [['Subtotal', cur(r.subtotal)]];
  if (r.discount_total) rows.push([`Discount${r.discount_type === 'percent' ? ` (${number(r.discount, f)}%)` : ''}`, `−${cur(r.discount_total)}`]);
  if (r.tax_total) rows.push(['Tax', cur(r.tax_total)]);
  if (r.shipping) rows.push(['Shipping', cur(r.shipping)]);
  if (r.adjustment) rows.push(['Adjustment', cur(r.adjustment)]);
  rows.push(['Total', cur(r.total), true]);
  if (module === 'invoices' && r.amount_paid) rows.push(['Paid', `−${cur(r.amount_paid)}`], ['Balance due', cur(r.balance), true]);
  if (y + rows.length * 18 > bottom()) { doc.addPage(); y = 48; }
  y += 4;
  for (const [k, v, strong] of rows) {
    doc.font(strong ? 'b' : 'r').fontSize(strong ? 11.5 : 9.5).fillColor(strong ? accent : mute).text(k, R - 240, y, { width: 110, align: 'right' });
    doc.fillColor(ink).text(v, R - 125, y, { width: 125, align: 'right' });
    y += strong ? 21 : 16;
  }
  const para = (title: string, text: string) => {
    if (!text) return;
    doc.font('r').fontSize(9);
    if (y + 40 > bottom()) { doc.addPage(); y = 48; }
    doc.font('b').fontSize(8).fillColor(accent).text(title, L, (y += 14), { width: W });
    doc.font('r').fontSize(9).fillColor(ink).text(text, L, doc.y + 3, { width: W, lineGap: 1.5 });
    y = doc.y;
  };
  if (module === 'invoices' && r.balance > 0) para('How to pay', o.footer);
  para('Notes', r.description);
  para('Terms and conditions', r.terms);
  if (s.showSignature) { if (y + 80 > bottom()) { doc.addPage(); y = 48; } y += 52; doc.moveTo(R - 190, y).lineTo(R, y).lineWidth(0.8).strokeColor(mute).stroke(); doc.font('r').fontSize(8.5).fillColor(mute).text('Authorised signature', R - 190, y + 5, { width: 190, align: 'center' }); }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    doc.font('r').fontSize(8).fillColor(mute).text([s.footer || o.website, range.count > 1 ? `Page ${i + 1} of ${range.count}` : ''].filter(Boolean).join('   ·   '), L, doc.page.height - 42, { width: W, align: 'center', lineBreak: false });
  }
  doc.end();
  await done;
  return { name: `${(r.number || m.label).replace(/[^\w-]+/g, '-')}.pdf`, data: Buffer.concat(chunks) };
}

import { Copy, GripVertical, Plus, Trash2 } from 'lucide-react';
import { lineAmounts, totals, type LineItem } from '../../../shared/money.ts';
import { api, qs } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { Button, cx, fail, Input, Picker, Select, TextArea, useSort } from '../ui/kit.tsx';
import { findRecords, NumberInput } from './FieldInput.tsx';

export const blankLine = (): LineItem => ({ product_id: null, product_name: '', description: '', quantity: 1, unit_price: 0, discount: 0, discount_type: 'percent', tax_rate: 0 });
/** Rows of a quote, order or invoice. Totals use exactly the same arithmetic as the server. */
export function LineItems({ items, onChange, values, setValue, errors }: { items: LineItem[]; onChange: (l: LineItem[]) => void; values: any; setValue: (k: string, v: any) => void; errors?: string }) {
  const { fmt, mod } = useApp(), cur = values.currency, sort = useSort(items, onChange);
  const set = (i: number, x: Partial<LineItem>) => onChange(items.map((l, j) => (j === i ? { ...l, ...x } : l)));
  const reprice = async (i: number, product: number, qty: number, fresh: boolean) => {
    try { const p = await api.get('/price' + qs({ product, qty, book: values.price_book_id })); set(i, { product_id: product, quantity: qty, unit_price: p.unit_price, ...(fresh ? { product_name: p.name, description: p.description, tax_rate: p.tax_rate } : {}) }); } catch (e) { fail(e); }
  };
  const t = totals(items, values.discount, values.discount_type, values.shipping, values.adjustment);
  const line = (label: React.ReactNode, v: React.ReactNode, strong?: boolean) => <div className={cx('row between', strong && 'strong')} style={{ minHeight: 30, fontSize: strong ? 15 : undefined }}><span className={strong ? '' : 'muted'}>{label}</span><span className="num">{v}</span></div>;
  return (
    <div className="col g12">
      {errors && <div className="note-box bad" role="alert">{errors}</div>}
      <div className="col g8">
        {items.length > 0 && <div className="row top g6 small muted hide-s" aria-hidden="true" style={{ padding: '0 11px', marginBottom: -4 }}><span style={{ width: 15, flex: 'none' }} /><div className="grow row g8">{([['Product or service', '3 1 220px'], ['Quantity', '1 1 70px'], ['Unit price', '1 1 110px'], ['Discount', '1 1 120px'], ['Tax', '1 1 76px']] as const).map(([l, flex]) => <span key={l} style={{ flex, minWidth: 0 }}>{l}</span>)}<span className="right" style={{ flex: '1 1 96px' }}>Before tax</span></div><span style={{ width: 28, flex: 'none' }} /></div>}
        {items.map((l, i) => { const a = lineAmounts(l); return (
          <div key={i} {...sort.item(i)} className={cx('card', sort.over === i && 'dropping')} style={{ padding: 10, boxShadow: 'none' }}>
            <div className="row top g6">
              <span {...sort.handle(i)}><GripVertical size={15} /></span>
              <div className="grow col g6">
                <div className="row g8 wrap">
                  <div style={{ flex: '3 1 220px', minWidth: 0 }}>{mod('products') ? <Picker label="Product" value={l.product_id} labels={l.product_id ? { [l.product_id]: l.product_name ?? '' } : undefined} load={findRecords('products', undefined, true)} placeholder={l.product_name || 'Choose a product, or type something else'} clearable onCreate={(q) => set(i, { product_id: null, product_name: q })} createLabel={(q) => `Use “${q}” without a product`} onChange={(v) => (v ? reprice(i, v, Number(l.quantity) || 1, true) : set(i, { product_id: null, product_name: '' }))} /> : <Input aria-label="Product or service" value={l.product_name} onChange={(product_name) => set(i, { product_name })} placeholder="Product or service" />}</div>
                  <div style={{ flex: '1 1 70px' }}><NumberInput aria-label="Quantity" value={l.quantity} onChange={(v) => { const q = v ?? 0; if (l.product_id && values.price_book_id && q > 0) reprice(i, l.product_id, q, false); else set(i, { quantity: q }); }} /></div>
                  <div style={{ flex: '1 1 110px' }}><NumberInput aria-label="Unit price" value={l.unit_price} onChange={(v) => set(i, { unit_price: v ?? 0 })} /></div>
                  <div className="row g4" style={{ flex: '1 1 120px' }}><NumberInput aria-label="Discount" value={l.discount} onChange={(v) => set(i, { discount: v ?? 0 })} /><Select aria-label="Discount kind" style={{ width: 52, flex: 'none', paddingRight: 20 }} value={l.discount_type} onChange={(v) => set(i, { discount_type: v as any })} options={[{ value: 'percent', label: '%' }, { value: 'amount', label: fmt.money(0, cur).replace(/[\d.,\s]/g, '') || cur }]} /></div>
                  <div style={{ flex: '1 1 76px' }}><NumberInput aria-label="Tax" symbol="%" value={l.tax_rate} onChange={(v) => set(i, { tax_rate: v ?? 0 })} /></div>
                  <div className="num right med" style={{ flex: '1 1 96px', alignSelf: 'center' }}>{fmt.exact(a.net, cur)}</div>
                </div>
                <TextArea rows={1} style={{ minHeight: 32 }} aria-label="Description" placeholder="Description (optional)" value={l.description} onChange={(description) => set(i, { description })} maxLength={2000} />
              </div>
              <div className="col g2"><Button kind="ghost" size="s" aria-label="Copy row" icon={<Copy size={14} />} onClick={() => onChange([...items.slice(0, i + 1), { ...l, id: undefined }, ...items.slice(i + 1)])} /><Button kind="ghost" size="s" aria-label="Remove row" icon={<Trash2 size={14} />} onClick={() => onChange(items.filter((_, j) => j !== i))} /></div>
            </div>
          </div>); })}
      </div>
      <div className="row top between wrap g20">
        <Button icon={<Plus size={15} />} onClick={() => onChange([...items, { ...blankLine(), tax_rate: items.at(-1)?.tax_rate ?? 0 }])}>Add row</Button>
        <div style={{ width: 340, maxWidth: '100%' }}>
          {line('Subtotal', fmt.exact(t.subtotal, cur))}
          {line('Discount', <span className="row g4"><span style={{ width: 84 }}><NumberInput small aria-label="Order discount" value={values.discount} onChange={(v) => setValue('discount', v ?? 0)} /></span><Select small aria-label="Order discount kind" style={{ width: 92 }} value={values.discount_type ?? 'percent'} onChange={(v) => setValue('discount_type', v)} options={[{ value: 'percent', label: 'percent' }, { value: 'amount', label: 'amount' }]} /></span>)}
          {t.discount_total > 0 && line('', '− ' + fmt.exact(t.discount_total, cur))}
          {line('Shipping', <span style={{ width: 110, display: 'block' }}><NumberInput small aria-label="Shipping" value={values.shipping} onChange={(v) => setValue('shipping', v ?? 0)} /></span>)}
          {line('Adjustment', <span style={{ width: 110, display: 'block' }}><NumberInput small aria-label="Adjustment" value={values.adjustment} onChange={(v) => setValue('adjustment', v ?? 0)} /></span>)}
          {line('Tax', fmt.exact(t.tax_total, cur))}
          <hr style={{ margin: '6px 0' }} />{line('Total', fmt.exact(t.total, cur), true)}
        </div>
      </div>
    </div>
  );
}
/** The same rows, read-only, on the record page. */
export function LineTable({ items, rec }: { items: LineItem[]; rec: any }) {
  const { fmt } = useApp(), c = rec.currency, disc = items.some((l) => l.discount), tax = items.some((l) => l.tax_rate);
  if (!items.length) return <p className="muted">No rows yet. Choose Edit to add products or services.</p>;
  const sum = (a: string, v: any, strong?: boolean) => <div className={cx('row between', strong && 'strong')} style={{ padding: '4px 0', fontSize: strong ? 15 : undefined }}><span className={strong ? '' : 'muted'}>{a}</span><span className="num">{fmt.exact(v, c)}</span></div>;
  return <div className="col g12"><div className="tbl-wrap"><table className="tbl wraps"><thead><tr><th>Item</th><th className="r">Quantity</th><th className="r">Price</th>{disc && <th className="r">Discount</th>}{tax && <th className="r">Tax</th>}<th className="r">Amount</th></tr></thead><tbody>{items.map((l, i) => <tr key={i}><td><div className="med">{l.product_name || 'Item'}</div>{l.description && <div className="muted small pre">{l.description}</div>}</td><td className="r">{fmt.num(l.quantity, 4)}</td><td className="r">{fmt.exact(l.unit_price, c)}</td>{disc && <td className="r">{l.discount ? (l.discount_type === 'percent' ? `${fmt.num(l.discount)}%` : fmt.exact(l.discount, c)) : ''}</td>}{tax && <td className="r">{l.tax_rate ? `${fmt.num(l.tax_rate)}%` : ''}</td>}<td className="r">{fmt.exact(lineAmounts(l).net, c)}</td></tr>)}</tbody></table></div><div style={{ marginLeft: 'auto', width: 300, maxWidth: '100%' }}>{sum('Subtotal', rec.subtotal)}{rec.discount_total ? sum('Discount', -rec.discount_total) : null}{rec.shipping ? sum('Shipping', rec.shipping) : null}{rec.adjustment ? sum('Adjustment', rec.adjustment) : null}{sum('Tax', rec.tax_total)}<hr style={{ margin: '6px 0' }} />{sum('Total', rec.total, true)}{rec.amount_paid ? <>{sum('Paid', -rec.amount_paid)}{sum('Still to pay', rec.balance, true)}</> : null}</div></div>;
}

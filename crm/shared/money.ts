/** Line-item arithmetic, shared so the form preview always equals what the server stores. */
export interface LineItem {
  id?: number; product_id?: number | null; product_name?: string; description?: string;
  quantity: number; unit_price: number; discount: number; discount_type: 'percent' | 'amount'; tax_rate: number;
  total?: number;
}
export interface Totals { subtotal: number; discount_total: number; tax_total: number; total: number }
export const round2 = (n: number) => Math.round((n + Math.sign(n) * 1e-9) * 100) / 100;

export function lineAmounts(l: LineItem) {
  const gross = round2((Number(l.quantity) || 0) * (Number(l.unit_price) || 0));
  const d = Number(l.discount) || 0;
  const discount = Math.min(gross, Math.max(0, round2(l.discount_type === 'amount' ? d : (gross * d) / 100)));
  const net = round2(gross - discount);
  const tax = round2((net * (Number(l.tax_rate) || 0)) / 100);
  return { gross, discount, net, tax, total: round2(net + tax) };
}
/** Order-level discount is applied before tax is summed proportionally – same as most accounting tools. */
export function totals(items: LineItem[], orderDiscount = 0, orderDiscountType: 'percent' | 'amount' = 'percent', shipping = 0, adjustment = 0): Totals {
  let subtotal = 0, tax = 0;
  for (const i of items) { const a = lineAmounts(i); subtotal += a.net; tax += a.tax; }
  subtotal = round2(subtotal);
  const discount = Math.min(subtotal, Math.max(0, round2(orderDiscountType === 'amount' ? Number(orderDiscount) || 0 : (subtotal * (Number(orderDiscount) || 0)) / 100)));
  const factor = subtotal > 0 ? (subtotal - discount) / subtotal : 1;
  const taxTotal = round2(tax * factor);
  return { subtotal, discount_total: discount, tax_total: taxTotal, total: round2(subtotal - discount + taxTotal + (Number(shipping) || 0) + (Number(adjustment) || 0)) };
}

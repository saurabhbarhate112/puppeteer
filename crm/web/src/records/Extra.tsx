import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { api } from '../lib/api.ts';
import { touched, useApp, useGet } from '../lib/app.tsx';
import { Act, Button, Card, Dialog, Empty, fail, Field, Input, LinkBtn, Loading, Menu, Picker, Tag, toast } from '../ui/kit.tsx';
import { findRecords, NumberInput } from './FieldInput.tsx';

type P = { module: string; id: number; rec: any; edit: boolean };
export default function Extra(p: P) { return p.module === 'products' ? <Stock {...p} /> : p.module === 'price_books' ? <Prices {...p} /> : <Members {...p} />; }

function Stock({ id, rec, edit, module }: P) {
  const app = useApp(), { data, error, refetch } = useGet<any[]>(rec.track_stock ? `/products/${id}/stock` : null, { stale: 0 }), [open, setOpen] = useState(false), [v, setV] = useState<any>({}), [busy, setBusy] = useState(false);
  if (!rec.track_stock) return null;
  const after: number[] = []; let left = rec.qty_in_stock ?? 0;
  for (const m of data ?? []) { after.push(left); left -= m.qty; }
  const low = rec.reorder_level !== null && rec.qty_in_stock <= rec.reorder_level;
  return (
    <Card title="Stock" actions={edit && <Button size="s" onClick={() => { setV({ dir: 1, qty: null, reason: 'Delivery received' }); setOpen(true); }}>Adjust stock</Button>}>
      <div className="row g12"><span style={{ fontSize: 24, fontWeight: 600 }}>{app.fmt.num(rec.qty_in_stock ?? 0)}</span><span className="muted">{rec.unit || 'in stock'}</span>{low && <Tag color="red">Order more</Tag>}</div>
      {!data ? <Loading error={error} rows={2} /> : data.length > 0 && <div className="tbl-wrap mt12" style={{ maxHeight: 260 }}><table className="tbl tight"><thead><tr><th>When</th><th>What happened</th><th>By</th><th className="r">Change</th><th className="r">In stock</th></tr></thead><tbody>{data.map((m, i) => <tr key={m.id}><td>{app.fmt.date(m.at)}</td><td>{m.name && m.module ? <Link href={`/m/${m.module}/${m.record_id}`}>{m.reason} {m.name}</Link> : m.reason}</td><td>{m.by}</td><td className="r">{m.qty > 0 ? '+' : ''}{app.fmt.num(m.qty)}</td><td className="r">{app.fmt.num(after[i])}</td></tr>)}</tbody></table></div>}
      {open && <Dialog title="Adjust stock" wide="s" busy={busy} onClose={() => setOpen(false)} onSubmit={async () => { if (!v.qty) return; setBusy(true); try { await api.post(`/products/${id}/stock`, { qty: v.dir * Math.abs(v.qty), reason: v.reason || 'Correction' }); toast('Stock updated'); setOpen(false); touched(module, id); refetch(); } catch (e) { fail(e); } setBusy(false); }} foot={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={!v.qty}>Save</Button></>}><div className="col g16"><div className="row g6"><Button className={v.dir > 0 ? 'on' : ''} onClick={() => setV({ ...v, dir: 1, reason: 'Delivery received' })}>Add</Button><Button className={v.dir < 0 ? 'on' : ''} onClick={() => setV({ ...v, dir: -1, reason: 'Damaged or lost' })}>Take away</Button></div><Field label="How many"><NumberInput value={v.qty} onChange={(qty) => setV({ ...v, qty })} autoFocus symbol={rec.unit || undefined} /></Field><Field label="Reason"><Input value={v.reason} onChange={(reason) => setV({ ...v, reason })} maxLength={200} /></Field></div></Dialog>}
    </Card>
  );
}
function Prices({ id, edit }: P) {
  const app = useApp(), { data, error, refetch } = useGet<any[]>(`/price-books/${id}/entries`, { stale: 0 }), [list, setList] = useState<any[] | null>(null);
  useEffect(() => { setList(null); }, [data]);
  if (!data) return <Card title="Prices"><Loading error={error} rows={3} /></Card>;
  const rows = list ?? data, set = (i: number, x: any) => setList(rows.map((r, j) => (j === i ? { ...r, ...x } : r)));
  return (
    <Card title="Prices" actions={edit && list && <><Button size="s" onClick={() => setList(null)}>Undo</Button><Act size="s" kind="primary" run={async () => { await api.put(`/price-books/${id}/entries`, rows.filter((r) => r.product_id).map((r) => ({ product_id: r.product_id, min_qty: r.min_qty || 1, price: r.price ?? null, discount: r.discount ?? null }))); toast('Prices saved'); refetch(); }}>Save prices</Act></>}>
      {rows.length ? <div className="tbl-wrap"><table className="tbl tight"><thead><tr><th>Product</th><th className="r">Normal price</th><th style={{ width: 110 }}>From quantity</th><th style={{ width: 130 }}>Price</th><th style={{ width: 110 }}>or discount</th><th className="acts" /></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td style={{ minWidth: 190 }}>{r.id || !edit ? r.name : <Picker small value={r.product_id} labels={r.product_id ? { [r.product_id]: r.name } : undefined} load={findRecords('products', undefined, true)} onChange={(product_id, c) => set(i, { product_id, name: c?.label })} placeholder="Choose a product" />}</td><td className="r">{r.unit_price !== undefined ? app.fmt.exact(r.unit_price) : ''}</td><td>{edit ? <NumberInput small aria-label="From quantity" value={r.min_qty} onChange={(min_qty) => set(i, { min_qty })} /> : app.fmt.num(r.min_qty)}</td><td>{edit ? <NumberInput small aria-label="Price" symbol={app.org.currency} value={r.price} onChange={(price) => set(i, { price, discount: price === null ? r.discount : null })} /> : r.price !== null ? app.fmt.exact(r.price) : ''}</td><td>{edit ? <NumberInput small aria-label="Discount" symbol="%" value={r.discount} onChange={(discount) => set(i, { discount, price: discount === null ? r.price : null })} /> : r.discount !== null ? `${r.discount}%` : ''}</td><td className="acts">{edit && <Button size="s" kind="ghost" aria-label="Remove" icon={<Trash2 size={14} />} onClick={() => setList(rows.filter((_, j) => j !== i))} />}</td></tr>)}</tbody></table></div> : <p className="muted">Give products a special price here. Choose this price book on a quote or invoice to use it. A second row with a higher quantity makes a volume price.</p>}
      {edit && <div className="mt12"><Button size="s" icon={<Plus size={14} />} onClick={() => setList([...rows, { product_id: null, min_qty: 1, price: null, discount: null }])}>Add product</Button></div>}
    </Card>
  );
}
const STATES = ['Planned', 'Sent', 'Opened', 'Clicked', 'Responded', 'Attended', 'Not interested'];
function Members({ id, edit, rec }: P) {
  const app = useApp(), { data, error, refetch } = useGet<any>(`/campaigns/${id}/members`, { stale: 0 }), rows: any[] = data?.rows ?? [], s = data?.stats, cost = rec.actual_cost ?? rec.budget;
  const fact = (label: string, v: string) => <div><div className="muted small">{label}</div><div className="num strong">{v}</div></div>;
  return (
    <Card title="Campaign members" actions={app.admin('massEmail') && rows.length > 0 && <LinkBtn size="s" to={`/mailings/new?campaign=${id}`}>Email everyone</LinkBtn>}>
      {!data ? <Loading error={error} rows={3} /> : <>
        {(s.members > 0 || s.deals > 0) && <div className="row wrap g24 mb12">{fact('Members', app.fmt.num(s.members))}{fact('Opened', app.fmt.num(s.opened ?? 0))}{fact('Responded', app.fmt.num(s.responded ?? 0))}{fact('Deals', app.fmt.num(s.deals ?? 0))}{fact('Open value', app.fmt.money(s.open ?? 0))}{fact('Won', app.fmt.money(s.won ?? 0))}{cost > 0 && s.won > 0 && fact('Return', `${app.fmt.num(((s.won - cost) / cost) * 100, 0)}%`)}</div>}
        {!rows.length ? <Empty title="Nobody yet">Open Leads or Contacts, tick the people you want, then choose More → Add to a campaign.</Empty> : <div className="tbl-wrap" style={{ maxHeight: 420 }}><table className="tbl tight"><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Added</th><th className="acts" /></tr></thead><tbody>{rows.map((m) => <tr key={m.id}><td className="first"><Link href={`/m/${m.module}/${m.id}`}>{m.name}</Link></td><td>{m.email}</td><td>{edit ? <Menu align="start" label="Status" button={(p) => <button {...p}><Tag color={['Responded', 'Attended'].includes(m.status) ? 'green' : m.status === 'Planned' ? 'gray' : 'blue'}>{m.status}</Tag></button>} items={STATES.map((x) => ({ label: x, on: x === m.status, onClick: async () => { await api.patch(`/campaigns/${id}/members/${m.id}`, { status: x }); refetch(); } }))} /> : m.status}</td><td>{app.fmt.date(m.at)}</td><td className="acts">{edit && <Act size="s" kind="ghost" aria-label={`Remove ${m.name}`} icon={<Trash2 size={14} />} run={async () => { await api.del(`/campaigns/${id}/members/${m.id}`); refetch(); }} />}</td></tr>)}</tbody></table></div>}</>}
    </Card>
  );
}

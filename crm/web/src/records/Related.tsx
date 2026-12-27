import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import type { FieldDef } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { openForm, touched, useApp, useGet } from '../lib/app.tsx';
import { attempt, Button, Check, cx, Empty, Loading, Menu } from '../ui/kit.tsx';
import { MoreHorizontal } from 'lucide-react';
import { rowMenu } from './ListPage.tsx';
import { isNum, Value } from './values.tsx';

const FIRST = ['status', 'stage', 'amount', 'total', 'balance', 'due_date', 'start_at', 'close_date', 'title', 'email', 'phone', 'priority', 'valid_until', 'unit_price', 'outcome'];
export const briefFields = (app: ReturnType<typeof useApp>, module: string, n = 4): FieldDef[] => { const all = app.mod(module)?.fields ?? [], pick = FIRST.map((k) => all.find((f) => f.key === k)).filter((f): f is FieldDef => !!f); return (pick.length ? pick : all.filter((f) => !f.readonly && f.key !== 'name' && !['textarea', 'subform', 'file', 'lookup', 'user'].includes(f.type))).slice(0, n); };
/** Records linked to this one: quotes of a deal, contacts of a company… */
export function Related({ module, rec, list }: { module: string; rec: any; list: { module: string; field: string; count: number } }) {
  const app = useApp(), t = app.mod(list.module)!, [page, setPage] = useState(1), { data, error } = useGet<any>(`/records/${module}/${rec.id}/related/${list.module}/${list.field}?page=${page}`, { key: ['related', module, rec.id, list.module, list.field, page], keep: true }), fields = briefFields(app, list.module), acts = ['tasks', 'meetings', 'calls'].includes(list.module);
  const add = () => openForm({ module: list.module, stay: true, onSaved: () => touched(module, rec.id), values: acts ? { related: { module, id: rec.id, name: rec.name }, ...(module === 'contacts' ? { contact_id: rec.id, _refs: { contact_id: rec.name } } : {}) } : { [list.field]: rec.id, ...carry(app, module, list.module, rec), _refs: { [list.field]: rec.name, account_id: module === 'accounts' ? rec.name : rec._refs?.account_id, contact_id: module === 'contacts' ? rec.name : rec._refs?.contact_id } } });
  const button = t.perms?.create && <Button size="s" icon={<Plus size={14} />} onClick={add}>New {t.label.toLowerCase()}</Button>;
  if (!data) return <Loading error={error} rows={3} />;
  if (!data.rows.length && page === 1) return <Empty title={`No ${t.plural.toLowerCase()} yet`} action={button} />;
  return (
    <div className="col g12">
      <div className="row end">{button}</div>
      <div className="tbl-wrap"><table className="tbl tight"><thead><tr>{acts && <th className="ck" />}<th>Name</th>{fields.map((f) => <th key={f.key} className={cx(isNum(f) && 'r')}>{f.label}</th>)}<th>Owner</th><th className="acts" /></tr></thead>
        <tbody>{data.rows.map((r: any) => { const over = ['Completed', 'Held'].includes(r.status); return <tr key={r.id}>{acts && <td className="ck"><Check aria-label="Done" checked={over} disabled={!t.perms?.edit} onChange={(done) => attempt(async () => { await api.post(`/activities/${list.module}/${r.id}/complete`, { done }); touched(list.module, r.id); touched(module, rec.id); })} /></td>}<td className="first"><Link href={`/m/${list.module}/${r.id}`}>{r.name}</Link></td>{fields.map((f) => <td key={f.key} className={cx(isNum(f) && 'r')}><Value f={f} rec={r} /></td>)}<td>{r._refs?.owner_id}</td><td className="acts"><Menu label="Row actions" button={(p) => <Button size="s" kind="ghost" aria-label={`Actions for ${r.name}`} icon={<MoreHorizontal size={15} />} {...p} />} items={rowMenu(app, list.module, r)} /></td></tr>; })}</tbody></table></div>
      {(page > 1 || data.hasMore) && <div className="row end"><Button size="s" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="s" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Next</Button></div>}
    </div>
  );
}
/** What a new linked record can take over from this one, so nobody types it twice. */
function carry(app: ReturnType<typeof useApp>, from: string, to: string, r: any): any {
  const out: any = {}, has = (k: string) => !!app.field(to, k);
  if (from === 'accounts' && has('account_id')) out.account_id = r.id;
  if (r.account_id && has('account_id')) out.account_id = r.account_id;
  if (from === 'contacts' && has('contact_id')) out.contact_id = r.id;
  if (r.contact_id && has('contact_id')) out.contact_id = r.contact_id;
  if (r.currency && app.mod(to)?.features.currency) out.currency = r.currency;
  if (from === 'accounts' && app.mod(to)?.features.lineItems) for (const k of Object.keys(r)) if (/^(billing|shipping)_/.test(k) && r[k] && has(k)) out[k] = r[k];
  if (from === 'accounts' && to === 'contacts') for (const k of ['street', 'city', 'state', 'zip', 'country']) if (r[`billing_${k}`]) out[k] = r[`billing_${k}`];
  if (from === 'deals' && app.mod(to)?.features.lineItems) out.name = r.name;
  return out;
}

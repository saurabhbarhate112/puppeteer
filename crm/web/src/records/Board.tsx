import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock, MoreHorizontal, Plus } from 'lucide-react';
import { memo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { diffDays } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { client, openForm, touched, useApp, useToday } from '../lib/app.tsx';
import { Avatar, Button, cx, fail, Loading, Menu, Select, toast } from '../ui/kit.tsx';
import { prefetch, rowMenu } from './ListPage.tsx';
import { lostReason } from './Lost.tsx';
import { fromPath, isNum, Value } from './values.tsx';

/** Cards in columns. Drag a card to change its stage, status or owner. */
export function Board({ module, group, query, columns }: { module: string; group: string; query: any; columns: string[] }) {
  const app = useApp(), m = app.mod(module)!, [pipe, setPipe] = useState<string | undefined>(app.pipelines.find((p) => p.isDefault)?.name), [size, setSize] = useState(25), drag = useRef<{ id: number; from: any } | null>(null), [over, setOver] = useState<number | null>(null);
  const staged = module === 'deals' && group === 'stage', body = { ...query, columns: [...new Set([...columns, 'owner_id', ...(staged ? ['amount', 'close_date', 'account_id'] : [])])], group, pipeline: staged ? pipe : undefined, pageSize: size };
  const key = ['board', module, body];
  const { data, error, isPlaceholderData } = useQuery({ queryKey: key, queryFn: () => api.post<any>(`/records/${module}/board`, body), placeholderData: keepPreviousData });
  const f = app.field(module, group), can = !!m.perms?.edit && f?.access !== 'readonly' && !f?.readonly;
  const move = async (id: number, to: any) => {
    const from = data.columns.find((c: any) => c.rows.some((r: any) => r.id === id)), rec = from?.rows.find((r: any) => r.id === id);
    if (!rec || from.value === to.value) return;
    let extra: Record<string, any> = {};
    if (staged && to.kind === 'lost') { const r = await lostReason(app); if (!r) return; extra = r; }
    client.setQueryData(key, (d: any) => ({ ...d, columns: d.columns.map((c: any) => (c.value === from.value ? { ...c, rows: c.rows.filter((r: any) => r.id !== id), count: c.count - 1, sum: c.sum - (rec[d.sumField] ?? 0) * (rec.fx_rate ?? 1) } : c.value === to.value ? { ...c, rows: [{ ...rec, [group]: to.value }, ...c.rows], count: c.count + 1, sum: c.sum + (rec[d.sumField] ?? 0) * (rec.fx_rate ?? 1) } : c)) }));
    try { await api.patch(`/records/${module}/${id}`, { values: { [group]: to.value, ...extra } }); toast(staged && to.kind === 'won' ? `Won: ${rec.name}` : `Moved to ${to.label}`, { action: { label: 'Undo', run: async () => { await api.patch(`/records/${module}/${id}`, { values: { [group]: from.value } }); touched(module, id); } } }); } catch (e) { fail(e); }
    touched(module, id);
  };
  if (!data) return <Loading error={error} rows={6} />;
  return (
    <>
      {staged && app.pipelines.length > 1 && <div className="mb8" style={{ width: 220 }}><Select small aria-label="Pipeline" value={pipe} onChange={setPipe} options={app.pipelines.map((p) => p.name)} /></div>}
      <div className={cx('board', isPlaceholderData && 'reload')}>
        {data.columns.map((c: any, i: number) => (
          <section key={String(c.value)} className={cx('lane', over === i && 'over')} aria-label={c.label} onDragOver={(e) => { if (drag.current) { e.preventDefault(); if (over !== i) setOver(i); } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }} onDrop={(e) => { e.preventDefault(); setOver(null); const d = drag.current; drag.current = null; if (d) move(d.id, c); }}>
            <div className="lane-head"><div className="row"><span className={`dot c-${c.color || 'gray'}`} /><h3 className="clip grow">{c.label}</h3><span className="count">{c.count.toLocaleString()}</span>{m.perms?.create && <Button size="s" kind="ghost" aria-label={`New ${m.label.toLowerCase()} in ${c.label}`} icon={<Plus size={15} />} onClick={() => openForm({ module, values: { [group]: c.value, ...(staged ? { pipeline: data.pipeline, probability: c.probability } : {}) } })} />}</div>{c.sum !== null && c.count > 0 && <div className="small muted num" style={{ marginTop: -3 }}>{data.sumField && app.field(module, data.sumField)?.type === 'currency' ? app.fmt.money(c.sum) : app.fmt.num(c.sum)}</div>}</div>
            <div className="lane-body">
              {c.rows.map((r: any) => <Kard key={r.id} module={module} r={r} columns={columns} group={group} canDrag={can && !r.locked} onStart={() => { drag.current = { id: r.id, from: c.value }; }} onEnd={() => { drag.current = null; setOver(null); }} lanes={data.columns} here={c.value} move={move} />)}
              {c.count > c.rows.length && <button className="link small center" style={{ padding: 6 }} onClick={() => setSize(Math.min(500, size + 50))}>Show more ({(c.count - c.rows.length).toLocaleString()})</button>}
              {!c.count && <div className="faint small center" style={{ padding: '18px 8px' }}>{can ? 'Drag a card here' : 'Empty'}</div>}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
const Kard = memo(function Kard({ module, r, columns, group, canDrag, onStart, onEnd, lanes, here, move }: { module: string; r: any; columns: string[]; group: string; canDrag: boolean; onStart: () => void; onEnd: () => void; lanes: any[]; here: any; move: (id: number, to: any) => void }) {
  const app = useApp(), today = useToday(), [held, setHeld] = useState(false), show = columns.filter((c) => !['name', group, 'owner_id', 'tags', 'probability', 'pipeline'].includes(c)).slice(0, 4);
  const late = module === 'deals' && r.close_date && r.close_date < today && !['won', 'lost'].includes(lanes.find((l) => l.value === here)?.kind);
  return (
    <div className={cx('kard', held && 'drag')} draggable={canDrag} onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.name); setHeld(true); onStart(); }} onDragEnd={() => { setHeld(false); onEnd(); }} onPointerEnter={() => prefetch(module, r.id)}>
      <div className="row top g4"><Link href={`/m/${module}/${r.id}`} className="med grow" style={{ color: 'inherit', overflowWrap: 'anywhere' }} draggable={false}>{r.name}</Link><Menu label="Card actions" button={(p) => <button {...p} aria-label={`Actions for ${r.name}`} className="faint"><MoreHorizontal size={16} /></button>} items={[...(canDrag ? [{ head: 'Move to' }, ...lanes.filter((l) => l.value !== here).slice(0, 12).map((l) => ({ label: l.label, icon: <span className={`dot c-${l.color || 'gray'}`} />, onClick: () => move(r.id, l) })), { sep: true }] : []), ...rowMenu(app, module, r)]} /></div>
      {show.map((c) => { const f = fromPath(app, module, c); if (!f || r[c] === null || r[c] === undefined || r[c] === '') return null; return <div key={c} className={cx('small clip', isNum(f) ? 'med' : 'muted')}>{late && c === 'close_date' ? <span className="bad row g4"><Clock size={12} />{app.fmt.date(r[c])}, {diffDays(r[c], today)} d late</span> : <Value f={f} rec={r} path={c} plain />}</div>; })}
      <div className="row" style={{ marginTop: 2 }}><span className="grow row g4">{(r.tags ?? []).slice(0, 2).map((t: any) => <span key={t.name} className={`tag c-${t.color || 'gray'}`}>{t.name}</span>)}</span>{r.owner_id && <span title={r._refs?.owner_id ?? app.person(r.owner_id)}><Avatar size="s" name={r._refs?.owner_id ?? app.person(r.owner_id)} /></span>}</div>
    </div>
  );
});

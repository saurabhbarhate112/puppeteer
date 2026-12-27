import { ArrowLeft, CopyCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import type { FieldDef } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { touched, useApp, useGet } from '../lib/app.tsx';
import { Value } from '../records/values.tsx';
import { Button, Card, cx, Dialog, Empty, fail, Loading, PageHead, plural, Segmented, toast, useTitle } from '../ui/kit.tsx';

export default function Duplicates({ module }: { module: string }) {
  const app = useApp(), m = app.mod(module), [by, setBy] = useState(''), { data, error, refetch } = useGet<any>(m ? `/duplicates/${module}${by ? `?by=${by}` : ''}` : null, { stale: 0, keep: true }), [merge, setMerge] = useState<number[] | null>(null), [skip, setSkip] = useState<string[]>([]);
  useTitle('Duplicates');
  if (!m) return null;
  const groups = data?.groups.filter((g: any) => !skip.includes(g.value)) ?? [], can = m.perms?.delete && m.perms?.edit;
  return (
    <div className="page narrow">
      <PageHead back={<Link href={`/m/${module}`} className="row g4 muted mb8"><ArrowLeft size={15} />{m.plural}</Link>} title={`Duplicate ${m.plural.toLowerCase()}`} sub="Records that look like the same person or company. Merging keeps all notes, emails, deals and tasks." />
      {data?.rules.length > 1 && <div className="mb16"><Segmented label="Compare by" value={data.by} onChange={setBy} options={data.rules.map((r: any) => ({ value: r.key, label: `Same ${r.label.toLowerCase()}` }))} /></div>}
      {!data ? <Card><Loading error={error} /></Card> : !groups.length ? <Card><Empty icon={<CopyCheck size={26} />} title="No duplicates found">Everything is unique by this measure.</Empty></Card> : <div className="col g12">{groups.map((g: any) => <Card key={g.value} title={g.value} actions={<><Button size="s" kind="ghost" onClick={() => setSkip([...skip, g.value])}>Not the same</Button>{can && <Button size="s" kind="primary" onClick={() => setMerge(g.records.map((r: any) => r.id))}>Merge {g.records.length}</Button>}</>}><div className="rows flush">{g.records.map((r: any) => <Link key={r.id} href={`/m/${module}/${r.id}`}><span className="med grow">{r.name}</span><span className="muted small clip">{[r.email, r.phone ?? r.mobile, r.company ?? r.website].filter(Boolean).join(' · ')}</span><span className="faint small nowrap">{app.person(r.owner_id)}, {app.fmt.date(r.created_at)}</span></Link>)}</div></Card>)}<p className="muted small">{plural(groups.length, 'group')} found.</p></div>}
      {merge && <Merge module={module} ids={merge} onClose={() => setMerge(null)} onDone={() => { setMerge(null); touched(module); refetch(); }} />}
    </div>
  );
}
/** Pick the best value of every field, side by side. */
export function Merge({ module, ids, onClose, onDone }: { module: string; ids: number[]; onClose: () => void; onDone: () => void }) {
  const app = useApp(), m = app.mod(module)!, [recs, setRecs] = useState<any[] | null>(null), [error, setError] = useState<unknown>(null), [master, setMaster] = useState(ids[0]), [pick, setPick] = useState<Record<string, number>>({}), [busy, setBusy] = useState(false);
  useEffect(() => { Promise.all(ids.map((id) => api.get(`/records/${module}/${id}?plain=1`))).then((l) => { setRecs(l); setMaster([...l].sort((a, b) => Object.values(b).filter((v) => v !== null && v !== '').length - Object.values(a).filter((v) => v !== null && v !== '').length)[0].id); }, setError); }, []);
  const has = (r: any, f: FieldDef) => r[f.key] !== null && r[f.key] !== undefined && r[f.key] !== '' && !(Array.isArray(r[f.key]) && !r[f.key].length);
  const fields = useMemo(() => (recs ? m.fields.filter((f) => !f.readonly && !['subform', 'related'].includes(f.type) && f.access !== 'readonly' && f.key !== 'name' ? new Set(recs.filter((r) => has(r, f)).map((r) => JSON.stringify(r[f.key]))).size > 1 : f.key === 'name' && !m.features.person && new Set(recs.map((r) => r.name)).size > 1) : []), [recs]);
  const chosen = (f: FieldDef) => { const p = recs!.find((r) => r.id === pick[f.key]); if (p) return p; const keep = recs!.find((r) => r.id === master)!; return has(keep, f) ? keep : recs!.find((r) => has(r, f)) ?? keep; };
  const go = async () => {
    setBusy(true);
    try { await api.post(`/duplicates/${module}/merge`, { master, others: ids.filter((i) => i !== master), values: Object.fromEntries(fields.map((f) => [f.key, chosen(f)[f.key]])) }); toast('Merged into one'); onDone(); } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <Dialog title={`Merge ${plural(ids.length, m.label.toLowerCase(), m.plural.toLowerCase())}`} wide="xl" onClose={onClose} busy={busy} onSubmit={go} foot={<><span className="grow muted small">The others go to the recycle bin. Their history moves to the one you keep.</span><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={!recs}>Merge</Button></>}>
      {!recs ? <Loading error={error} /> : <div className="tbl-wrap"><table className="tbl wraps"><thead><tr><th style={{ width: 150 }}>Keep this one</th>{recs.map((r) => <th key={r.id}><label className="check"><input type="radio" name="master" checked={master === r.id} onChange={() => { setMaster(r.id); setPick({}); }} /><span className="med" style={{ color: 'var(--ink)' }}>{r.name}</span></label></th>)}</tr></thead>
        <tbody>{fields.map((f) => { const c = chosen(f); return <tr key={f.key}><td className="muted">{f.label}</td>{recs.map((r) => <td key={r.id} className={cx(c.id === r.id && 'sel')} style={c.id === r.id ? { background: 'var(--accent-soft)' } : undefined}><label className="check"><input type="radio" name={`f-${f.key}`} aria-label={`${f.label} from ${r.name}`} checked={c.id === r.id} onChange={() => setPick({ ...pick, [f.key]: r.id })} /><span>{has(r, f) ? <Value f={f} rec={r} plain /> : <span className="faint">empty</span>}</span></label></td>)}</tr>; })}
          {!fields.length && <tr><td colSpan={recs.length + 1} className="muted">All fields are the same or only filled in once. Nothing to choose.</td></tr>}
          <tr><td className="muted">Added</td>{recs.map((r) => <td key={r.id} className="muted">{app.fmt.date(r.created_at)}</td>)}</tr></tbody></table></div>}
    </Dialog>
  );
}

import { ArrowLeft, ArrowRight, CheckCircle2, Download, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { api, download, upload } from '../lib/api.ts';
import { touched, useApp, useGet } from '../lib/app.tsx';
import { PersonPicker, TagPicker } from '../records/FieldInput.tsx';
import { Act, ask, attempt, Button, Card, Check, cx, Empty, fail, Field, LinkBtn, Loading, plural, Radio, Select, Tag, toast, useTitle } from '../ui/kit.tsx';

/** Bring in a spreadsheet: choose the file, check the columns, decide about doubles. */
export default function Import({ module }: { module: string }) {
  const app = useApp(), m = app.mod(module), [, go] = useLocation(), file = useRef<HTMLInputElement>(null), [step, setStep] = useState(0), [u, setU] = useState<any>(null), [pct, setPct] = useState<number | null>(null), [over, setOver] = useState(false), [job, setJob] = useState<number | null>(null);
  const [o, setO] = useState<any>({ mapping: {}, mode: 'upsert', matchBy: '', dateOrder: 'dmy', createLinked: true, runAutomation: false, assign: 'me', tags: [] });
  useTitle(`Import ${m?.plural ?? ''}`);
  if (!m?.perms?.import) return <div className="page"><Empty title="Importing is not switched on for you">Ask an administrator to allow it in Settings → Permission sets.</Empty></div>;
  const take = async (f?: File | null) => {
    if (!f) return;
    setPct(0);
    try { const r = await upload(`/import/${module}/upload`, f, {}, setPct); const used = Object.values(r.mapping), match = r.match.find((x: any) => x.key === 'email' && used.includes('email')) ?? r.match.find((x: any) => used.includes(x.key)); setU(r); setO({ ...o, mapping: r.mapping, dateOrder: r.dateOrder, matchBy: match?.key ?? '', mode: match ? 'upsert' : 'create' }); setStep(1); } catch (e) { fail(e); }
    setPct(null); if (file.current) file.current.value = '';
  };
  const start = async () => { const r = await api.post(`/import/${module}/start`, { key: u.key, ...o }); setJob(r.id); setStep(3); };
  const used = Object.values(o.mapping).filter(Boolean) as string[], missing = u?.fields.filter((f: any) => f.required && !used.includes(f.key) && !(f.key === 'last_name' && used.includes('_full_name'))) ?? [], match = u?.match.filter((x: any) => used.includes(x.key)) ?? [];
  const names = ['Choose file', 'Check columns', 'Options', 'Result'];
  return (
    <div className="page mid">
      <Link href={`/m/${module}`} className="row g4 muted mb8"><ArrowLeft size={15} />{m.plural}</Link>
      <h1 className="mb16">Import {m.plural.toLowerCase()}</h1>
      <ol className="row wrap g16 mb16 small" aria-label="Steps">{names.map((n, i) => <li key={n} className={cx('row g6', i === step ? 'med' : 'faint')} aria-current={i === step ? 'step' : undefined}><span className="step-n" style={i > step ? { background: 'var(--hover)', color: 'var(--ink-3)' } : undefined}>{i < step ? '✓' : i + 1}</span>{n}</li>)}</ol>
      {step === 0 && <Card><div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]); }} style={{ border: `1.5px dashed ${over ? 'var(--accent-text)' : 'var(--line-2)'}`, borderRadius: 12, background: over ? 'var(--accent-soft)' : undefined }}><Empty icon={<FileSpreadsheet size={30} />} title="Drop your spreadsheet here" action={<><input ref={file} type="file" accept=".csv,.tsv,.txt,.xlsx" className="sr" aria-label="Spreadsheet" onChange={(e) => take(e.target.files?.[0])} /><Button kind="primary" icon={<UploadCloud size={16} />} busy={pct !== null} onClick={() => file.current?.click()}>{pct !== null ? `Uploading ${Math.round(pct * 100)}%` : 'Choose a file'}</Button><Act icon={<Download size={15} />} run={() => download(`/import/${module}/template`, undefined, 'GET')}>Empty template</Act></>}>Excel (.xlsx) or CSV, with column names in the first row. Exports from other CRMs work as they are.</Empty></div></Card>}
      {step === 1 && u && <Card title={`${plural(u.total, 'row')} in ${u.name}`}>
        <p className="muted mb12">We matched the columns we recognised. Check them and choose “Do not import” for what you do not need.</p>
        {missing.length > 0 && <div className="note-box warn mb12">No column is matched to {missing.map((f: any) => f.label).join(', ')}. Rows without it cannot be imported.</div>}
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Column in your file</th><th>First values</th><th style={{ width: 300 }}>Goes to</th></tr></thead><tbody>{u.headers.map((h: string, i: number) => <tr key={h}><td className="med">{h}</td><td className="muted">{[...new Set(u.sample.map((r: string[]) => r[i]).filter(Boolean))].slice(0, 3).join(', ').slice(0, 80)}</td><td><Select small aria-label={`Field for ${h}`} value={o.mapping[h] ?? ''} empty="Do not import" onChange={(k) => setO({ ...o, mapping: { ...o.mapping, [h]: k } })} options={u.fields.map((f: any) => ({ value: f.key, label: f.label + (f.required ? ' *' : ''), disabled: used.includes(f.key) && o.mapping[h] !== f.key }))} /></td></tr>)}</tbody></table></div>
        <div className="row end mt16"><Button onClick={() => { setU(null); setStep(0); }}>Other file</Button><Button kind="primary" disabled={!used.length} icon={<ArrowRight size={15} />} onClick={() => { if (!match.some((x: any) => x.key === o.matchBy)) setO({ ...o, matchBy: match[0]?.key ?? '', mode: match.length ? o.mode : 'create' }); setStep(2); }}>Next</Button></div>
      </Card>}
      {step === 2 && u && <Card title="How should we bring them in?"><div className="col g20">
        <Field label={`${m.plural} you already have`}><Radio name="mode" value={o.mode} onChange={(mode) => setO({ ...o, mode, matchBy: o.matchBy || match[0]?.key || '' })} options={[...(match.length ? [{ value: 'upsert', label: 'Update them, and add the new ones' }, { value: 'skip', label: 'Leave them alone, only add new ones' }, { value: 'update', label: 'Only update, add nothing' }] : []), { value: 'create', label: 'Do not check, add every row', help: 'May create doubles.' }]} /></Field>
        {o.mode !== 'create' && <Field label="Recognise them by"><Select value={o.matchBy} onChange={(matchBy) => setO({ ...o, matchBy })} options={match.map((x: any) => ({ value: x.key, label: x.label }))} /></Field>}
        <Field label="Who will own them?"><div className="row wrap"><Select auto value={typeof o.assign === 'number' ? 'one' : o.assign} onChange={(a) => setO({ ...o, assign: a === 'one' ? app.user.id : a })} options={[{ value: 'me', label: 'Me' }, { value: 'one', label: 'One colleague' }, ...(used.includes('owner_id') ? [{ value: 'column', label: 'As in the file' }] : []), { value: 'rules', label: 'Use the assignment rules' }]} />{typeof o.assign === 'number' && <div style={{ width: 220 }}><PersonPicker value={o.assign} onChange={(a) => setO({ ...o, assign: a })} /></div>}</div></Field>
        <div className="fields"><Field label="Dates in the file look like"><Select value={o.dateOrder} onChange={(dateOrder) => setO({ ...o, dateOrder })} options={[{ value: 'dmy', label: '31/12/2025' }, { value: 'mdy', label: '12/31/2025' }, { value: 'ymd', label: '2025-12-31' }]} /></Field><Field label="Tag them all with"><TagPicker value={o.tags} onChange={(tags) => setO({ ...o, tags })} /></Field></div>
        {m.fields.some((f) => f.type === 'lookup') && <Check checked={o.createLinked} onChange={(createLinked) => setO({ ...o, createLinked })}>Create companies and other linked records that do not exist yet</Check>}
        <Check checked={o.runAutomation} onChange={(runAutomation) => setO({ ...o, runAutomation })}>Run workflows for these records<span className="muted" style={{ display: 'block' }}>Leave this off for old data, or people may get emails from your workflows.</span></Check>
        <div className="row end"><Button onClick={() => setStep(1)}>Back</Button><Act kind="primary" run={start}>Import {plural(u.total, 'row')}</Act></div>
      </div></Card>}
      {step === 3 && job && <><Result id={job} onDone={() => touched(module)} /><div className="row mt16"><LinkBtn kind="primary" to={`/m/${module}`}>Go to {m.plural.toLowerCase()}</LinkBtn><Button onClick={() => { setU(null); setJob(null); setStep(0); }}>Import another file</Button><span className="grow" /><Button kind="ghost" onClick={() => go('/settings/imports')}>All imports</Button></div></>}
    </div>
  );
}
const DONE = ['done', 'failed', 'cancelled', 'undone'];
export const IMPORT_STATE: Record<string, [string, string]> = { queued: ['Waiting', 'gray'], running: ['Running', 'blue'], done: ['Finished', 'green'], failed: ['Stopped', 'red'], cancelled: ['Cancelled', 'gray'], undone: ['Undone', 'gray'] };
export function Result({ id, onDone }: { id: number; onDone?: () => void }) {
  const app = useApp(), [live, setLive] = useState(true), { data: x, error, refetch } = useGet<any>(`/imports/${id}`, { stale: 0, poll: live ? 700 : undefined, key: ['import', id] }), over = !!x && DONE.includes(x.status);
  useEffect(() => { if (over && live) { setLive(false); onDone?.(); } }, [over]);
  if (!x) return <Loading error={error} rows={3} />;
  const n = x.created + x.updated + x.skipped + x.failed;
  return (
    <Card title={<span className="row">{over && x.status === 'done' && <CheckCircle2 size={18} className="good" />}{over ? (x.status === 'done' ? 'Import finished' : IMPORT_STATE[x.status]?.[0]) : 'Importing…'}</span>} actions={<Tag color={IMPORT_STATE[x.status]?.[1]}>{IMPORT_STATE[x.status]?.[0]}</Tag>}>
      <p className="muted small">{x.file}, {app.mod(x.module)?.plural}, {app.fmt.dateTime(x.at)}, by {x.by}</p>
      {!over && <div className="mt12"><div className="bar"><i style={{ width: `${x.total ? (n / x.total) * 100 : 3}%` }} /></div><p className="small muted mt8 num">{n.toLocaleString()} of {x.total.toLocaleString()}. You can leave this page, it goes on.</p></div>}
      <div className="row wrap g24 mt16">{([['Added', x.created], ['Updated', x.updated], ['Skipped', x.skipped], ['Problems', x.failed]] as const).map(([l, v]) => <div key={l}><div className="muted small">{l}</div><div className={cx('kpi', l === 'Problems' && v > 0 && 'bad')}>{v.toLocaleString()}</div></div>)}</div>
      {x.errors?.length > 0 && <div className="mt16"><div className="row mb8"><h3 className="grow">Rows with problems</h3><a className="btn s" href={`/api/imports/${id}/errors.csv`}><Download size={14} />Download list</a></div><div className="tbl-wrap" style={{ maxHeight: 260 }}><table className="tbl tight"><tbody>{x.errors.map((e: any, k: number) => <tr key={k}><td style={{ width: 90 }} className="num">Row {e.row}</td><td style={{ whiteSpace: 'normal', maxWidth: 'none' }}>{e.message}</td></tr>)}</tbody></table></div></div>}
      <div className="row mt16">{!over && <Act size="s" run={async () => { await api.post(`/imports/${id}/cancel`); refetch(); }}>Stop</Act>}{over && x.created > 0 && x.status !== 'undone' && <Button size="s" onClick={async () => { if (await ask({ title: 'Undo this import?', body: `The ${plural(x.created, 'added record')} go to the recycle bin. Updated records keep their new values.`, yes: 'Undo import', danger: true })) attempt(async () => { const r = await api.post(`/imports/${id}/undo`); toast(`${plural(r.removed, 'record')} moved to the recycle bin`); refetch(); touched(x.module); }); }}>Undo this import</Button>}</div>
    </Card>
  );
}

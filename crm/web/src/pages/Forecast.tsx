import { ChevronLeft, ChevronRight, Target } from 'lucide-react';
import { useState } from 'react';
import { addMonths } from '../../../shared/dates.ts';
import { api, qs } from '../lib/api.ts';
import { reboot, refresh, useApp, useGet, useToday } from '../lib/app.tsx';
import { NumberInput } from '../records/FieldInput.tsx';
import { Chart, Legend } from '../ui/Chart.tsx';
import { attempt, Button, Card, cx, Dialog, Empty, Field, Loading, PageHead, plural, Segmented, Select, useTitle } from '../ui/kit.tsx';
import { CATS, Meter } from './Dashboards.tsx';

/** What will be won this month or quarter, against the target. */
export default function Forecast() {
  const app = useApp(), today = useToday(), [unit, setUnit] = useState<'m' | 'q'>('m'), [at, setAt] = useState(today), [pipeline, setPipeline] = useState(''), [territory, setTerritory] = useState(''), [edit, setEdit] = useState<Record<number, number | null> | null>(null);
  useTitle('Forecast');
  const { data: opts } = useGet<any>('/people-options', { stale: 300000 }), { data: d, error, isPlaceholderData } = useGet<any>('/forecast' + qs({ period: `${unit}:${at}`, pipeline, territory }), { keep: true, stale: 0 });
  if (!d) return <div className="page mid"><h1 className="mb16">Forecast</h1><div className="card"><Loading error={error} rows={7} /></div></div>;
  const t = d.total, all = t.closed + t.commit + t.best + t.pipeline, gap = t.target - t.closed - t.commit, scale = Math.max(1, ...d.rows.map((r: any) => Math.max(r.target, r.closed + r.commit + r.best + r.pipeline))), rows = d.rows.filter((r: any) => r.target || r.closed || r.commit || r.best || r.pipeline), money = (n: number) => app.fmt.money(n, undefined, Math.abs(n) >= 1e6), step = (n: number) => setAt(addMonths(d.period.start, n * (unit === 'm' ? 1 : 3)));
  const save = () => attempt(async () => { await api.put('/forecast/targets', { period: `${unit}:${at}`, targets: Object.entries(edit!).map(([userId, amount]) => ({ userId: Number(userId), amount: amount ?? 0 })) }); refresh('/forecast', 'widget', 'home'); reboot(); setEdit(null); }, 'Targets saved');
  return (
    <div className="page mid">
      <PageHead title="Forecast" sub="Based on the closing date of each deal and how sure its stage is."><Button icon={<Target size={15} />} onClick={() => setEdit(Object.fromEntries(d.rows.map((r: any) => [r.userId, r.target || null])))}>Set targets</Button></PageHead>
      <div className="row wrap mb16"><div className="row g4"><Button size="s" kind="ghost" aria-label="Earlier" icon={<ChevronLeft size={16} />} onClick={() => step(-1)} /><b className="med" style={{ minWidth: 130, textAlign: 'center' }}>{d.period.label}</b><Button size="s" kind="ghost" aria-label="Later" icon={<ChevronRight size={16} />} onClick={() => step(1)} /></div><Segmented label="Period" value={unit} onChange={setUnit} options={[{ value: 'm', label: 'Month' }, { value: 'q', label: 'Quarter' }]} />{app.pipelines.length > 1 && <Select small auto aria-label="Pipeline" value={pipeline} empty="All pipelines" onChange={setPipeline} options={app.pipelines.map((p) => p.name)} />}{opts?.territories?.length > 0 && <Select small auto aria-label="Territory" value={territory} empty="All territories" onChange={setTerritory} options={opts.territories.map((x: any) => ({ value: String(x.id), label: x.name }))} />}</div>
      <div className={cx('col g16', isPlaceholderData && 'reload')}>
        <Card><div className="row wrap" style={{ gap: '16px 36px' }}>{CATS.map(([k, l]) => <div key={k}><div className="muted">{l}</div><div className="kpi">{money(t[k])}</div></div>)}<div style={{ borderLeft: '1px solid var(--line)', paddingLeft: 36 }}><div className="muted">Target</div><div className="kpi">{t.target ? money(t.target) : 'Not set'}</div></div></div>
          {all > 0 && <div className="mt16"><Meter r={t} scale={Math.max(t.target, all)} height={18} /></div>}
          {t.target > 0 && <p className="mt12 muted">{t.closed >= t.target ? 'The target is reached.' : gap <= 0 ? `Won and almost certain deals together reach the target.` : <>Won and almost certain deals leave a gap of <b className="med" style={{ color: 'var(--ink)' }}>{money(gap)}</b>.{t.best + t.pipeline > 0 && ` There is ${money(t.best + t.pipeline)} in earlier stages to fill it.`}</>}</p>}</Card>
        <Card title="By person" flush>{!rows.length ? <Empty title="No deals close in this period">Give your deals a closing date to see them here.</Empty> : <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Name</th><th style={{ width: '30%' }}><span className="hide-s"><Legend items={CATS.map(([, name, color]) => ({ name, color }))} /></span></th>{CATS.map(([k, l]) => <th key={k} className="r">{l}</th>)}<th className="r">Target</th><th className="r">Reached</th></tr></thead><tbody>{rows.map((r: any) => <tr key={r.userId}><td className="first">{r.name}</td><td><Meter r={r} scale={scale} /></td>{CATS.map(([k]) => <td key={k} className="r">{r[k] ? money(r[k]) : ''}</td>)}<td className="r">{r.target ? money(r.target) : ''}</td><td className="r">{r.target ? `${Math.round((r.closed / r.target) * 100)}%` : ''}</td></tr>)}</tbody>{rows.length > 1 && <tfoot><tr><td colSpan={2}>Total, {plural(t.deals, 'deal')}</td>{CATS.map(([k]) => <td key={k} className="r">{money(t[k])}</td>)}<td className="r">{t.target ? money(t.target) : ''}</td><td className="r">{t.target ? `${Math.round((t.closed / t.target) * 100)}%` : ''}</td></tr></tfoot>}</table></div>}</Card>
        <Card title="Won in the last six periods"><Chart type="column" label="Won per period" labels={d.history.map((h: any) => h.label)} series={[{ name: 'Won', values: d.history.map((h: any) => h.closed) }]} format={(n) => app.fmt.money(n)} short={money} height={220} /></Card>
        <p className="faint small">Which stage counts as “almost certain”, “possible” or “early” is set in Settings → Pipelines. Shared deals are split between the people on them.</p>
      </div>
      {edit && <Dialog title={`Targets for ${d.period.label}`} wide="s" onClose={() => setEdit(null)} onSubmit={save} foot={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button kind="primary" type="submit">Save</Button></>}><div className="col g12">{d.rows.map((r: any) => <Field key={r.userId} label={r.name}><NumberInput value={edit[r.userId]} symbol={d.currency} min={0} onChange={(v) => setEdit({ ...edit, [r.userId]: v })} /></Field>)}<p className="muted small">Month and quarter targets are kept separately.</p></div></Dialog>}
    </div>
  );
}

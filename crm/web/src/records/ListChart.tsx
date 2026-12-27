import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { Chart, type ChartType } from '../ui/Chart.tsx';
import { cx, Field, Loading, Select } from '../ui/kit.tsx';

const TYPES: [ChartType, string][] = [['column', 'Columns'], ['bar', 'Bars'], ['line', 'Line'], ['donut', 'Ring']];
/** The current list as a chart: count or add up, by any field. */
export default function ListChart({ module, query, group, setGroup }: { module: string; query: any; group: string | null; setGroup: (k: string) => void }) {
  const app = useApp(), m = app.mod(module)!, by = m.fields.filter((f) => ['picklist', 'user', 'boolean', 'lookup', 'date', 'datetime', 'multipicklist'].includes(f.type)), nums = m.fields.filter((f) => ['currency', 'number', 'decimal', 'rollup'].includes(f.type) || (f.type === 'formula' && ['number', 'currency'].includes(f.options.result ?? '')));
  const g = by.find((f) => f.key === group) ?? by.find((f) => f.key === 'stage' || f.key === 'status') ?? by[0], [val, setVal] = useState(''), [type, setType] = useState<ChartType>('column');
  const date = g && ['date', 'datetime'].includes(g.type), def = g && { type: 'summary', columns: [], groups: [{ field: g.key, ...(date ? { by: 'month' } : {}) }], metrics: [val ? { fn: 'sum', field: val } : { fn: 'count' }], filter: query.filter, limit: 60 };
  const { data, error, isPlaceholderData } = useQuery({ queryKey: ['list', module, 'chart', def], queryFn: () => api.post<any>('/reports/run', { module, def }), enabled: !!def, placeholderData: keepPreviousData });
  const money = val && app.field(module, val)?.type === 'currency', f = (n: number) => (money ? app.fmt.money(n) : app.fmt.num(n)), s = (n: number) => (money ? app.fmt.money(n, undefined, true) : app.fmt.num(n));
  const labels = (data?.rows ?? []).map((r: any) => r.labels[0] || 'Not set'), values = (data?.rows ?? []).map((r: any) => Number(r.values[0] ?? 0));
  return (
    <div style={{ padding: 16 }} className="col g16">
      <div className="row g12 wrap"><Field label="Group by"><Select small value={g?.key} onChange={setGroup} options={by.map((x) => ({ value: x.key, label: x.label }))} /></Field><Field label="Show"><Select small value={val} onChange={setVal} empty={`Number of ${m.plural.toLowerCase()}`} options={nums.map((x) => ({ value: x.key, label: `Total ${x.label.toLowerCase()}` }))} /></Field><Field label="As"><Select small value={type} onChange={(v) => setType(v as ChartType)} options={TYPES.map(([value, label]) => ({ value, label }))} /></Field></div>
      <div className={cx(isPlaceholderData && 'reload')}>{!data ? <Loading error={error} rows={5} /> : <Chart type={type} labels={labels} series={[{ name: val ? app.field(module, val)!.label : m.plural, values }]} format={f} short={s} height={340} label={`${m.plural} by ${g?.label}`} />}</div>
    </div>
  );
}

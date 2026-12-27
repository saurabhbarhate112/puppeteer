import { Table2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cx } from './kit.tsx';

export type ChartType = 'column' | 'bar' | 'line' | 'area' | 'donut' | 'stacked';
export interface Series { name: string; values: (number | null)[] }
export interface ChartProps { type: ChartType; labels: string[]; series: Series[]; format: (n: number) => string; short?: (n: number) => string; onPick?: (index: number, series: number) => void; height?: number; label: string; colors?: (string | undefined)[]; ordered?: boolean }
const HUES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
const hue = (i: number) => HUES[i] ?? 'var(--s0)';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null), [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width))); o.observe(el); return () => o.disconnect(); }, []);
  return [ref, w] as const;
}
/** Round tick values that cover the data, always including zero. */
export function ticks(min: number, max: number, n = 4): number[] {
  const lo = Math.min(0, min), hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
const fold = (labels: string[], series: Series[], max: number) => {
  if (series.length <= max) return { labels, series };
  const total = (s: Series) => s.values.reduce<number>((a, v) => a + Math.abs(v ?? 0), 0), keep = new Set([...series].sort((a, b) => total(b) - total(a)).slice(0, max - 1));
  const rest = series.filter((s) => !keep.has(s));
  return { labels, series: [...series.filter((s) => keep.has(s)), { name: 'Other', values: labels.map((_, i) => rest.reduce((a, s) => a + (s.values[i] ?? 0), 0)) }] };
};
/** Every chart has a table twin, so no value is hidden behind a colour or a pointer. */
export function Chart(p: ChartProps & { table?: boolean }) {
  const [table, setTable] = useState(false);
  if (!p.labels.length || !p.series.length) return <div className="muted center" style={{ padding: 30 }}>No data for this selection</div>;
  return (
    <div className="col g8" style={{ flex: 1 }}>
      {table ? <ChartTable {...p} /> : p.type === 'donut' ? <Donut {...p} /> : p.type === 'bar' && p.series.length === 1 ? <Bars {...p} /> : <Plot {...p} />}
      <button type="button" className="link small row g4 no-print" style={{ marginTop: 'auto', color: 'var(--ink-3)', fontWeight: 400 }} onClick={() => setTable(!table)}><Table2 size={13} />{table ? 'Show chart' : 'Show as table'}</button>
    </div>
  );
}
const ChartTable = ({ labels, series, format }: ChartProps) => <div className="tbl-wrap" style={{ maxHeight: 280 }}><table className="tbl tight"><thead><tr><th />{series.map((s, i) => <th key={i} className="r">{s.name}</th>)}</tr></thead><tbody>{labels.map((l, i) => <tr key={i}><td>{l}</td>{series.map((s, j) => <td key={j} className="r">{s.values[i] === null || s.values[i] === undefined ? '' : format(s.values[i]!)}</td>)}</tr>)}</tbody></table></div>;
export const Legend = ({ items, line }: { items: { name: string; color: string; note?: ReactNode }[]; line?: boolean }) => <div className="legend">{items.map((s) => <span key={s.name}><i className={line ? 'line' : ''} style={{ background: s.color }} />{s.name}{s.note !== undefined && <span className="num" style={{ color: 'var(--ink)' }}>{s.note}</span>}</span>)}</div>;
const Tip = ({ x, y, w, title, rows }: { x: number; y: number; w: number; title: string; rows: { name?: string; color?: string; value: string }[] }) => <div className="tip" style={{ left: x > w / 2 ? undefined : x + 12, right: x > w / 2 ? w - x + 12 : undefined, top: Math.max(0, y) }}><div className="t clip">{title}</div>{rows.map((r, i) => <div key={i} className="l">{r.color && <i style={{ background: r.color }} />}<b>{r.value}</b>{r.name && <span className="muted clip">{r.name}</span>}</div>)}</div>;
const cut = (s: string, px: number) => { const n = Math.max(2, Math.floor(px / 6.2)); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function Plot({ type, labels, series: all, format, short = format, onPick, height = 230, label }: ChartProps) {
  const [ref, w] = useWidth(), [at, setAt] = useState<number | null>(null);
  const { series } = useMemo(() => fold(labels, all, 8), [labels, all]);
  const stacked = type === 'stacked' || (type === 'area' && series.length > 1), line = type === 'line' || type === 'area', n = labels.length;
  const sums = labels.map((_, i) => series.reduce((a, s) => a + Math.max(0, s.values[i] ?? 0), 0));
  const flat = stacked ? sums : series.flatMap((s) => s.values.map((v) => v ?? 0));
  const ts = ticks(Math.min(...flat, 0), Math.max(...flat, 0)), lo = ts[0], hi = ts[ts.length - 1];
  const left = Math.max(28, ...ts.map((t) => short(t).length * 6.4 + 10)), top = 10, bottom = 24, right = 8, iw = Math.max(10, w - left - right), ih = height - top - bottom;
  const y = (v: number) => top + ih - ((v - lo) / (hi - lo)) * ih, band = iw / n, cx0 = (i: number) => (line && n > 1 ? left + (i * iw) / (n - 1) : left + band * (i + 0.5));
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / Math.min(96, Math.max(34, Math.max(...labels.map((l) => l.length)) * 6.6 + 10))))));
  const bw = Math.min(24, Math.max(2, (band * 0.72) / (stacked ? 1 : series.length) - 2)), color = (i: number) => (series.length === 1 ? 'var(--accent)' : hue(i));
  const bar = (x: number, a: number, b: number, end: boolean) => { const t = Math.min(a, b), h = Math.abs(b - a), r = end ? Math.min(4, bw / 2, h) : 0; return b <= a ? `M${x} ${a}V${t + r}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${a}z` : `M${x} ${a}V${b - r}q0 ${r} ${r} ${r}h${bw - 2 * r}q${r} 0 ${r} ${-r}V${a}z`; };
  const base = labels.map(() => 0), areas: { d: string; l: string }[] = [];
  if (line) for (const s of series) { const pts = s.values.map((v, i) => { const from = stacked ? base[i] : 0, to = from + (v ?? 0); if (stacked) base[i] = to; return { x: cx0(i), a: y(from), b: y(to), gap: v === null }; }); const l = pts.map((p, i) => `${i && !pts[i - 1].gap && !p.gap ? 'L' : 'M'}${p.x} ${p.b}`).join(''); areas.push({ l, d: l + [...pts].reverse().map((p) => `L${p.x} ${p.a}`).join('') + 'z' }); }
  const move = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(), x = e.clientX - r.left - left; setAt(Math.max(0, Math.min(n - 1, line && n > 1 ? Math.round((x / iw) * (n - 1)) : Math.floor(x / band)))); };
  return (
    <div className="col g8">
      <div ref={ref} className="chart" style={{ height }} onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {w > 0 && <svg height={height} role="img" aria-label={label}>
          {ts.map((t) => <g key={t}><line className={t === 0 ? 'ax' : 'gl'} x1={left} x2={w - right} y1={y(t)} y2={y(t)} /><text className="tick" x={left - 8} y={y(t) + 4} textAnchor="end">{short(t)}</text></g>)}
          {labels.map((l, i) => i % every === 0 && <text key={i} x={Math.min(Math.max(cx0(i), left), w - 4)} y={height - 6} textAnchor={line && i === 0 && n > 1 ? 'start' : line && i === n - 1 ? 'end' : 'middle'}>{cut(l, Math.max(34, band * every - 6))}</text>)}
          {line ? <>
            {type === 'area' && areas.map((a, i) => <path key={i} d={a.d} fill={color(i)} opacity={stacked ? 0.28 : 0.1} />)}
            {at !== null && <line className="ax" x1={cx0(at)} x2={cx0(at)} y1={top} y2={top + ih} />}
            {areas.map((a, i) => <path key={i} d={a.l} fill="none" stroke={color(i)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
            {series.map((s, i) => { const k = at ?? n - 1, v = s.values[k]; if (v === null || v === undefined) return null; const yy = stacked ? y(series.slice(0, i + 1).reduce((a, q) => a + (q.values[k] ?? 0), 0)) : y(v); return <circle key={i} cx={cx0(k)} cy={yy} r={4} fill={color(i)} stroke="var(--surface)" strokeWidth={2} />; })}
          </> : labels.map((_, i) => { let up = 0; const count = stacked ? 1 : series.length, x0 = cx0(i) - (count * (bw + 2) - 2) / 2; const last = series.findLastIndex((s) => (s.values[i] ?? 0) > 0); return <g key={i} className={cx('mark', at !== null && at !== i && 'dim')}>{series.map((s, j) => { const v = s.values[i]; if (!v) return null; if (stacked) { const a = y(up), b = y(up + v); up += v; return a - b > 0.5 && <path key={j} d={bar(x0, a - (up > v ? 2 : 0) * (a - b > 3 ? 1 : 0), b, j === last)} fill={color(j)} />; } return <path key={j} d={bar(x0 + j * (bw + 2), y(0), y(v), true)} fill={color(j)} />; })}</g>; })}
          {labels.map((l, i) => <rect key={i} className="hit" style={onPick ? undefined : { cursor: 'default' }} x={line ? cx0(i) - (n > 1 ? iw / (n - 1) / 2 : iw / 2) : left + band * i} width={line ? (n > 1 ? iw / (n - 1) : iw) : band} y={top} height={ih + bottom} tabIndex={onPick && n <= 60 ? 0 : -1} role={onPick ? 'button' : undefined} aria-label={`${l}: ${series.map((s) => `${series.length > 1 ? s.name + ' ' : ''}${format(s.values[i] ?? 0)}`).join(', ')}`} onFocus={() => setAt(i)} onBlur={() => setAt(null)} onClick={() => onPick?.(i, 0)} onKeyDown={(e) => { if (e.key === 'Enter') onPick?.(i, 0); }} />)}
        </svg>}
        {at !== null && w > 0 && <Tip x={cx0(at)} y={top} w={w} title={labels[at]} rows={[...series.map((s, i) => ({ name: series.length > 1 ? s.name : undefined, color: series.length > 1 ? color(i) : undefined, value: s.values[at] === null || s.values[at] === undefined ? '–' : format(s.values[at]!) })), ...(stacked && series.length > 1 ? [{ name: 'Total', value: format(sums[at]) }] : [])]} />}
      </div>
      {series.length > 1 && <Legend line={line} items={series.map((s, i) => ({ name: s.name, color: color(i) }))} />}
    </div>
  );
}
/** Ranked horizontal bars: best for names. */
export function Bars({ labels, series, format, onPick, label, colors }: ChartProps) {
  const [ref, w] = useWidth(), v = series[0].values, max = Math.max(...v.map((x) => Math.abs(x ?? 0)), 0) || 1, show = labels.slice(0, 14);
  const name = Math.min(190, Math.max(70, w * 0.32)), val = Math.max(...v.map((x) => format(x ?? 0).length)) * 6.8 + 12;
  return <div ref={ref} className="chart" role="img" aria-label={label}>{w > 0 && show.map((l, i) => <button type="button" key={i} disabled={!onPick} onClick={() => onPick?.(i, 0)} className="row g8" title={`${l}: ${format(v[i] ?? 0)}`} style={{ width: '100%', height: 28, cursor: onPick ? 'pointer' : 'default' }}><span className="clip small muted" style={{ width: name, flex: 'none' }}>{l}</span><span style={{ width: Math.max(2, ((w - name - val - 12) * Math.abs(v[i] ?? 0)) / max), height: 16, background: colors?.[i] ?? 'var(--accent)', borderRadius: '0 4px 4px 0', flex: 'none' }} /><span className="num small nowrap">{format(v[i] ?? 0)}</span></button>)}{labels.length > show.length && <p className="faint small">and {labels.length - show.length} more. See the table.</p>}</div>;
}
function Donut({ labels, series, format, onPick, label }: ChartProps) {
  const [at, setAt] = useState<number | null>(null);
  const parts = useMemo(() => { const raw = labels.map((l, i) => ({ l, v: Math.max(0, series[0].values[i] ?? 0), i })).filter((x) => x.v > 0); if (raw.length <= 6) return raw; const top = [...raw].sort((a, b) => b.v - a.v).slice(0, 5), rest = raw.filter((x) => !top.includes(x)); return [...top, { l: `Other (${rest.length})`, v: rest.reduce((a, x) => a + x.v, 0), i: -1 }]; }, [labels, series]);
  const sum = parts.reduce((a, x) => a + x.v, 0) || 1;
  let a0 = -Math.PI / 2;
  const R = 78, r = 50, pt = (a: number, q: number) => `${90 + Math.cos(a) * q} ${90 + Math.sin(a) * q}`;
  return (
    <div className="row g20 wrap" style={{ justifyContent: 'center' }}>
      <svg width={180} height={180} viewBox="0 0 180 180" role="img" aria-label={label} className="fit">
        {parts.map((p, i) => { const da = (p.v / sum) * Math.PI * 2, a = a0, b = a0 + Math.min(da, Math.PI * 2 - 0.001); a0 += da; return <path key={i} className={cx('mark', at !== null && at !== i && 'dim')} d={`M${pt(a, R)}A${R} ${R} 0 ${da > Math.PI ? 1 : 0} 1 ${pt(b, R)}L${pt(b, r)}A${r} ${r} 0 ${da > Math.PI ? 1 : 0} 0 ${pt(a, r)}Z`} fill={i === 5 && p.i < 0 ? 'var(--s0)' : hue(i)} stroke="var(--surface)" strokeWidth={2} onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)} onClick={() => p.i >= 0 && onPick?.(p.i, 0)} style={{ cursor: onPick && p.i >= 0 ? 'pointer' : 'default' }} />; })}
        <text x={90} y={88} textAnchor="middle" style={{ fontSize: 17, fontWeight: 600, fill: 'var(--ink)', fontFamily: 'var(--font)' }}>{format(at === null ? sum : parts[at].v)}</text><text x={90} y={106} textAnchor="middle" style={{ fontSize: 11, fill: 'var(--ink-2)', fontFamily: 'var(--font)' }}>{at === null ? 'Total' : `${Math.round((parts[at].v / sum) * 100)}%`}</text>
      </svg>
      <div className="col g6" style={{ minWidth: 150, flex: '1 1 150px', maxWidth: 260 }}>{parts.map((p, i) => <div key={i} className="row small" onPointerEnter={() => setAt(i)} onPointerLeave={() => setAt(null)}><i style={{ width: 10, height: 10, borderRadius: 3, background: i === 5 && p.i < 0 ? 'var(--s0)' : hue(i), flex: 'none' }} /><span className="clip grow">{p.l}</span><span className="num">{format(p.v)}</span><span className="num faint" style={{ width: 34, textAlign: 'right' }}>{Math.round((p.v / sum) * 100)}%</span></div>)}</div>
    </div>
  );
}
export function Spark({ values, width = 96, height = 30 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values, 0), hi = Math.max(...values), k = hi - lo || 1, p = values.map((v, i) => [(i * (width - 8)) / (values.length - 1) + 4, height - 4 - ((v - lo) / k) * (height - 8)]);
  return <svg width={width} height={height} aria-hidden><path d={'M' + p.map((q) => q.join(' ')).join('L')} fill="none" stroke="var(--s0)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /><circle cx={p.at(-1)![0]} cy={p.at(-1)![1]} r={3.5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={1.5} /></svg>;
}

import { FolderPlus, Plus, X } from 'lucide-react';
import { useMemo } from 'react';
import { RELATIVE } from '../../../shared/dates.ts';
import { hasRules, kindOf, NO_VALUE, OPS } from '../../../shared/filter.ts';
import { isGroup, type FieldDef, type Filter, type FilterOp, type Rule } from '../../../shared/types.ts';
import { useApp, type App } from '../lib/app.tsx';
import { Button, DateInput, Input, Picker, Select, type Choice } from '../ui/kit.tsx';
import { findRecords, NumberInput, peopleChoices } from './FieldInput.tsx';
import { fromPath, pathLabel } from './values.tsx';

const TAGS = { key: 'tags', type: 'multipicklist', label: 'Tags', options: {} } as unknown as FieldDef;
/** Fields that can be filtered or shown, with those of linked records under their own heading. */
export function fieldChoices(app: App, module: string, o: { linked?: boolean; tags?: boolean; pick?: (f: FieldDef) => boolean } = {}): Choice[] {
  const m = app.mod(module);
  if (!m) return [];
  const ok = o.pick ?? ((f: FieldDef) => !['subform', 'file'].includes(f.type));
  const own: Choice[] = m.fields.filter(ok).map((f) => ({ value: f.key, label: f.label, group: m.label }));
  if (o.tags) own.push({ value: 'tags', label: 'Tags', group: m.label });
  if (o.linked !== false) for (const l of m.fields) if (l.type === 'lookup') { const t = app.mod(l.options.module!); if (t) for (const f of t.fields) if (ok(f) && f.type !== 'related') own.push({ value: `${l.key}.${f.key}`, label: `${l.label}: ${f.label}`, group: l.label }); }
  return own;
}
export const FieldPicker = ({ module, value, onChange, placeholder = 'Choose a field', small, label, ...o }: { label?: string; module: string; value: string | null | undefined; onChange: (v: string) => void; placeholder?: string; small?: boolean; linked?: boolean; tags?: boolean; pick?: (f: FieldDef) => boolean }) => { const app = useApp(); const list = useMemo(() => fieldChoices(app, module, o), [app, module, o.linked, o.tags]); return <Picker label={label} value={value} options={list} labels={value ? { [value]: pathLabel(app, module, value) } : undefined} onChange={onChange} placeholder={placeholder} small={small} />; };

function start(f: FieldDef, field: string): Rule {
  const k = kindOf(f.type, f.options.result), op = f.type === 'related' ? 'not_empty' : OPS[k][0][0];
  return { field, op, ...(op === 'relative' ? { value: 'this_month' } : k === 'choice' || k === 'multi' || k === 'user' || k === 'ref' ? { value: [] } : {}) };
}
export function FilterBuilder({ module, value, onChange, depth = 0, empty }: { module: string; value: Filter | null | undefined; onChange: (f: Filter) => void; depth?: number; empty?: string }) {
  const app = useApp(), f: Filter = value ?? { logic: 'and', rules: [] };
  const set = (i: number, r: Rule | Filter | null) => onChange({ ...f, rules: r ? f.rules.map((x, j) => (j === i ? r : x)) : f.rules.filter((_, j) => j !== i) });
  return (
    <div className="col g8" style={depth ? { borderLeft: '2px solid var(--line-2)', paddingLeft: 12 } : undefined}>
      {!f.rules.length && empty && <p className="muted small">{empty}</p>}
      {f.rules.map((r, i) => (
        <div key={i} className="row top g6">
          <span className="fit small muted" style={{ width: 46, paddingTop: 7, textAlign: 'right' }}>{i === 0 ? 'Where' : i === 1 ? <Select small aria-label="Match" value={f.logic} onChange={(logic) => onChange({ ...f, logic: logic as any })} options={[{ value: 'and', label: 'and' }, { value: 'or', label: 'or' }]} style={{ padding: '0 16px 0 4px', width: 50, backgroundPosition: 'right 3px center' }} /> : f.logic}</span>
          <div className="grow">{isGroup(r) ? <FilterBuilder module={module} value={r} onChange={(g) => set(i, g)} depth={depth + 1} /> : <RuleRow module={module} rule={r} onChange={(x) => set(i, x)} />}</div>
          <Button kind="ghost" size="s" aria-label="Remove condition" icon={<X size={14} />} onClick={() => set(i, null)} />
        </div>
      ))}
      <div className="row g4"><Button size="s" kind="ghost" icon={<Plus size={14} />} onClick={() => { const first = app.mod(module)?.fields.find((x) => !['related', 'subform', 'file'].includes(x.type)) ?? TAGS; onChange({ ...f, rules: [...f.rules, start(first, first.key)] }); }}>Add condition</Button>{depth < 2 && f.rules.length > 0 && <Button size="s" kind="ghost" icon={<FolderPlus size={14} />} onClick={() => onChange({ ...f, rules: [...f.rules, { logic: f.logic === 'and' ? 'or' : 'and', rules: [] }] })}>Add group</Button>}</div>
    </div>
  );
}
function RuleRow({ module, rule, onChange }: { module: string; rule: Rule; onChange: (r: Rule) => void }) {
  const app = useApp(), f = rule.field === 'tags' ? TAGS : fromPath(app, module, rule.field);
  if (!f) return <div className="note-box bad small">This condition uses a field that no longer exists. Remove it.</div>;
  const kind = kindOf(f.type, f.options.result), ops = f.type === 'related' ? OPS.none : OPS[kind];
  const setOp = (op: FilterOp) => { const list = ['any', 'none'].includes(op), was = ['any', 'none'].includes(rule.op); onChange({ field: rule.field, op, ...(NO_VALUE.has(op) ? {} : { value: op === 'relative' ? 'this_month' : /_n$/.test(op) ? (typeof rule.value === 'number' ? rule.value : 30) : list === was && rule.op !== 'relative' && !/_n$/.test(rule.op) ? rule.value : list ? [] : undefined }) }); };
  return (
    <div className="row g6 wrap">
      <div style={{ flex: '1 1 150px', minWidth: 0 }}><FieldPicker label="Field" small module={module} value={rule.field} tags onChange={(k) => { const n = k === 'tags' ? TAGS : fromPath(app, module, k); if (n) onChange(start(n, k)); }} /></div>
      <div style={{ flex: '1 1 130px' }}><Select small aria-label="Condition" value={rule.op} onChange={(o) => setOp(o as FilterOp)} options={ops.map(([value, label]) => ({ value, label }))} /></div>
      {!NO_VALUE.has(rule.op) && <div style={{ flex: '2 1 150px', minWidth: 0 }}><RuleValue f={f} kind={kind} rule={rule} module={rule.field.includes('.') ? app.field(module, rule.field.split('.')[0])!.options.module! : module} onChange={onChange} /></div>}
    </div>
  );
}
function RuleValue({ f, kind, rule, onChange }: { f: FieldDef; kind: string; rule: Rule; module: string; onChange: (r: Rule) => void }) {
  const app = useApp(), v = rule.value, set = (value: any) => onChange({ ...rule, value }), set2 = (value2: any) => onChange({ ...rule, value2 });
  if (rule.op === 'relative') return <Select small aria-label="Period" value={v} onChange={set} options={RELATIVE.map(([value, label]) => ({ value, label }))} />;
  if (/_n$/.test(rule.op)) return <div className="row g6"><NumberInput small aria-label="Days" value={v} onChange={set} /><span className="muted small">days</span></div>;
  if (kind === 'date' || kind === 'datetime') return <div className="row g6"><DateInput small aria-label="Date" value={v} onChange={set} />{rule.op === 'date_between' && <><span className="muted small">and</span><DateInput small aria-label="End date" value={rule.value2} onChange={set2} /></>}</div>;
  if (kind === 'number') return <div className="row g6"><NumberInput small aria-label="Value" value={v} onChange={set} />{rule.op === 'between' && <><span className="muted small">and</span><NumberInput small aria-label="Highest value" value={rule.value2} onChange={set2} /></>}</div>;
  if (kind === 'choice' || kind === 'multi') return <Picker many label="Values" value={v ?? []} onChange={(x) => set(x)} options={f.key === 'tags' ? app.tags.map((t) => ({ value: t.name, label: t.name, color: t.color })) : f.module === 'deals' && f.key === 'stage' ? [...new Map(app.pipelines.flatMap((p) => p.stages).map((s) => [s.name, { value: s.name, label: s.name, color: s.color }])).values()] : f.module === 'deals' && f.key === 'pipeline' ? app.pipelines.map((p) => ({ value: p.name, label: p.name })) : (f.options.options ?? []).map((o) => ({ value: o.value, label: o.value, color: o.color })) } />;
  if (kind === 'user') return <Picker many label="People" value={v ?? []} onChange={(x) => set(x)} options={peopleChoices(app, true)} />;
  if (kind === 'ref') return <Picker many label="Records" value={v ?? []} onChange={(value, c) => onChange({ ...rule, value, value2: { names: { ...rule.value2?.names, ...(c ? { [c.value]: c.label } : {}) } } })} load={findRecords(f.options.module!)} labels={rule.value2?.names} />;
  return <Input small aria-label="Text" value={v} onChange={set} maxLength={500} />;
}
/** Rules that are complete enough to run. */
export function ready(f: Filter | null | undefined): Filter {
  const ok = (r: Rule): boolean => NO_VALUE.has(r.op) || (Array.isArray(r.value) ? r.value.length > 0 : r.value !== undefined && r.value !== null && r.value !== '') && (!['between', 'date_between'].includes(r.op) || (r.value2 !== undefined && r.value2 !== null && r.value2 !== ''));
  const walk = (g: Filter): Filter => ({ logic: g.logic, rules: g.rules.map((r) => (isGroup(r) ? walk(r) : r)).filter((r) => (isGroup(r) ? hasRules(r) : r.field && ok(r))) });
  return f ? walk(f) : { logic: 'and', rules: [] };
}
/** “Industry is any of Retail and Amount is more than 500”. */
export function describeFilter(app: App, module: string, f: Filter | null | undefined): string {
  if (!hasRules(f)) return 'All records';
  const one = (r: Rule): string => {
    const fd = r.field === 'tags' ? TAGS : fromPath(app, module, r.field);
    if (!fd) return '(missing field)';
    const k = kindOf(fd.type, fd.options.result), op = (OPS[k].find(([o]) => o === r.op)?.[1] ?? r.op), name = pathLabel(app, module, r.field);
    if (NO_VALUE.has(r.op)) return `${name} ${op}`;
    const show = (v: any): string => (Array.isArray(v) ? v.map(show).join(', ') : v === 'me' ? 'me' : k === 'user' ? app.person(v) : k === 'ref' ? r.value2?.names?.[v] ?? `#${v}` : k === 'date' || k === 'datetime' ? app.fmt.date(v) : fd.type === 'currency' ? app.fmt.money(v) : String(v ?? '…'));
    if (r.op === 'relative') return `${name} is ${RELATIVE.find(([x]) => x === r.value)?.[1].toLowerCase()}`;
    if (/_n$/.test(r.op)) return `${name} ${op.replace('…', String(r.value))}`;
    return `${name} ${op} ${show(r.value)}${['between', 'date_between'].includes(r.op) ? ` and ${show(r.value2)}` : ''}`;
  };
  return f!.rules.map((r) => (isGroup(r) ? `(${describeFilter(app, module, r)})` : one(r))).join(` ${f!.logic} `);
}

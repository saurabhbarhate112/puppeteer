import { useState } from 'react';
import type { FieldDef } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { touched, useApp } from '../lib/app.tsx';
import { Button, fail, Field, Popover, toast } from '../ui/kit.tsx';
import { FieldInput } from './FieldInput.tsx';

/** Types that are chosen in one step and saved straight away. */
const INSTANT = new Set(['picklist', 'lookup', 'user', 'boolean']);
export const canQuick = (f: FieldDef) => !f.readonly && f.access !== 'readonly' && !['formula', 'rollup', 'autonumber', 'subform', 'file'].includes(f.type);
export async function saveField(module: string, rec: any, values: Record<string, any>, undo = true) {
  const before = Object.fromEntries(Object.keys(values).map((k) => [k, k === 'related' ? rec.related : rec[k] ?? null]));
  const r = await api.patch(`/records/${module}/${rec.id}`, { values }, { form: true });
  touched(module, rec.id);
  if (undo) toast('Saved', { action: { label: 'Undo', run: async () => { await api.patch(`/records/${module}/${rec.id}`, { values: before }); touched(module, rec.id); } } });
  return r.record;
}
/** Change one field without opening the whole form. */
export function QuickEdit({ module, rec, f, anchor, onClose, onSaved }: { module: string; rec: any; f: FieldDef; anchor: HTMLElement; onClose: () => void; onSaved?: (r: any) => void }) {
  const app = useApp(), [v, setV] = useState<any>(rec), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [refs, setRefs] = useState(rec._refs);
  const save = async (value: any) => {
    if (busy) return;
    const was = f.type === 'related' ? rec.related : rec[f.key];
    if (JSON.stringify(value ?? null) === JSON.stringify(was ?? null) || (value === '' && !was)) return onClose();
    setBusy(true); setErr('');
    try { const r = await saveField(module, rec, { [f.key]: value }); onSaved?.(r); onClose(); }
    catch (e) { const a = e as ApiError; setBusy(false); const msg = a.fields?.[f.key] ?? a.message; if (INSTANT.has(f.type)) { fail(a); onClose(); } else setErr(msg); }
  };
  return (
    <Popover anchor={anchor} onClose={() => (f.type === 'multipicklist' ? save(v[f.key]) : onClose())} width={f.type === 'textarea' || f.type === 'related' ? 420 : 290} label={`Edit ${f.label}`}>
      <form style={{ padding: 12 }} className="col g12" onSubmit={(e) => { e.preventDefault(); save(f.type === 'related' ? v.related : v[f.key]); }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(v[f.key]); } }}>
        <Field label={f.label} error={err} hint={f.help || undefined}><FieldInput f={f} values={v} refs={refs} autoFocus quick={['picklist', 'lookup', 'user'].includes(f.type)} onDone={undefined} onChange={(x, name) => { setV({ ...v, [f.type === 'related' ? 'related' : f.key]: x }); if (name) setRefs({ ...refs, [f.key]: name }); if (INSTANT.has(f.type)) save(x); }} /></Field>
        {!INSTANT.has(f.type) && <div className="row end"><Button size="s" onClick={onClose}>Cancel</Button><Button size="s" kind="primary" type="submit" busy={busy}>Save</Button></div>}
      </form>
      <span className="sr">{app.mod(module)?.label}</span>
    </Popover>
  );
}

import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api, ApiError } from '../lib/api.ts';
import { useApp } from '../lib/app.tsx';
import { Act, Button, Check, Dialog, fail, Field, Pop, TextArea, toast } from '../ui/kit.tsx';
import { FieldInput, PersonPicker } from './FieldInput.tsx';

/** One step of a guided process: asks for what the step needs, then moves the record on. */
export function Step({ module, rec, step, onClose, done }: { module: string; rec: any; step: any; onClose: () => void; done: () => void }) {
  const app = useApp(), keys = [...new Set<string>([...(step.required ?? []), ...(step.optional ?? [])])], [v, setV] = useState<any>({ ...rec }), [touched, setTouched] = useState<Set<string>>(new Set()), [refs, setRefs] = useState(rec._refs), [ticks, setTicks] = useState<string[]>([]), [note, setNote] = useState(''), [errors, setErrors] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const missing = (step.checklist ?? []).filter((c: string) => !ticks.includes(c)).length;
  const go = async () => {
    setBusy(true);
    try { await api.post(`/records/${module}/${rec.id}/transition`, { transition: step.id, values: Object.fromEntries(keys.filter((k) => touched.has(k)).map((k) => [k, v[k] ?? null])), note: note || undefined, checked: ticks }); toast(`${step.name}: done`); done(); onClose(); }
    catch (e) { setBusy(false); if (e instanceof ApiError && Object.keys(e.fields).length) setErrors(e.fields); else fail(e); }
  };
  return (
    <Dialog title={step.name} wide="m" onClose={onClose} busy={busy} onSubmit={go} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={missing > 0 || (step.needNote && !note.trim())}>{step.name}</Button></>}>
      <div className="col g16">
        {step.message && <p className="pre">{step.message}</p>}
        {!keys.length && !step.checklist?.length && !step.needNote && <p className="muted">Moves this from “{rec[app.field(module, 'stage') ? 'stage' : 'status'] ?? 'the current step'}” to “{step.to}”.</p>}
        {keys.length > 0 && <div className="fields">{keys.map((k) => { const f = app.field(module, k); return f && <Field key={k} label={f.label} required={step.required?.includes(k)} error={errors[k]} full={['textarea', 'subform', 'related'].includes(f.type)}><FieldInput f={f} values={v} refs={refs} onChange={(x, name) => { setV({ ...v, [k]: x }); setTouched(new Set(touched).add(k)); if (name) setRefs({ ...refs, [k]: name }); }} /></Field>; })}</div>}
        {step.checklist?.length > 0 && <div className="col g8"><span className="label">Before you continue</span>{step.checklist.map((c: string) => <Check key={c} checked={ticks.includes(c)} onChange={(on) => setTicks(on ? [...ticks, c] : ticks.filter((x) => x !== c))}>{c}</Check>)}</div>}
        <Field label="Note" required={step.needNote}><TextArea value={note} onChange={setNote} rows={3} placeholder={step.needNote ? 'Required for this step' : 'Optional'} /></Field>
      </div>
    </Dialog>
  );
}
/** Approval banner: who it waits for, and the decision buttons for that person. */
export function Decide({ a, done }: { a: any; done: () => void }) {
  const app = useApp();
  return (
    <div className="note-box warn mb16 row wrap g12"><ShieldCheck size={18} /><div className="grow" style={{ minWidth: 200 }}><div className="med">{a.mine ? 'Waiting for your approval' : `Waiting for ${a.waitingFor.join(', ') || 'approval'}`}</div><div className="small muted">{a.process}{a.steps > 1 ? `, step ${a.step} of ${a.steps}${a.stepName ? ` (${a.stepName})` : ''}` : ''}. Asked by {a.requestedBy} {app.fmt.ago(a.at)}.</div></div><Decision id={a.id} mine={a.mine} canRecall={a.canRecall} done={done} /></div>
  );
}
export function Decision({ id, mine, canRecall, done }: { id: number; mine: boolean; canRecall?: boolean; done: () => void }) {
  const [text, setText] = useState(''), [to, setTo] = useState<number | null>(null);
  const send = async (decision: string, close?: () => void) => { await api.post(`/approvals/${id}`, { decision, comment: text, ...(decision === 'delegate' ? { delegateTo: to } : {}) }); toast(({ approve: 'Approved', reject: 'Rejected', delegate: 'Passed on', recall: 'Request withdrawn' } as any)[decision]); close?.(); done(); };
  return <div className="row g6 wrap">{mine && <><Act size="s" kind="primary" run={() => send('approve')}>Approve</Act><Pop align="end" width={320} label="Reject" button={(p) => <Button size="s" {...p}>Reject</Button>}>{(close) => <div style={{ padding: 12 }} className="col g12"><Field label="Why?" hint="The person who asked will see this."><TextArea value={text} onChange={setText} autoFocus rows={3} /></Field><div className="row end"><Act size="s" kind="danger" run={() => send('reject', close)}>Reject</Act></div></div>}</Pop><Pop align="end" width={300} label="Pass on" button={(p) => <Button size="s" {...p}>Pass on</Button>}>{(close) => <div style={{ padding: 12 }} className="col g12"><Field label="Who should decide instead?"><PersonPicker value={to} onChange={setTo} /></Field><div className="row end"><Act size="s" kind="primary" disabled={!to} run={() => send('delegate', close)}>Pass on</Act></div></div>}</Pop></>}{canRecall && !mine && <Act size="s" run={() => send('recall')}>Withdraw request</Act>}</div>;
}

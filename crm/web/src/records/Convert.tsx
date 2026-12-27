import { useState } from 'react';
import { useLocation } from 'wouter';
import { addMonths } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { touched, useApp, useGet, useToday } from '../lib/app.tsx';
import { Button, Check, DateInput, Dialog, fail, Field, Input, Loading, Radio, Select, toast } from '../ui/kit.tsx';
import { NumberInput } from './FieldInput.tsx';

/** Turn a lead into a contact and a company, with a deal if there is one. */
export default function Convert({ rec, onClose }: { rec: any; onClose: () => void }) {
  const app = useApp(), [, go] = useLocation(), today = useToday(), { data, error } = useGet<any>(`/leads/${rec.id}/conversion`, { stale: 0 });
  const pipes = app.pipelines, start = pipes.find((p) => p.isDefault) ?? pipes[0], deals = app.perms('deals').create && !!start;
  const [v, setV] = useState({ account: 'auto', contact: 'auto', deal: deals, dealName: `${rec.company || rec.name}`, amount: null as number | null, closeDate: addMonths(today, 1), pipeline: start?.name, stage: start?.stages[0]?.name }), [busy, setBusy] = useState(false);
  if (!data) return <Dialog title="Convert lead" onClose={onClose}><Loading error={error} /></Dialog>;
  const acc = v.account === 'auto' ? String(data.accounts[0]?.id ?? 'new') : v.account, con = v.contact === 'auto' ? String(data.contacts[0]?.id ?? 'new') : v.contact, pipe = pipes.find((p) => p.name === v.pipeline);
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/leads/${rec.id}/convert`, { accountId: acc === 'new' ? null : Number(acc), contactId: con === 'new' ? null : Number(con), createDeal: v.deal, ...(v.deal ? { dealName: v.dealName || undefined, amount: v.amount, closeDate: v.closeDate || undefined, pipeline: v.pipeline, stage: v.stage } : {}) });
      touched('leads', rec.id); for (const m of ['contacts', 'accounts', 'deals']) touched(m);
      toast('Lead converted'); onClose(); go(r.dealId ? `/m/deals/${r.dealId}` : `/m/contacts/${r.contactId}`);
    } catch (e) { fail(e); setBusy(false); }
  };
  return (
    <Dialog title={`Convert ${rec.name}`} wide="m" onClose={onClose} busy={busy} onSubmit={run} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Convert</Button></>}>
      <div className="col g20">
        <p className="muted">Notes, emails, files and tasks move along with the lead.</p>
        <Field label="Contact">{data.contacts.length ? <Radio name="contact" value={con} onChange={(contact) => setV({ ...v, contact })} options={[...data.contacts.map((c: any) => ({ value: String(c.id), label: `Use ${c.name}`, help: 'Same email address' })), { value: 'new', label: `Create a new contact: ${rec.name}` }]} /> : <div>New contact: <b className="med">{rec.name}</b></div>}</Field>
        <Field label="Company">{rec.company ? (data.accounts.length ? <Radio name="account" value={acc} onChange={(account) => setV({ ...v, account })} options={[...data.accounts.map((c: any) => ({ value: String(c.id), label: `Use ${c.name}`, help: 'Same name' })), { value: 'new', label: `Create a new company: ${rec.company}` }]} /> : <div>New company: <b className="med">{rec.company}</b></div>) : <span className="muted">This lead has no company, so none is created.</span>}</Field>
        {deals && <div className="col g12"><Check checked={v.deal} onChange={(deal) => setV({ ...v, deal })}>Create a deal as well</Check>
          {v.deal && <div className="fields"><Field label="Deal name" full><Input value={v.dealName} onChange={(dealName) => setV({ ...v, dealName })} maxLength={250} /></Field><Field label="Amount"><NumberInput value={v.amount} symbol={app.org.currency} onChange={(amount) => setV({ ...v, amount })} /></Field><Field label="Expected close date"><DateInput value={v.closeDate} onChange={(closeDate) => setV({ ...v, closeDate })} /></Field>{pipes.length > 1 && <Field label="Pipeline"><Select value={v.pipeline} onChange={(pipeline) => setV({ ...v, pipeline, stage: pipes.find((p) => p.name === pipeline)!.stages[0].name })} options={pipes.map((p) => p.name)} /></Field>}<Field label="Stage"><Select value={v.stage} onChange={(stage) => setV({ ...v, stage })} options={(pipe?.stages ?? []).filter((s) => s.kind === 'open').map((s) => s.name)} /></Field></div>}</div>}
      </div>
    </Dialog>
  );
}

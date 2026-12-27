import { Check as Tick, Plus, Sparkles, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { api } from '../lib/api.ts';
import { touched, useApp, useGet, useToday } from '../lib/app.tsx';
import { Act, ask, attempt, Avatar, Button, Card, CopyField, DateInput, Dialog, Empty, fail, Field, Input, Loading, Menu, Picker, plural, Select, Skeleton, Tag, TextArea, toast } from '../ui/kit.tsx';
import { NumberInput, PersonPicker, RecordPicker } from './FieldInput.tsx';

type P = { module: string; id: number; d: any; done: () => void; panel: string | null; setPanel: (p: string | null) => void };
/** Side cards that only some records have. Each is hidden until there is something to say. */
export default function Panels(p: P) {
  const { module, d, done, panel, setPanel, id } = p, app = useApp(), r = d.record;
  return (
    <>
      {d.prediction && <Chance d={d.prediction} />}
      {module === 'invoices' && <Payments {...p} />}
      {d.link && <LinkCard link={d.link} module={module} id={id} done={done} edit={d.canEdit} />}
      {module === 'deals' && <People {...p} />}
      <Team {...p} />
      <Sequences {...p} />
      {module === 'contacts' && app.can.portal && <Portal {...p} />}
      {d.stages?.length > 1 && <History stages={d.stages} />}
      {panel === 'link' && <LinkDialog module={module} id={id} rec={r} onClose={() => { setPanel(null); done(); }} />}
      {panel === 'summary' && <Summary module={module} id={id} onClose={() => setPanel(null)} />}
      {panel === 'privacy' && <Privacy module={module} rec={r} onClose={() => setPanel(null)} />}
    </>
  );
}
function Chance({ d }: { d: any }) {
  const { fmt } = useApp(), word = d.level === 'high' ? 'Good' : d.level === 'medium' ? 'Fair' : 'Low';
  return <Card title="Chance to win" actions={<Tag color={d.level === 'high' ? 'green' : d.level === 'medium' ? 'amber' : 'red'}>{word}</Tag>}><div className="row g12"><span style={{ fontSize: 24, fontWeight: 600 }}>{d.chance}%</span><div className="bar grow"><i style={{ width: `${d.chance}%` }} /></div></div><ul className="col g6 mt12 small">{d.reasons.map((x: any, i: number) => <li key={i} className="row top g8">{x.good ? <ThumbsUp size={14} className="good" style={{ marginTop: 2 }} /> : <ThumbsDown size={14} className="bad" style={{ marginTop: 2 }} />}<span>{x.text}</span></li>)}</ul>{d.next && <div className="note-box mt12 small"><b className="med">Suggested next step.</b> {typeof d.next === 'string' ? d.next : d.next.text}</div>}{d.bestTime && <p className="muted small mt8">Best time to reach them: {typeof d.bestTime === 'string' ? d.bestTime : d.bestTime.text}</p>}<span className="sr">{fmt.num(d.chance)}</span></Card>;
}
function Payments({ d, id, done }: P) {
  const app = useApp(), today = useToday(), r = d.record, [open, setOpen] = useState(false), list = d.payments as any[], can = d.canEdit && r.balance > 0 && r.status !== 'Cancelled', [v, setV] = useState<any>({}), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api.post(`/invoices/${id}/payments`, { amount: v.amount, paid_on: v.paid_on, method: v.method, reference: v.reference }); toast('Payment recorded'); setOpen(false); done(); } catch (e) { fail(e); } setBusy(false); };
  if (!list.length && !can) return null;
  return (
    <Card title="Payments" actions={can && <Button size="s" icon={<Plus size={14} />} onClick={() => { setV({ amount: r.balance, paid_on: today, method: 'Bank transfer', reference: '' }); setOpen(true); }}>Record payment</Button>}>
      <div className="row between"><span className="muted">Still open</span><span className="num strong">{app.fmt.exact(r.balance, r.currency)}</span></div>
      {list.length > 0 && <div className="rows flush mt8">{list.map((x) => <div key={x.id}><span className="grow"><span className="num med">{app.fmt.exact(x.amount, r.currency)}</span><span className="muted small" style={{ display: 'block' }}>{[app.fmt.date(x.paid_on), x.method, x.reference].filter(Boolean).join(' · ')}</span></span>{d.canEdit && <Button size="s" kind="ghost" aria-label="Remove payment" icon={<Trash2 size={14} />} onClick={async () => { if (await ask({ title: 'Remove this payment?', body: 'The invoice shows the amount as open again.', yes: 'Remove', danger: true })) attempt(async () => { await api.del(`/payments/${x.id}`); done(); }); }} />}</div>)}</div>}
      {open && <Dialog title="Record a payment" wide="s" onClose={() => setOpen(false)} busy={busy} onSubmit={save} foot={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Record</Button></>}><div className="col g16"><Field label="Amount"><NumberInput value={v.amount} symbol={r.currency} autoFocus onChange={(amount) => setV({ ...v, amount })} /></Field><Field label="Received on"><DateInput value={v.paid_on} onChange={(paid_on) => setV({ ...v, paid_on })} /></Field><Field label="How"><Select value={v.method} onChange={(method) => setV({ ...v, method })} options={['Bank transfer', 'Card', 'Cash', 'Cheque', 'PayPal', 'Other']} /></Field><Field label="Reference"><Input value={v.reference} onChange={(reference) => setV({ ...v, reference })} maxLength={120} /></Field></div></Dialog>}
    </Card>
  );
}
function LinkCard({ link, module, id, done, edit }: { link: any; module: string; id: number; done: () => void; edit: boolean }) {
  const { fmt, org } = useApp(), url = `${org.baseUrl || location.origin}/q/${link.token}`;
  return <Card title="Customer link" actions={edit && <Button size="s" kind="ghost" onClick={async () => { if (await ask({ title: 'Switch off this link?', body: 'The customer can no longer open it. You can make a new one later.', yes: 'Switch off', danger: true })) attempt(async () => { await api.del(`/records/${module}/${id}/link`); done(); }); }}>Switch off</Button>}><div className="col g8"><CopyField value={url} /><span className="small muted">{link.views ? `Opened ${plural(link.views, 'time')}, last ${fmt.ago(link.viewed_at)}` : 'Not opened yet'}</span>{link.decision && <Tag color={link.decision === 'accepted' ? 'green' : 'red'}>{link.decision === 'accepted' ? 'Accepted' : 'Declined'} by {link.decided_by}, {fmt.date(link.decided_at)}</Tag>}</div></Card>;
}
function LinkDialog({ module, id, rec, onClose }: { module: string; id: number; rec: any; onClose: () => void }) {
  const [url, setUrl] = useState(''), [e, setE] = useState<unknown>(null);
  useEffect(() => { api.post(`/records/${module}/${id}/link`).then((r) => setUrl(r.url), setE); }, []);
  return <Dialog title="Link for the customer" wide="m" onClose={onClose} foot={<><a className="btn" href={url} target="_blank" rel="noopener">Open</a><Button kind="primary" onClick={onClose}>Done</Button></>}>{url ? <div className="col g12"><p className="muted">Anyone with this link can see {rec.number}, download the PDF{module === 'quotes' ? ' and accept or decline it' : ''}. You are told when it is opened.</p><CopyField value={url} />{/^https?:\/\/(localhost|127\.|192\.168\.|10\.)/.test(url) && <p className="note-box warn small">This address only works inside your own network. To let customers open links, set your public address in Settings → Company.</p>}</div> : <Loading error={e} rows={2} />}</Dialog>;
}
const ROLES = ['Decision maker', 'Influencer', 'Technical contact', 'Buyer', 'User', 'Finance', 'Legal', 'Opponent'];
function People({ d, id, done }: P) {
  const list = (d.roles ?? []) as any[], [add, setAdd] = useState<any>(null), save = (l: any[]) => attempt(async () => { await api.put(`/records/deals/${id}/roles`, l.map((x) => ({ contact_id: x.contact_id, role: x.role }))); done(); });
  if (!list.length && !d.canEdit) return null;
  return (
    <Card title="People involved" actions={d.canEdit && <Button size="s" kind="ghost" icon={<Plus size={14} />} onClick={() => setAdd({ role: ROLES[0] })}>Add</Button>}>
      {!list.length ? <p className="muted small">Who decides, who signs, who uses it? Add the contacts behind this deal.</p> : <div className="rows flush">{list.map((c) => <div key={c.contact_id}><Avatar name={c.name} /><span className="grow"><Link href={`/m/contacts/${c.contact_id}`} className="med">{c.name}</Link><span className="muted small" style={{ display: 'block' }}>{[c.role, c.title].filter(Boolean).join(' · ')}</span></span>{d.canEdit && <Menu label="Role" button={(p) => <Button size="s" kind="ghost" {...p}>Change</Button>} items={[...ROLES.map((role) => ({ label: role, on: role === c.role, onClick: () => save(list.map((x) => (x === c ? { ...x, role } : x))) })), { sep: true }, { label: 'Remove', danger: true, onClick: () => save(list.filter((x) => x !== c)) }]} />}</div>)}</div>}
      {add && <Dialog title="Add a person" wide="s" onClose={() => setAdd(null)} onSubmit={async () => { if (add.id && (await save([...list.filter((x) => x.contact_id !== add.id), { contact_id: add.id, role: add.role }]))) setAdd(null); }} foot={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button kind="primary" type="submit" disabled={!add.id}>Add</Button></>}><div className="col g16"><Field label="Contact"><RecordPicker module="contacts" value={add.id} name={add.name} prefill={d.record.account_id ? { account_id: d.record.account_id, _refs: { account_id: d.record._refs?.account_id } } : undefined} onChange={(cid, name) => setAdd({ ...add, id: cid, name })} /></Field><Field label="Role"><Select value={add.role} onChange={(role) => setAdd({ ...add, role })} options={ROLES} /></Field></div></Dialog>}
    </Card>
  );
}
/** Colleagues who work on this record, even if they could not see it otherwise. */
function Team({ module, id, d, done }: P) {
  const app = useApp(), list = d.members as any[], deal = module === 'deals', [edit, setEdit] = useState<any[] | null>(null), [busy, setBusy] = useState(false), share = (edit ?? []).reduce((n, x) => n + (x.split || 0), 0);
  if (app.people.length < 2 || (!list.length && !d.canEdit) || ['tasks', 'meetings', 'calls', 'price_books', 'solutions', 'products'].includes(module)) return null;
  return (
    <Card title={deal ? 'Deal team' : 'Shared with'} actions={d.canEdit && <Button size="s" kind="ghost" icon={list.length ? undefined : <Plus size={14} />} onClick={() => setEdit(list.length ? list : [{ user_id: null, access: 'edit', role: '', split: 0 }])}>{list.length ? 'Change' : 'Add'}</Button>}>
      {!list.length ? <p className="muted small">Bring in colleagues so they can see or edit this too.</p> : <div className="rows flush">{list.map((x) => <div key={x.user_id}><Avatar name={x.name} /><span className="grow"><span className="med">{x.name}</span><span className="muted small" style={{ display: 'block' }}>{[x.role, x.access === 'edit' ? 'can edit' : 'can view', x.split ? `${x.split}% of the revenue` : ''].filter(Boolean).join(' · ')}</span></span></div>)}</div>}
      {edit && <Dialog title={deal ? 'Deal team' : 'Share this record'} wide="l" onClose={() => setEdit(null)} busy={busy} onSubmit={async () => { setBusy(true); if (await attempt(async () => { await api.put(`/records/${module}/${id}/members`, edit.filter((x) => x.user_id).map((x) => ({ user_id: x.user_id, access: x.access, role: x.role ?? '', split: x.split ?? 0 }))); done(); }, 'Saved')) setEdit(null); setBusy(false); }} foot={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>Save</Button></>}>
        <div className="col g12">{edit.map((x, i) => { const set = (y: any) => setEdit(edit.map((z, j) => (j === i ? { ...z, ...y } : z))); return <div key={i} className="row g8 wrap"><div style={{ flex: '2 1 190px' }}><PersonPicker value={x.user_id} onChange={(user_id) => set({ user_id })} /></div><div style={{ flex: '1 1 110px' }}><Select aria-label="Access" value={x.access} onChange={(access) => set({ access })} options={[{ value: 'edit', label: 'Can edit' }, { value: 'read', label: 'Can view' }]} /></div><div style={{ flex: '1 1 140px' }}><Input aria-label="Role" value={x.role} placeholder="Role, optional" maxLength={60} onChange={(role) => set({ role })} /></div>{deal && <div style={{ width: 90 }}><NumberInput aria-label="Share of the revenue" value={x.split || null} symbol="%" onChange={(split) => set({ split: split ?? 0 })} /></div>}<Button kind="ghost" aria-label="Remove" icon={<X size={15} />} onClick={() => setEdit(edit.filter((_, j) => j !== i))} /></div>; })}<div><Button size="s" icon={<Plus size={14} />} onClick={() => setEdit([...edit, { user_id: null, access: 'edit', role: '', split: 0 }])}>Add person</Button></div>{deal && <p className={share > 100 ? 'bad small' : 'muted small'}>{share ? `${share}% goes to the team, ${Math.max(0, 100 - share)}% to ${app.person(d.record.owner_id)}. This counts in the forecast and team results.` : 'Give people a share of the revenue if it should count towards their results.'}</p>}</div>
      </Dialog>}
    </Card>
  );
}
function Sequences({ module, id, d, done }: P) {
  const app = useApp(), list = d.cadences as any[], { data } = useGet<any[]>(['leads', 'contacts', 'deals'].includes(module) || list.length ? '/cadences' : null, { stale: 60000 }), free = (data ?? []).filter((c) => c.module === module && c.active && !list.some((x) => x.cadence_id === c.id));
  if (!list.length && (!free.length || !d.canEdit)) return null;
  return <Card title="Follow-up sequence" actions={d.canEdit && free.length > 0 && <Menu label="Start a sequence" button={(p) => <Button size="s" kind="ghost" icon={<Plus size={14} />} {...p}>Start</Button>} items={free.map((c) => ({ label: c.name, onClick: async () => { await api.post(`/records/${module}/${id}/cadence`, { cadenceId: c.id }); toast(`${c.name} started`); done(); } }))} />}>{!list.length ? <p className="muted small">Send a planned series of emails and tasks. It stops when they reply.</p> : <div className="rows flush">{list.map((c) => <div key={c.id}><span className="grow"><span className="med">{c.name}</span><span className="muted small" style={{ display: 'block' }}>Step {Math.min(c.step + 1, c.steps)} of {c.steps}{c.next_at && `, ${app.fmt.ago(c.next_at)}`}</span></span>{d.canEdit && <Act size="s" run={async () => { await api.post(`/records/${module}/${id}/cadence`, { cadenceId: c.cadence_id, stop: true }); toast('Stopped'); done(); }}>Stop</Act>}</div>)}</div>}</Card>;
}
function Portal({ id, d, done }: P) {
  const app = useApp(), u = d.portal, email = d.record.email, [url, setUrl] = useState('');
  return <Card title="Customer portal"><div className="col g8">{u ? <><span className="row g6"><Tag color={u.joined ? 'green' : 'amber'}>{u.joined ? 'Active' : 'Invited'}</Tag><span className="muted small">{u.last_login_at ? `Last there ${app.fmt.ago(u.last_login_at)}` : 'Not signed in yet'}</span></span>{d.canEdit && <div className="row"><Act size="s" run={async () => { const r = await api.post(`/contacts/${id}/portal`); setUrl(r.url); toast(r.emailed ? 'Invitation sent again' : 'Copy the link and send it yourself'); }}>Send again</Act><Act size="s" run={async () => { await api.del(`/contacts/${id}/portal`); toast('Access removed'); done(); }}>Remove access</Act></div>}</> : <><p className="muted small">Let this person follow their quotes, invoices and cases online.</p>{d.canEdit && <div><Act size="s" disabled={!email} run={async () => { const r = await api.post(`/contacts/${id}/portal`); setUrl(r.url); toast(r.emailed ? `Invitation sent to ${email}` : 'Copy the link and send it yourself'); done(); }}>{email ? 'Invite' : 'Add an email address first'}</Act></div>}</>}{url && <CopyField value={url} />}</div></Card>;
}
function History({ stages }: { stages: any[] }) {
  const { fmt } = useApp(), long = (s: number) => (s < 3600 ? 'under an hour' : s < 86400 ? plural(Math.round(s / 3600), 'hour') : plural(Math.round(s / 86400), 'day'));
  return <Card title="Stage history"><div className="rows flush">{[...stages].reverse().map((s, i) => <div key={i} style={{ padding: '7px 0' }}><span className="grow clip">{s.stage}</span><span className="muted small nowrap">{s.seconds !== null && s.seconds !== undefined ? long(s.seconds) : 'now'}</span><span className="faint small nowrap num">{fmt.date(s.at)}</span></div>)}</div></Card>;
}
function Summary({ module, id, onClose }: { module: string; id: number; onClose: () => void }) {
  const [t, setT] = useState<string | null>(null), [e, setE] = useState<unknown>(null);
  useEffect(() => { api.post('/assistant/summary', { module, id }).then((r) => setT(r.text), setE); }, []);
  return <Dialog title={<span className="row"><Sparkles size={16} />Summary</span>} label="Summary" wide="m" onClose={onClose} foot={<>{t && <Act run={async () => { await api.post(`/records/${module}/${id}/notes`, { body: t }); touched(module, id); toast('Saved as a note'); onClose(); }}>Save as note</Act>}<Button kind="primary" onClick={onClose}>Close</Button></>}>{t ? <div className="pre">{t}</div> : e ? <Loading error={e} /> : <Skeleton rows={4} />}<p className="faint small mt16">Written by AI from this record. Check it before you rely on it.</p></Dialog>;
}
/** Consent, a copy of someone's data, and erasure: what privacy law asks for. */
function Privacy({ module, rec, onClose }: { module: string; rec: any; onClose: () => void }) {
  const app = useApp(), path = `/records/${module}/${rec.id}`, { data, error, refetch } = useGet<any[]>(`${path}/consents`, { stale: 0 }), [v, setV] = useState({ purpose: 'Email marketing', basis: 'Consent', note: '' });
  const add = async (status: string) => { await api.post(`${path}/consents`, { ...v, status }); refetch(); touched(module, rec.id); toast('Recorded'); setV({ ...v, note: '' }); };
  return (
    <Dialog title="Privacy and consent" wide="l" onClose={onClose} foot={<><Act kind="danger" run={async () => { if ((await ask({ title: `Erase personal data of ${rec.name}?`, body: 'Name, contact details, notes and emails are removed for good. Deals and invoices stay, without the person. This cannot be undone.', yes: 'Erase', danger: true, input: { label: 'Type ERASE to confirm', match: 'ERASE' } })) === 'ERASE') { await api.post(`${path}/erase`, { confirm: 'ERASE' }); touched(module, rec.id); toast('Personal data erased'); onClose(); } }}>Erase personal data</Act><span className="grow" /><a className="btn" href={`/api${path}/personal-data`} download>Download their data</a><Button kind="primary" onClick={onClose}>Done</Button></>}>
      <div className="col g16">
        <div className="fields"><Field label="What for"><Picker value={v.purpose} options={['Email marketing', 'Phone calls', 'Text messages', 'Storing their details', 'Sharing with partners'].map((x) => ({ value: x, label: x }))} onCreate={(q) => setV({ ...v, purpose: q })} createLabel={(q) => `Use “${q}”`} labels={{ [v.purpose]: v.purpose }} onChange={(purpose) => setV({ ...v, purpose })} /></Field><Field label="Legal basis"><Select value={v.basis} onChange={(basis) => setV({ ...v, basis })} options={['Consent', 'Contract', 'Legitimate interest', 'Legal obligation']} /></Field><Field label="How they told you" full><TextArea rows={2} value={v.note} onChange={(note) => setV({ ...v, note })} placeholder="On the phone, signed form, website…" maxLength={1000} /></Field></div>
        <div className="row"><Act size="s" kind="primary" icon={<Tick size={14} />} run={() => add('given')}>They agreed</Act><Act size="s" icon={<X size={14} />} run={() => add('withdrawn')}>They withdrew</Act></div>
        {!data ? <Loading error={error} rows={2} /> : !data.length ? <Empty title="Nothing recorded yet" /> : <div className="tbl-wrap"><table className="tbl tight"><thead><tr><th>What for</th><th>Basis</th><th>Status</th><th>When</th><th>Recorded by</th></tr></thead><tbody>{data.map((c) => <tr key={c.id} title={c.note}><td>{c.purpose}</td><td>{c.basis}</td><td><Tag color={c.status === 'given' ? 'green' : 'red'}>{c.status === 'given' ? 'Agreed' : 'Withdrawn'}</Tag></td><td>{app.fmt.date(c.at)}</td><td>{c.by}</td></tr>)}</tbody></table></div>}
      </div>
    </Dialog>
  );
}

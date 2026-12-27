import { Mails, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { api } from '../lib/api.ts';
import { refresh, useApp, useGet } from '../lib/app.tsx';
import { zoned } from '../records/Compose.tsx';
import { FilterBuilder, ready } from '../records/Filters.tsx';
import { mergeItems } from '../records/merge.ts';
import { Editor } from '../ui/Editor.tsx';
import { Act, ask, attempt, Button, DateInput, Dialog, Empty, fail, Field, Input, LinkBtn, Loading, PageHead, Picker, plural, Select, Tag, toast, useDebounced, useTitle } from '../ui/kit.tsx';

const STATE: Record<string, [string, string]> = { scheduled: ['Planned', 'amber'], sending: ['Sending', 'blue'], running: ['Sending', 'blue'], done: ['Sent', 'green'], sent: ['Sent', 'green'], cancelled: ['Cancelled', 'gray'], failed: ['Failed', 'red'] };
export default function MailingsPage({ id }: { id?: string }) {
  const app = useApp(), [, go] = useLocation(), search = new URLSearchParams(useSearch()), ok = app.admin('massEmail'), { data, error } = useGet<any[]>(ok ? '/mailings' : null, { poll: 15000 });
  useTitle('Mass email');
  if (!ok) return <div className="page"><Empty title="Mass email is not switched on for you">An administrator can allow it in Settings → Permissions.</Empty></div>;
  const pct = (a: number, b: number) => (b ? `${Math.round(((a ?? 0) / b) * 100)}%` : '');
  return (
    <div className="page mid">
      <PageHead title="Mass email" sub="One message to many people, each with their own name in it. People who unsubscribed are left out."><Button kind="primary" icon={<Plus size={16} />} onClick={() => go('/mailings/new')}>New mass email</Button></PageHead>
      <div className="card">{!data ? <Loading error={error} /> : !data.length ? <Empty icon={<Mails size={26} />} title="Nothing sent yet" action={<Button kind="primary" onClick={() => go('/mailings/new')}>Write the first one</Button>}>News, an invitation, a price change: write it once and send it to a filtered list.</Empty> : <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Name</th><th>To</th><th>Status</th><th>When</th><th className="r">Sent</th><th className="r">Opened</th><th className="r">Clicked</th><th className="r">Replied</th><th className="r">Not delivered</th><th className="acts" /></tr></thead><tbody>{data.map((m) => <tr key={m.id}><td className="first">{m.name}</td><td>{app.mod(m.module)?.plural}</td><td><Tag color={STATE[m.status]?.[1]}>{STATE[m.status]?.[0] ?? m.status}</Tag></td><td>{app.fmt.dateTime(m.run_at)}</td><td className="r">{app.fmt.num(m.sent ?? 0)}</td><td className="r">{pct(m.opened, m.sent)}</td><td className="r">{pct(m.clicked, m.sent)}</td><td className="r">{pct(m.replied, m.sent)}</td><td className="r">{m.bounced || ''}</td><td className="acts">{m.status === 'scheduled' && <Button size="s" onClick={async () => { if (await ask({ title: `Cancel “${m.name}”?`, yes: 'Cancel it', no: 'Keep it', danger: true })) attempt(async () => { await api.post(`/mailings/${m.id}/cancel`); refresh('/mailings'); }); }}>Cancel</Button>}</td></tr>)}</tbody></table></div>}</div>
      {id === 'new' && <NewMailing module={search.get('module') ?? undefined} campaign={Number(search.get('campaign')) || undefined} onClose={() => go('/mailings', { replace: true })} />}
    </div>
  );
}
/** Choose who, write what, check it, send it. */
export function NewMailing({ module: start, ids, filter, campaign, onClose }: { module?: string; ids?: number[]; filter?: any; campaign?: number; onClose: () => void }) {
  const app = useApp(), mods = app.modules.filter((m) => m.fields.some((f) => f.key === 'email') && m.features.person), sign = app.user.signature ? `<br>${app.user.signature}` : '';
  const [v, setV] = useState({ module: start ?? 'contacts', filter: filter?.filter ?? { logic: 'and', rules: [] }, name: '', subject: '', body: `<p>Hi {{first_name|there}},</p><p><br></p>${sign}`, templateId: null as number | null, account: 'auto', at: '' }), [later, setLater] = useState(false), [busy, setBusy] = useState(false), [errors, setErrors] = useState<any>({});
  const set = (x: Partial<typeof v>) => { setV((o) => ({ ...o, ...x })); setErrors({}); };
  const { data: templates } = useGet<any[]>('/templates', { stale: 60000 }), { data: senders } = useGet<any[]>('/senders', { stale: 60000 });
  const who = useDebounced(useMemo(() => ({ module: v.module, ...(ids ? { ids } : campaign ? { campaignId: campaign } : { filter: ready(v.filter) }) }), [v.module, v.filter]), 350), [count, setCount] = useState<{ total: number; reachable: number } | null>(null);
  useEffect(() => { let on = true; setCount(null); api.post('/mailings/check', who).then((r) => on && setCount(r), (e) => on && fail(e)); return () => { on = false; }; }, [who]);
  if (!app.can.email) return <Dialog title="Connect your email first" wide="s" onClose={onClose} foot={<LinkBtn kind="primary" to="/settings/mailboxes">Connect mailbox</LinkBtn>}><p className="muted">Mass email goes out through your own mail account.</p></Dialog>;
  const send = async () => {
    const e: any = {};
    if (!v.name.trim()) e.name = 'Give it a name';
    if (!v.subject.trim()) e.subject = 'Write a subject';
    if (!v.body.replace(/<[^>]+>/g, '').trim()) e.body = 'Write a message';
    if (later && !v.at) e.at = 'Choose when';
    if (Object.keys(e).length) return setErrors(e);
    if (!(await ask({ title: `${later ? 'Plan' : 'Send'} this to ${plural(count?.reachable ?? 0, 'person', 'people')}?`, body: later ? `It goes out on ${app.fmt.dateTime(zoned(v.at, app.fmt.opts.tz))}. You can cancel until then.` : 'It starts right away and cannot be called back.', yes: later ? 'Plan it' : 'Send' }))) return;
    setBusy(true);
    try { await api.post('/mailings', { ...who, campaignId: campaign, name: v.name, subject: v.subject, body: v.body, templateId: v.templateId, accountId: v.account === 'auto' || v.account === 'org' ? null : Number(v.account), runAt: later ? zoned(v.at, app.fmt.opts.tz) : null }); toast(later ? 'Mass email planned' : 'Sending has started'); refresh('/mailings'); onClose(); } catch (x) { fail(x); setBusy(false); }
  };
  return (
    <Dialog side wide="l" title="New mass email" onClose={onClose} busy={busy} guard={() => !!v.subject} onSubmit={send} foot={<><Act run={async () => { await api.post('/mailings/test', { module: v.module, recordId: ids?.[0], subject: v.subject || 'Test', body: v.body }); toast(`Test sent to ${app.user.email}`); }}>Send me a test</Act><span className="grow" /><Button onClick={() => setLater(!later)} aria-pressed={later} className={later ? 'on' : ''}>{later ? 'Send now instead' : 'Send later'}</Button><Button kind="primary" type="submit" busy={busy} disabled={!count?.reachable}>{later ? 'Schedule' : 'Send'}</Button></>}>
      <div className="col g16">
        <Field label="Name" hint="Only you and your team see this." error={errors.name}><Input value={v.name} onChange={(name) => set({ name })} placeholder="Autumn news" maxLength={200} /></Field>
        <Field label="Who gets it">{ids ? <p>The {plural(ids.length, 'record')} you selected.</p> : <div className="col g8"><Select aria-label="List" value={v.module} onChange={(module) => set({ module, filter: { logic: 'and', rules: [] } })} options={mods.map((m) => ({ value: m.key, label: campaign ? `Campaign members who are ${m.plural.toLowerCase()}` : m.plural }))} />{!campaign && <FilterBuilder module={v.module} value={v.filter} onChange={(f) => set({ filter: f })} empty="Everyone. Add a condition to narrow it down." />}</div>}</Field>
        <div className="note-box" aria-live="polite">{count ? <><b className="med">{plural(count.reachable, 'person', 'people')}</b> will get this{count.total > count.reachable && <span className="muted">. {(count.total - count.reachable).toLocaleString()} of {count.total.toLocaleString()} are left out: no email address, a double, or unsubscribed</span>}.</> : 'Counting…'}</div>
        {(senders?.length ?? 0) > 1 && <Field label="From"><Select value={v.account} onChange={(account) => set({ account })} options={[{ value: 'auto', label: `${senders![0].name || senders![0].email} <${senders![0].email}>` }, ...senders!.slice(1).map((s) => ({ value: s.id === null ? 'org' : String(s.id), label: `${s.name || s.email} <${s.email}>` }))]} /></Field>}
        <div style={{ width: 260 }}><Picker small value={v.templateId} placeholder="Start from a template" options={(templates ?? []).filter((t) => !t.module || t.module === v.module).map((t) => ({ value: t.id, label: t.name, group: t.folder }))} onChange={(tid) => { const t = templates!.find((x) => x.id === tid); if (t) set({ templateId: tid, subject: t.subject, body: t.body + (t.body.includes('{{user.signature}}') ? '' : sign) }); }} /></div>
        <Field label="Subject" error={errors.subject}><Input value={v.subject} onChange={(subject) => set({ subject })} maxLength={500} /></Field>
        <Field label="Message" error={errors.body} hint="A link to unsubscribe is added at the bottom."><Editor value={v.body} onChange={(body) => set({ body })} minHeight={240} merge={mergeItems(app, v.module)} /></Field>
        {later && <Field label="Send at" error={errors.at}><DateInput time value={v.at} onChange={(at) => set({ at })} /></Field>}
      </div>
    </Dialog>
  );
}

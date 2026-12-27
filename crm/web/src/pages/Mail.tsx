import { ArrowDownLeft, ArrowLeft, ArrowUpRight, Link2, Lock, Mail as MailIcon, PenLine, RefreshCw, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { api, qs } from '../lib/api.ts';
import { openForm, openMail, refresh, useApp, useGet } from '../lib/app.tsx';
import { address, EmailBody, MailState } from '../records/Timeline.tsx';
import { RecordPicker } from '../records/FieldInput.tsx';
import { Act, ask, attempt, Button, Card, cx, Empty, LinkBtn, Loading, Menu, plural, Pop, SearchBox, Select, Skeleton, Tag, toast, useTitle } from '../ui/kit.tsx';

const BOXES: [string, string][] = [['inbox', 'Inbox'], ['sent', 'Sent'], ['waiting', 'No reply yet'], ['opened', 'Opened by them'], ['scheduled', 'Planned'], ['failed', 'Not delivered']];
export default function MailPage({ id }: { id?: number }) {
  const app = useApp(), [, go] = useLocation(), [box, setBox] = useState('inbox'), [q, setQ] = useState(''), [page, setPage] = useState(1), { data, error, isPlaceholderData, refetch } = useGet<any>('/emails' + qs({ box: box === 'insights' ? 'sent' : box, q, page }), { keep: true, poll: 60000 }), { data: boxes } = useGet<any[]>('/mailboxes', { stale: 60000 });
  useTitle('Email');
  const choose = (b: string) => { setBox(b); setPage(1); if (id) go('/mail'); };
  const wide = typeof innerWidth !== 'undefined' && innerWidth > 900;
  const unlinked = !app.can.email && !boxes?.length;
  return (
    <div className="page fill">
      <div className="page-head"><h1 className="grow">Email</h1>{boxes?.some((b) => b.imap) && <Act kind="ghost" icon={<RefreshCw size={15} />} aria-label="Check for new email" run={async () => { for (const b of boxes.filter((x) => x.imap)) await api.post(`/mailboxes/${b.id}/sync`); await refetch(); toast('Checked for new email'); }} />}<Button kind="primary" icon={<PenLine size={15} />} onClick={() => openMail({})}>New email</Button></div>
      {unlinked && <div className="note-box info row wrap mb16"><span className="grow">Connect your mailbox to send email from here and see what customers write back.</span><LinkBtn size="s" kind="primary" to="/settings/mailboxes">Connect mailbox</LinkBtn></div>}
      <div className="card" style={{ display: 'grid', gridTemplateColumns: wide ? '170px minmax(280px, 380px) minmax(0, 1fr)' : '1fr', height: wide ? 'calc(100dvh - 170px)' : undefined, minHeight: 460, overflow: 'hidden' }}>
        {wide ? <nav aria-label="Folders" style={{ borderRight: '1px solid var(--line)', padding: 8 }} className="col g2">{[...BOXES, ['insights', 'Results']].map(([k, l]) => <button key={k} className={cx('btn ghost', box === k && 'on')} style={{ justifyContent: 'flex-start' }} aria-current={box === k} onClick={() => choose(k)}><span className="grow">{l}</span>{k === 'inbox' && data?.unread > 0 && <span className="badge">{data.unread}</span>}</button>)}</nav> : !id && <div style={{ padding: 10 }}><Select aria-label="Folder" value={box} onChange={choose} options={[...BOXES, ['insights', 'Results']].map(([value, label]) => ({ value, label }))} /></div>}
        {box === 'insights' ? <div style={{ gridColumn: wide ? 'span 2' : undefined, overflow: 'auto' }}><Insights /></div> : <>
          {(wide || !id) && <div style={{ borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ padding: 10, borderBottom: '1px solid var(--line)' }}><SearchBox small value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search email" /></div>
            <div style={{ overflow: 'auto', flex: 1 }} className={cx(isPlaceholderData && 'reload')}>
              {!data ? <Loading error={error} rows={6} /> : !data.rows.length ? <Empty icon={<MailIcon size={24} />} title={q ? 'Nothing found' : box === 'inbox' ? 'Your inbox is empty' : 'Nothing here'} /> : <div className="rows">{data.rows.map((e: any) => <Link key={e.id} href={`/mail/${e.id}`} aria-current={e.id === id} style={{ alignItems: 'flex-start', background: e.id === id ? 'var(--accent-soft)' : undefined }}>{e.direction === 'in' ? <ArrowDownLeft size={14} className="faint" style={{ marginTop: 3 }} /> : <ArrowUpRight size={14} className="faint" style={{ marginTop: 3 }} />}<span className="grow"><span className="row"><span className={cx('clip grow', !e.read && e.direction === 'in' && 'strong')}>{e.direction === 'in' ? address(e.from) : e.to}</span><span className="faint small nowrap">{app.fmt.ago(e.at)}</span></span><span className={cx('clip', !e.read && e.direction === 'in' && 'med')} style={{ display: 'block' }}>{e.subject || '(no subject)'}</span><span className="row g4 mt4 wrap">{e.links.map((l: any) => <Tag key={l.id}>{l.name}</Tag>)}<MailState e={e} />{e.private && <Lock size={12} className="faint" />}</span></span></Link>)}</div>}
              {data && (page > 1 || data.hasMore) && <div className="pager"><Button size="s" disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</Button><span className="grow" /><Button size="s" disabled={!data.hasMore} onClick={() => setPage(page + 1)}>Older</Button></div>}
            </div>
          </div>}
          {(wide || id) && <div style={{ overflow: 'auto' }}>{id ? <Reader key={id} id={id} back={!wide} /> : <Empty icon={<MailIcon size={26} />} title="Choose an email to read it" />}</div>}
        </>}
      </div>
    </div>
  );
}
function Reader({ id, back }: { id: number; back: boolean }) {
  const app = useApp(), [, go] = useLocation(), { data: e, error, refetch } = useGet<any>(`/emails/${id}`, { stale: 30000 }), [link, setLink] = useState('contacts'), [shown, setShown] = useState<number[]>([]);
  useEffect(() => { if (e && !e.read) refresh('/emails?'); }, [e?.id]);
  if (!e) return <Loading error={error} />;
  const patch = (b: any) => attempt(async () => { await api.patch(`/emails/${id}`, b); await refetch(); refresh('/emails?'); }), from = address(e.from), nm = /^"?([^"<]+?)"?\s*</.exec(e.from)?.[1] ?? '';
  return (
    <article style={{ padding: 18 }} className="col g12">
      {back && <Link href="/mail" className="row g4 muted"><ArrowLeft size={15} />Back</Link>}
      <div className="row top"><h2 className="grow" style={{ fontSize: 17, overflowWrap: 'anywhere' }}>{e.subject || '(no subject)'}</h2><MailState e={e} /><Menu label="Email actions" button={(p) => <Button size="s" {...p}>Actions</Button>} items={[e.direction === 'in' && { label: 'Mark as unread', onClick: async () => { await patch({ read: false }); go('/mail'); } }, e.mine && { label: e.private ? 'Let the team see it' : 'Make private', icon: <Lock size={15} />, onClick: () => patch({ private: !e.private }) }, e.mine && { sep: true }, e.mine && { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: async () => { if (await ask({ title: 'Delete this email?', body: 'It is removed here. Your mail program keeps its own copy.', yes: 'Delete', danger: true })) { await api.del(`/emails/${id}`); refresh('/emails'); go('/mail'); } } }]} /></div>
      <div className="row wrap g6"><span className="med">{e.from}</span><span className="muted small">{app.fmt.dateTime(e.at)}</span></div>
      <div className="row wrap g6 small">{e.links.map((l: any) => <span key={l.id} className="tag"><Link href={`/m/${l.module}/${l.id}`}>{l.name}</Link><button aria-label={`Unlink ${l.name}`} onClick={() => patch({ unlink: l.id })}><X size={12} /></button></span>)}
        <Pop width={320} label="Link to a record" button={(p) => <button {...p} className="link row g4"><Link2 size={13} />{e.links.length ? 'Link to another' : 'Save to a contact, lead or deal'}</button>}>{(close) => <div style={{ padding: 12 }} className="col g8"><Select small aria-label="Kind" value={link} onChange={setLink} options={app.modules.filter((m) => m.features.emails || m.key === 'deals' || m.key === 'cases').map((m) => ({ value: m.key, label: m.label }))} /><RecordPicker module={link} value={null} onChange={(rid) => { if (rid) { patch({ link: { module: link, id: rid } }); close(); } }} />{e.direction === 'in' && <><hr /><div className="row g6"><Button size="s" onClick={() => { close(); openForm({ module: 'leads', stay: true, values: { email: from, first_name: nm.split(' ').slice(0, -1).join(' '), last_name: nm.split(' ').at(-1) || from.split('@')[0], source: 'Other' }, onSaved: (rid) => patch({ link: { module: 'leads', id: rid } }) }); }}>New lead</Button>{app.perms('cases').create && <Button size="s" onClick={() => { close(); openForm({ module: 'cases', stay: true, values: { name: e.subject, email: from, origin: 'Email', description: e.text?.slice(0, 5000) }, onSaved: (rid) => patch({ link: { module: 'cases', id: rid } }) }); }}>New case</Button>}</div></>}</div>}</Pop></div>
      <hr style={{ margin: 0 }} />
      <EmailBody id={id} at={e.links[0]} />
      {e.thread.length > 0 && <div className="mt16"><h3 className="mb8">Earlier in this conversation</h3><div className="rows flush">{e.thread.map((t: any) => <div key={t.id} style={{ display: 'block' }}><button className="row" style={{ width: '100%' }} aria-expanded={shown.includes(t.id)} onClick={() => setShown(shown.includes(t.id) ? shown.filter((x) => x !== t.id) : [...shown, t.id])}><span className="med clip">{address(t.from)}</span><span className="muted small clip grow">{!shown.includes(t.id) && t.preview}</span><span className="faint small nowrap">{app.fmt.dateTime(t.at)}</span></button>{shown.includes(t.id) && <EmailBody id={t.id} at={e.links[0]} thread />}</div>)}</div></div>}
    </article>
  );
}
function Insights() {
  const app = useApp(), [days, setDays] = useState('30'), { data, error } = useGet<any>(`/email-insights?days=${days}`, { keep: true });
  if (!data) return error ? <Loading error={error} /> : <Skeleton rows={5} />;
  const pct = (a: number, b: number) => (b ? `${Math.round(((a ?? 0) / b) * 100)}%` : '–'), t = data.total;
  const table = (title: string, rows: any[]) => <Card title={title} className="mt16"><div className="tbl-wrap"><table className="tbl tight"><thead><tr><th>Name</th><th className="r">Sent</th><th className="r">Opened</th><th className="r">Clicked</th><th className="r">Replied</th></tr></thead><tbody>{rows.map((r) => <tr key={r.name}><td>{r.name}</td><td className="r">{app.fmt.num(r.sent)}</td><td className="r">{pct(r.opened, r.sent)}</td><td className="r">{pct(r.clicked, r.sent)}</td><td className="r">{pct(r.replied, r.sent)}</td></tr>)}</tbody></table></div></Card>;
  return <div style={{ padding: 18 }}><div className="row mb16"><h2 className="grow">How your email does</h2><Select small auto aria-label="Period" value={days} onChange={setDays} options={[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last year']].map(([value, label]) => ({ value, label }))} /></div>{!t.sent ? <Empty title="No email sent in this period" /> : <><div className="row wrap g24">{([['Sent', app.fmt.num(t.sent)], ['Opened', pct(t.opened, t.sent)], ['Clicked', pct(t.clicked, t.sent)], ['Replied', pct(t.replied, t.sent)], ['Bounced', pct(t.bounced, t.sent)]] as const).map(([l, v]) => <div key={l}><div className="muted small">{l}</div><div className="kpi">{v}</div></div>)}</div><p className="faint small mt12">Opens are an estimate. Many mail programs hide them or load pictures by themselves.</p>{data.templates.length > 0 && table('By template', data.templates)}{data.people.length > 1 && table('By person', data.people)}</>}<span className="sr">{plural(t.sent ?? 0, 'email')}</span></div>;
}

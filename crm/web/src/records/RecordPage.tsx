import { ArrowLeft, Bell, BellOff, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, FileText, Link2, Lock, Mail, MoreHorizontal, Pencil, Phone, Plus, Printer, Send, ShieldCheck, Sparkles, Trash2, Zap } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'wouter';
import type { FieldDef } from '../../../shared/types.ts';
import { api } from '../lib/api.ts';
import { openForm, openMail, touched, useApp, useGet } from '../lib/app.tsx';
import { Icon } from '../ui/icons.tsx';
import { Act, attempt, Avatar, Button, Card, cx, Empty, fail, LinkBtn, Loading, Menu, plural, Pop, Skeleton, Tabs, Tag, toast, useTitle } from '../ui/kit.tsx';
import { lostReason } from './Lost.tsx';
import { TagPicker } from './FieldInput.tsx';
import { LineTable } from './LineItems.tsx';
import { remove, trail } from './ListPage.tsx';
import { canQuick, QuickEdit } from './QuickEdit.tsx';
import { applyRules, layoutFor } from './RecordForm.tsx';
import { Related } from './Related.tsx';
import { AddBox, Timeline } from './Timeline.tsx';
import { Decide, Step } from './Steps.tsx';
import { Value } from './values.tsx';

const Convert = lazy(() => import('./Convert.tsx'));
const Panels = lazy(() => import('./Panels.tsx'));
const Extra = lazy(() => import('./Extra.tsx'));

/** What matters most at a glance, per kind of record. */
const KEYS: Record<string, string[]> = {
  leads: ['status', 'score', 'company', 'phone', 'email'], contacts: ['account_id', 'title', 'phone', 'email', 'score'], accounts: ['type', 'industry', 'phone', 'website'], deals: ['amount', 'close_date', 'account_id', 'contact_id', 'probability'],
  tasks: ['status', 'due_date', 'priority', 'related'], meetings: ['status', 'start_at', 'end_at', 'location', 'related'], calls: ['status', 'start_at', 'outcome', 'duration', 'related'], cases: ['status', 'priority', 'type', 'account_id', 'contact_id'],
  quotes: ['status', 'total', 'valid_until', 'account_id'], sales_orders: ['status', 'total', 'account_id', 'due_date'], invoices: ['status', 'total', 'balance', 'due_date', 'account_id'], purchase_orders: ['status', 'total', 'vendor_id', 'order_date'], products: ['unit_price', 'code', 'category', 'qty_in_stock', 'active'], campaigns: ['status', 'type', 'start_date', 'end_date', 'budget'],
};
const NEXT: Record<string, [string, string][]> = { deals: [['quotes', 'Create quote'], ['invoices', 'Create invoice']], quotes: [['sales_orders', 'Turn into an order'], ['invoices', 'Turn into an invoice']], sales_orders: [['invoices', 'Create invoice'], ['purchase_orders', 'Create purchase order']] };
const TEMPLATE: Record<string, string> = { quotes: 'Send a quote', invoices: 'Send an invoice' };
const DOCS = ['quotes', 'sales_orders', 'invoices', 'purchase_orders'];

export default function RecordPage({ module, id, inside }: { module: string; id: number; inside?: boolean }) {
  const app = useApp(), m = app.mod(module), { data: d, error, refetch } = useGet<any>(m && id ? `/records/${module}/${id}` : null, { key: ['rec', module, id] });
  useTitle(inside ? '' : d?.record.name ?? m?.label ?? '');
  if (!m || !id) return <div className="page"><Empty title="This page is not available">The list may have been removed, or you may not have access to it.</Empty></div>;
  if ((error as any)?.status === 404) return <div className="page"><Empty icon={<Icon name={m.icon} size={26} />} title={`This ${m.label.toLowerCase()} is not here any more`} action={<LinkBtn to={`/m/${module}`}>Back to {m.plural.toLowerCase()}</LinkBtn>}>It may have been deleted or merged, or it is not shared with you.</Empty></div>;
  if (!d) return <div className="page"><Loading error={error} rows={9} retry={refetch} /></div>;
  return <Detail module={module} id={id} d={d} inside={inside} />;
}
function Detail({ module, id, d, inside }: { module: string; id: number; d: any; inside?: boolean }) {
  const app = useApp(), [, go] = useLocation(), m = app.mod(module)!, r = d.record, edit = d.canEdit, [tab, setTab] = useState('activity'), [convert, setConvert] = useState(false), [step, setStep] = useState<any>(null), [panel, setPanel] = useState<string | null>(null), t = trail.use(), done = () => touched(module, id);
  const at = t?.module === module ? t.ids.indexOf(id) : -1, prev = at > 0 ? t!.ids[at - 1] : null, next = at >= 0 && at < t!.ids.length - 1 ? t!.ids[at + 1] : null;
  const openEdit = () => openForm({ module, id, onSaved: done, stay: true });
  useEffect(() => {
    if (inside) return;
    const down = (e: KeyboardEvent) => { const x = e.target as HTMLElement; if (e.ctrlKey || e.metaKey || e.altKey || x.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName) || document.querySelector('dialog[open], .pop')) return; const k = e.key.toLowerCase(); if (k === 'e' && edit) { e.preventDefault(); openEdit(); } else if (k === 'j' && next) go(`/m/${module}/${next}`); else if (k === 'k' && prev) go(`/m/${module}/${prev}`); };
    addEventListener('keydown', down);
    return () => removeEventListener('keydown', down);
  }, [edit, next, prev, module, id]);
  const phone = r.mobile || r.phone, facts = (KEYS[module] ?? m.fields.filter((f) => f.key !== 'name' && f.key !== 'owner_id' && !['textarea', 'subform', 'file'].includes(f.type)).slice(0, 4).map((f) => f.key)).map((k) => app.field(module, k)).filter((f): f is FieldDef => !!f && (f.key !== 'score' || !!r.score));
  const lists = (d.related as any[]).filter((x) => app.mod(x.module)), key = (x: any) => `${x.module}:${x.field}`, name = (x: any) => app.mod(x.module)!.plural + (x.label && lists.filter((y) => y.module === x.module).length > 1 ? ` (${x.label})` : '');
  const shown = lists.filter((x) => x.count > 0 || tab === key(x)), rest = lists.filter((x) => !shown.includes(x));
  const open = lists.find((x) => key(x) === tab), isDoc = DOCS.includes(module), extra = ['products', 'price_books', 'campaigns'].includes(module);
  const call = async () => { if (app.can.sms) { await api.post(`/records/${module}/${id}/call`, {}); toast('Calling. Pick up your phone.'); done(); } else location.href = `tel:${String(phone).replace(/[^\d+*#]/g, '')}`; };
  const write = () => openMail({ module, recordId: id, name: r.name, to: r.email ?? undefined, templateName: TEMPLATE[module], attachPdf: isDoc, markSent: ['quotes', 'invoices'].includes(module) });
  const macros = d.macros as any[];
  const lead = module === 'leads' && !r.converted_at && edit, todo = ['tasks', 'calls', 'meetings'].includes(module) && !['Completed', 'Held', 'Cancelled', 'Missed', 'No show'].includes(r.status);
  const turnInto = async (to: string) => { const x = await api.post(`/records/${module}/${id}/convert-to/${to}`); touched(to); done(); toast(`${app.mod(to)!.label} created`); go(`/m/${to}/${x.id}`); };
  const ripe = app.perms('invoices').create && !lists.some((x) => x.module === 'invoices' && x.count > 0) && ((module === 'quotes' && r.status === 'Accepted') || (module === 'sales_orders' && ['Approved', 'Delivered'].includes(r.status)));
  return (
    <div className={cx(!inside && 'page')} style={inside ? { padding: 16 } : undefined}>
      <div className="row mb8 no-print" style={{ minHeight: 28 }}>{!inside && <Link href={`/m/${module}`} className="row g4 muted"><ArrowLeft size={15} />{m.plural}</Link>}<span className="grow" />{inside ? <Link href={`/m/${module}/${id}`} className="row g4 small"><ExternalLink size={13} />Open full page</Link> : at >= 0 && t!.ids.length > 1 && <span className="row g2"><Button size="s" kind="ghost" aria-label="Previous" disabled={!prev} icon={<ChevronLeft size={16} />} onClick={() => go(`/m/${module}/${prev}`)} /><Button size="s" kind="ghost" aria-label="Next" disabled={!next} icon={<ChevronRight size={16} />} onClick={() => go(`/m/${module}/${next}`)} /></span>}</div>
      <div className="page-head" style={{ alignItems: 'flex-start' }}>
        {m.features.person ? <Avatar name={r.name} size="l" /> : <span className="av l sq" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}><Icon name={m.icon} size={20} /></span>}
        <div className="grow" style={{ minWidth: 200 }}><h1 style={{ overflowWrap: 'anywhere' }}>{r.name}</h1><div className="row g6 wrap mt4"><span className="muted small">{m.label}{r.number && r.number !== r.name ? ` ${r.number}` : ''}</span>{r.converted_at && <Tag color="green">Converted</Tag>}{r.locked && <Tag color="amber"><Lock size={11} />Locked</Tag>}<Tags module={module} rec={r} canEdit={edit} /></div></div>
        <div className="row g6 wrap no-print">
          {lead && app.perms('contacts').create && <Button kind="primary" onClick={() => setConvert(true)}>Convert</Button>}
          {edit && todo && <Act kind="primary" icon={<Check size={15} />} run={async () => { await api.post(`/activities/${module}/${id}/complete`, { done: true }); toast('Done', { action: { label: 'Undo', run: async () => { await api.post(`/activities/${module}/${id}/complete`, { done: false }); done(); } } }); done(); }}>Mark as done</Act>}
          {ripe && <Act kind="primary" icon={<Icon name={app.mod('invoices')!.icon} size={15} />} run={() => turnInto('invoices')}>Make invoice</Act>}
          {m.features.emails && <Button icon={<Mail size={15} />} onClick={write}>Email</Button>}
          {phone && <Act icon={<Phone size={15} />} run={call}>Call</Act>}
          {isDoc && <a className="btn" href={`/api/records/${module}/${id}/pdf`} target="_blank" rel="noopener"><FileText size={15} />PDF</a>}
          {edit && <Button icon={<Pencil size={15} />} onClick={openEdit}>Edit</Button>}
          <Menu label="More actions" button={(p) => <Button aria-label="More actions" icon={<MoreHorizontal size={17} />} {...p} />} items={[
            ...(NEXT[module] ?? []).filter(([to]) => app.perms(to).create).map(([to, label]) => ({ label, icon: <Icon name={app.mod(to)!.icon} size={15} />, onClick: () => turnInto(to) })),
            isDoc && module !== 'purchase_orders' && edit && { label: 'Link for the customer', icon: <Link2 size={15} />, onClick: () => setPanel('link') },
            isDoc && ['quotes', 'invoices'].includes(module) && r.status === 'Draft' && edit && { label: 'Mark as sent', icon: <Send size={15} />, onClick: async () => { await api.post(`/records/${module}/${id}/mark-sent`); done(); } },
            macros.length > 0 && { head: 'Buttons' }, ...macros.map((x) => ({ label: x.name, icon: x.kind === 'link' ? <ExternalLink size={15} /> : <Zap size={15} />, ...(x.kind === 'link' ? { href: fill(x.url, r) } : { disabled: !edit, onClick: () => runMacro(module, id, x, done) }) })),
            (macros.length > 0 || NEXT[module]) && { sep: true },
            app.can.ai && { label: 'Summarise with AI', icon: <Sparkles size={15} />, onClick: () => setPanel('summary') },
            d.canSubmit && !d.approval && edit && { label: 'Ask for approval', icon: <ShieldCheck size={15} />, onClick: async () => { await api.post(`/records/${module}/${id}/submit`, {}); toast('Sent for approval'); done(); } },
            { label: d.following ? 'Stop following' : 'Follow: tell me about changes', icon: d.following ? <BellOff size={15} /> : <Bell size={15} />, onClick: async () => { await api.post(`/records/${module}/${id}/follow`, { on: !d.following }); done(); } },
            m.perms?.create && { label: 'Copy', icon: <Copy size={15} />, onClick: async () => { const x = await api.post(`/records/${module}/${id}/clone`); touched(module); go(`/m/${module}/${x.id}`); toast('This is the copy'); } },
            { label: 'Print', icon: <Printer size={15} />, onClick: () => window.print() },
            m.features.person && app.admin('data') && { label: 'Privacy and consent', icon: <Lock size={15} />, onClick: () => setPanel('privacy') },
            d.canDelete && { sep: true }, d.canDelete && { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: async () => { if (await remove(app, module, r)) go(next ? `/m/${module}/${next}` : `/m/${module}`); } },
          ]} />
        </div>
      </div>
      {d.approval && <Decide a={d.approval} done={done} />}
      {r.converted && <div className="note-box info mb16">This lead was converted to {([['contacts', r.converted.contactId], ['accounts', r.converted.accountId], ['deals', r.converted.dealId]] as [string, number | null][]).filter(([k, x]) => x && app.mod(k)).map(([k, x], i) => <span key={k}>{i > 0 && ', '}<Link href={`/m/${k}/${x}`}>{app.mod(k)!.label.toLowerCase()}</Link></span>)}.</div>}
      {(module === 'deals' || d.process) && <Stages module={module} d={d} setStep={setStep} done={done} />}
      <div className="rec" style={inside ? { gridTemplateColumns: '1fr' } : undefined}>
        <div className="col">
          <Card title="At a glance"><dl>{facts.map((f) => <Line key={f.key} f={f} module={module} rec={r} edit={edit} />)}{app.field(module, 'owner_id') && <Line f={app.field(module, 'owner_id')!} module={module} rec={r} edit={edit} />}</dl></Card>
          <Suspense fallback={<Skeleton rows={2} />}><Panels module={module} id={id} d={d} done={done} panel={panel} setPanel={setPanel} /></Suspense>
          <Details module={module} rec={r} edit={edit} skip={new Set([...facts.map((f) => f.key), 'owner_id'])} />
          <p className="faint small" style={{ padding: '0 4px' }}>Added {app.fmt.ago(r.created_at)}{d.createdBy ? ` by ${d.createdBy}` : ''}, last changed {app.fmt.ago(r.modified_at)}{d.modifiedBy ? ` by ${d.modifiedBy}` : ''}.</p>
        </div>
        <div className="col">
          {m.features.lineItems && <Card title="Products and services" actions={edit && <Button size="s" kind="ghost" icon={<Pencil size={13} />} onClick={openEdit}>Edit</Button>}><LineTable items={d.lineItems} rec={r} /></Card>}
          {extra && <Suspense fallback={<Skeleton rows={3} />}><Extra module={module} id={id} rec={r} edit={edit} /></Suspense>}
          <AddBox module={module} rec={r} canEdit={edit} />
          <div className="card">
            <div style={{ padding: '4px 10px 0' }}><Tabs value={tab} onChange={setTab} tabs={[{ value: 'activity', label: 'Activity' }, ...shown.map((x) => ({ value: key(x), label: name(x), count: x.count })), ...(['accounts', 'contacts'].includes(module) && app.perms('invoices').read ? [{ value: 'bought', label: 'Products bought' }] : [])]}>{rest.length > 0 && <Menu align="start" label="Add related" button={(p) => <button type="button" {...p}><Plus size={14} />Add</button>} items={rest.map((x) => ({ label: name(x), icon: <Icon name={app.mod(x.module)!.icon} size={15} />, onClick: () => setTab(key(x)) }))} />}</Tabs></div>
            <div style={{ padding: 16 }}>{tab === 'activity' ? <Timeline module={module} id={id} rec={r} canEdit={edit} /> : tab === 'bought' ? <Bought module={module} id={id} /> : open && <Related module={module} rec={r} list={open} />}</div>
          </div>
        </div>
      </div>
      <Suspense>{convert && <Convert rec={r} onClose={() => setConvert(false)} />}</Suspense>
      {step && <Step module={module} rec={r} step={step} onClose={() => setStep(null)} done={done} />}
    </div>
  );
}
const fill = (url: string, r: any) => { const u = url.replace(/\{\{?\s*([\w.]+)\s*\}?\}/g, (_, k) => encodeURIComponent(String(r[k] ?? r._refs?.[k] ?? ''))); return /^https?:/i.test(u) ? u : undefined; };
async function runMacro(module: string, id: number, x: any, done: () => void) { const o = await api.post(`/records/${module}/${id}/macro/${x.id}`); toast(o.done?.length ? `${x.name}: ${o.done.join(', ')}`.slice(0, 200) : `${x.name}: done`); done(); }

function Tags({ module, rec, canEdit }: { module: string; rec: any; canEdit: boolean }) {
  const save = async (tags: string[]) => { await attempt(async () => { await api.patch(`/records/${module}/${rec.id}`, { values: {}, tags }); touched(module, rec.id); }); };
  return <>{rec.tags.map((t: any) => <Tag key={t.name} color={t.color} onRemove={canEdit ? () => save(rec.tags.filter((x: any) => x.name !== t.name).map((x: any) => x.name)) : undefined}>{t.name}</Tag>)}{canEdit && <Pop width={280} label="Tags" button={(p) => <button {...p} className="muted small row g2 no-print"><Plus size={13} />Tag</button>}>{() => <div style={{ padding: 10 }}><TagPicker value={rec.tags.map((t: any) => t.name)} onChange={save} /></div>}</Pop>}</>;
}
/** One field with its label. Click to change it. */
function Line({ f, module, rec, edit }: { f: FieldDef; module: string; rec: any; edit: boolean }) {
  const [el, setEl] = useState<HTMLElement | null>(null), can = edit && canQuick(f) && !(module === 'deals' && ['stage', 'pipeline'].includes(f.key)), v = <Value f={f} rec={rec} long />;
  const blank = f.type === 'related' ? !rec.related : f.type !== 'boolean' && (rec[f.key] === null || rec[f.key] === undefined || rec[f.key] === '' || (Array.isArray(rec[f.key]) && !rec[f.key].length));
  return (
    <div className="kv"><dt>{f.label}</dt><dd>
      <div className={cx('val', can && 'can')} onClick={(e) => { if (can && !(e.target as HTMLElement).closest('a, button') && !getSelection()?.toString()) setEl(e.currentTarget); }}><span style={{ minWidth: 0, flex: 1 }}>{blank ? <span className="none">–</span> : f.key === 'score' ? <Score n={rec.score} /> : v}</span>{can && <button type="button" className="pen" aria-label={`Change ${f.label}`} onClick={(e) => setEl(e.currentTarget.parentElement)}><Pencil size={13} /></button>}</div>
      {el && <QuickEdit module={module} rec={rec} f={f} anchor={el} onClose={() => setEl(null)} />}
    </dd></div>
  );
}
const Score = ({ n }: { n: number }) => <span className="row"><span className="num">{n}</span><span className="bar" style={{ width: 70 }}><i style={{ width: `${Math.max(0, Math.min(100, n))}%` }} /></span></span>;
const HIDE = new Set(['subtotal', 'discount', 'discount_type', 'discount_total', 'tax_total', 'shipping', 'adjustment']);
function Details({ module, rec, edit, skip }: { module: string; rec: any; edit: boolean; skip: Set<string> }) {
  const app = useApp(), m = app.mod(module)!, layout = layoutFor(app, module, rec.layout_id), rules = useMemo(() => applyRules(app, module, rec), [app, rec]), [all, setAll] = useState(false);
  const has = (f: FieldDef) => f.key === 'score' ? !!rec.score : f.type === 'boolean' || (rec[f.key] !== null && rec[f.key] !== undefined && rec[f.key] !== '' && !(Array.isArray(rec[f.key]) && !rec[f.key].length));
  const placed = new Set(layout?.sections.flatMap((s) => s.fields.map((x) => x.key)) ?? []);
  const sections = [...(layout?.sections ?? []).map((s) => ({ title: s.title, fields: s.fields.map((x) => app.field(module, x.key)) })), { title: 'Other', fields: m.fields.filter((f) => !placed.has(f.key) && f.readonly && !['name', 'converted_at'].includes(f.key)) }].map((s) => ({ ...s, fields: s.fields.filter((f): f is FieldDef => !!f && !skip.has(f.key) && !rules.hidden.has(f.key) && f.key !== 'name' && !(m.features.lineItems && HIDE.has(f.key))) })).filter((s) => s.fields.length);
  const blanks = sections.reduce((n, s) => n + s.fields.filter((f) => !has(f)).length, 0);
  if (!sections.length) return null;
  return (
    <Card title="Details" actions={blanks > 0 && <button className="link small no-print" onClick={() => setAll(!all)}>{all ? 'Hide empty fields' : `Show ${blanks} empty`}</button>}>
      {sections.map((s, i) => { const fields = s.fields.filter((f) => all || has(f)); return fields.length > 0 && <section key={i} style={{ marginBottom: 10 }}>{s.title && sections.length > 1 && <h3 className="small muted" style={{ margin: i ? '8px 0 2px' : '0 0 2px' }}>{s.title}</h3>}<dl>{fields.map((f) => <Line key={f.key} f={f} module={module} rec={rec} edit={edit && !rules.locked.has(f.key)} />)}</dl></section>; })}
      {!all && blanks === sections.reduce((n, s) => n + s.fields.length, 0) && <p className="muted">Nothing filled in yet.</p>}
    </Card>
  );
}
/** Where a deal stands. One click moves it, unless a process guards the steps. */
function Stages({ module, d, setStep, done }: { module: string; d: any; setStep: (t: any) => void; done: () => void }) {
  const app = useApp(), r = d.record, p = module === 'deals' ? app.pipelines.find((x) => x.name === r.pipeline) : undefined, at = p?.stages.findIndex((s) => s.name === r.stage) ?? -1, now = p?.stages[at], guarded = !!d.process && d.process.blueprint.field === 'stage', edit = d.canEdit && !guarded;
  const go = async (s: any) => {
    if (s.name === r.stage) return;
    let extra: any = {};
    if (s.kind === 'lost') { const x = await lostReason(app); if (!x) return; extra = x; }
    try { await api.patch(`/records/deals/${r.id}`, { values: { stage: s.name, ...extra } }); toast(s.kind === 'won' ? `Won. ${app.fmt.money(r.amount, r.currency)} added to your results.` : `Moved to ${s.name}`, { action: { label: 'Undo', run: async () => { await api.patch(`/records/deals/${r.id}`, { values: { stage: r.stage } }); done(); } } }); } catch (e) { fail(e); }
    done();
  };
  const days = d.stages?.length ? Math.floor((Date.now() - Date.parse(d.stages.at(-1).at)) / 864e5) : null;
  return (
    <div className="mb16">
      {p && <div className="stages" role="group" aria-label="Stage" style={{ overflowX: 'auto' }}>{p.stages.map((s, i) => { const lost = s.kind === 'lost', on = i === at; return (now?.kind === 'lost' && !on && s.kind === 'won') ? null : <button key={s.name} type="button" disabled={!edit || app.field('deals', 'stage')?.access === 'readonly'} aria-current={on ? 'step' : undefined} title={`${s.name}, ${s.probability}%`} className={cx(on ? (lost ? 'lost' : 'now') : i < at && now?.kind !== 'lost' && 'done')} onClick={() => go(s)}>{s.name}</button>; })}</div>}
      <div className="row wrap small muted mt8">{p && days !== null && !['won', 'lost'].includes(now?.kind ?? '') && <span>{days === 0 ? 'Reached this stage today' : `In this stage for ${plural(days, 'day')}`}</span>}{d.process && <><span className="row g6"><ShieldCheck size={14} />{d.process.blueprint.name}{!p && `: ${r[d.process.blueprint.field] ?? 'not started'}`}{d.process.due && <span className={d.process.due < new Date().toISOString() ? 'bad' : ''}>, next step {app.fmt.ago(d.process.due)}</span>}</span><span className="grow" />{d.canEdit && d.process.transitions.map((t: any, i: number) => <Button key={t.id} size="s" kind={i === 0 ? 'primary' : undefined} onClick={() => setStep(t)}>{t.name}</Button>)}{d.canEdit && !d.process.transitions.length && <span>No further steps from here</span>}</>}</div>
    </div>
  );
}
function Bought({ module, id }: { module: string; id: number }) {
  const app = useApp(), { data, error } = useGet<any[]>(`/records/${module}/${id}/products`);
  if (!data) return <Loading error={error} rows={3} />;
  if (!data.length) return <Empty title="Nothing bought yet">Products from invoices appear here.</Empty>;
  return <div className="tbl-wrap"><table className="tbl tight"><thead><tr><th>Product</th><th className="r">Quantity</th><th className="r">Amount</th><th>Last bought</th></tr></thead><tbody>{data.map((p, i) => <tr key={i}><td>{p.id ? <Link href={`/m/products/${p.id}`}>{p.name}</Link> : p.name}</td><td className="r">{app.fmt.num(p.qty)}</td><td className="r">{app.fmt.money(p.amount)}</td><td>{app.fmt.date(p.last)}</td></tr>)}</tbody></table></div>;
}

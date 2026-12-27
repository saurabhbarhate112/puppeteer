import { Bot, Check as Tick, KeyRound, Mail, MessageSquare, Plus, Smartphone, Upload } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { api, upload } from '../lib/api.ts';
import { reboot, refresh, useApp, useGet } from '../lib/app.tsx';
import { ACCENTS } from '../lib/theme.ts';
import { Password } from '../shell/Auth.tsx';
import { zones } from '../shell/Setup.tsx';

import { Act, ask, attempt, Button, Card, Check, CopyField, DateInput, Dialog, fail, Field, Input, Loading, Radio, Select, Setting, Switch, Tag, TextArea, toast } from '../ui/kit.tsx';
import { NumberInput } from '../records/FieldInput.tsx';
import { Page, SaveBar, useDraft } from './common.tsx';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LOCALES: [string, string][] = [['en-US', '1,234.50 (US, UK style)'], ['de-DE', '1.234,50 (German, Spanish, Italian style)'], ['fr-FR', '1 234,50 (French style)'], ['de-CH', '1’234.50 (Swiss style)'], ['en-IN', '1,23,456.50 (Indian style)'], ['sv-SE', '1 234,50 (Nordic style)'], ['ja-JP', '1,234.50 (Japanese style)'], ['pt-BR', '1.234,50 (Brazilian style)']];

export function Company() {
  const app = useApp(), d = useDraft<any>('/admin/settings/org', { body: ({ currency, logoFileId, ...x }: any) => x }), v = d.v, e = d.errors, file = useRef<HTMLInputElement>(null), [day, setDay] = useState('');
  if (!v) return <Page title="Company"><div className="card"><Loading error={d.error} /></div></Page>;
  const hours = v.businessHours, b = (x: any) => d.set({ businessHours: { ...hours, ...x } }), order = [...DAYS.keys()].map((i) => (i + v.weekStart) % 7);
  const logo = (f?: File) => f && attempt(async () => { await upload('/admin/logo', [f]); await reboot(); refresh('/admin/settings/org'); }, 'Logo saved');
  return (
    <Page title="Company">
      <div className="col g16">
        <Card title="Name and address"><div className="col g16">
          <div className="row g16"><img key={String(app.org.logo) + app.session} src={app.org.logo ? `/logo?${v.logoFileId}` : '/icon.svg'} alt="Logo" style={{ width: 56, height: 56, borderRadius: 12, objectFit: 'contain', border: '1px solid var(--line)', background: '#fff' }} /><div><input ref={file} type="file" accept="image/png,image/jpeg" hidden onChange={(x) => { logo(x.target.files?.[0]); x.target.value = ''; }} /><div className="row"><Button icon={<Upload size={15} />} onClick={() => file.current!.click()}>{app.org.logo ? 'Change logo' : 'Add your logo'}</Button>{app.org.logo && <Act kind="ghost" run={async () => { await api.put('/admin/settings/org', { logoFileId: null }); await reboot(); }}>Remove</Act>}</div><p className="muted small mt4">PNG or JPG. Shown in the menu, on documents and in the customer portal.</p></div></div>
          <div className="fields"><Field label="Company name" required error={e.company}><Input value={v.company} onChange={(company) => d.set({ company })} maxLength={200} /></Field><Field label="Tagline"><Input value={v.tagline} onChange={(tagline) => d.set({ tagline })} maxLength={200} /></Field><Field label="Address" full hint="Printed on quotes and invoices."><TextArea rows={3} value={v.address} onChange={(address) => d.set({ address })} maxLength={1000} /></Field><Field label="Email" error={e.email}><Input type="email" value={v.email} onChange={(email) => d.set({ email })} /></Field><Field label="Phone"><Input value={v.phone} onChange={(phone) => d.set({ phone })} maxLength={60} /></Field><Field label="Website"><Input value={v.website} onChange={(website) => d.set({ website })} maxLength={300} /></Field><Field label="Tax number"><Input value={v.taxId} onChange={(taxId) => d.set({ taxId })} maxLength={60} /></Field></div></div></Card>
        <Card title="Look"><Setting title="Colour" help="Used for buttons, documents and web forms."><div className="row g6" role="radiogroup" aria-label="Colour">{ACCENTS.map(([k, c]) => <button key={k} type="button" role="radio" aria-checked={v.accent === k} aria-label={k} title={k} onClick={() => { d.set({ accent: k }); document.documentElement.dataset.accent = k; }} style={{ width: 28, height: 28, borderRadius: 8, background: c, display: 'grid', placeItems: 'center', color: '#fff' }}>{v.accent === k && <Tick size={15} />}</button>)}</div></Setting></Card>
        <Card title="Dates, numbers and money"><div className="fields"><Field label="Time zone" error={e.timezone}><Select value={v.timezone} onChange={(timezone) => d.set({ timezone })} options={zones()} /></Field><Field label="Dates look like"><Select value={v.dateFormat} onChange={(dateFormat) => d.set({ dateFormat })} options={[{ value: 'dmy', label: '31/12/2026' }, { value: 'mdy', label: '12/31/2026' }, { value: 'ymd', label: '2026-12-31' }]} /></Field><Field label="Numbers look like"><Select value={v.locale} onChange={(locale) => d.set({ locale })} options={LOCALES.map(([value, label]) => ({ value, label }))} /></Field><Field label="Weeks start on"><Select value={v.weekStart} onChange={(x) => d.set({ weekStart: Number(x) })} options={[1, 0, 6].map((i) => ({ value: String(i), label: DAYS[i] }))} /></Field><Field label="Financial year starts in" hint="Used in reports, targets and forecasts."><Select value={v.fiscalStart} onChange={(x) => d.set({ fiscalStart: Number(x) })} options={MONTHS.map((label, i) => ({ value: String(i + 1), label }))} /></Field><Field label="Main currency" hint="Fixed since the first start."><Input value={v.currency} disabled /></Field></div></Card>
        <Card title="Business hours"><p className="muted mb12">Automatic follow-ups are sent during these hours.</p><div className="col g16"><div className="row g12 wrap">{order.map((i) => <Check key={i} checked={hours.days.includes(i)} onChange={(on) => b({ days: on ? [...hours.days, i].sort() : hours.days.filter((x: number) => x !== i) })}>{DAYS[i].slice(0, 3)}</Check>)}</div><div className="row g8"><Input type="time" aria-label="Opens" value={hours.start} onChange={(start) => b({ start })} style={{ width: 120 }} /><span className="muted">to</span><Input type="time" aria-label="Closes" value={hours.end} onChange={(end) => b({ end })} style={{ width: 120 }} /></div>
          <Field label="Days closed"><div className="col g8"><div className="row g6 wrap">{v.holidays.map((h: string) => <Tag key={h} onRemove={() => d.set({ holidays: v.holidays.filter((x: string) => x !== h) })}>{app.fmt.date(h)}</Tag>)}</div><div className="row"><DateInput aria-label="Day closed" value={day} onChange={setDay} style={{ width: 170 }} /><Button icon={<Plus size={15} />} disabled={!day || v.holidays.includes(day)} onClick={() => { d.set({ holidays: [...v.holidays, day].sort() }); setDay(''); }}>Add</Button></div></div></Field></div></Card>
        <Card title="Address of this CRM"><Field label="Web address" hint="How customers and colleagues reach this computer. Links in emails, web forms and booking pages use it. Leave empty to use the address in your browser." error={e.baseUrl}><Input value={v.baseUrl} onChange={(baseUrl) => d.set({ baseUrl })} placeholder={location.origin} /></Field></Card>
      </div>
      <OwnValues />
      <SaveBar d={{ ...d, reset: () => { d.reset(); document.documentElement.dataset.accent = app.org.accent; } }} />
    </Page>
  );
}

/** Texts and numbers used in many places: change them once, and every template follows. */
function OwnValues() {
  const { data, refetch } = useGet<any>('/admin/settings/values', { stale: 0 }), [edit, setEdit] = useState<{ at: number; label: string; value: string } | null>(null);
  if (!data) return null;
  const list: any[] = data.list, keep = (l: any[]) => attempt(async () => { await api.put('/admin/settings/values', { list: l }); await refetch(); setEdit(null); reboot(); }, 'Saved');
  return (
    <div className="mt16"><Card title="Your own values" actions={<Button size="s" icon={<Plus size={14} />} onClick={() => setEdit({ at: list.length, label: '', value: '' })}>Add a value</Button>}>
      <p className="muted">For things you write in many emails and documents, such as opening hours or a price per hour. Insert them in templates; when you change one here, every template follows.</p>
      {list.length > 0 && <div className="mt12">{list.map((x, i) => <Setting key={x.key} title={x.label} help={<><code>{`{{our.${x.key}}}`}</code> {x.value.length > 90 ? x.value.slice(0, 90) + '…' : x.value}</>}><div className="row g6"><Button size="s" aria-label={`Change ${x.label}`} onClick={() => setEdit({ at: i, label: x.label, value: x.value })}>Change</Button><Button size="s" kind="ghost" aria-label={`Remove ${x.label}`} onClick={async () => { if (await ask({ title: `Remove “${x.label}”?`, body: 'Templates that use it will show nothing in its place.', yes: 'Remove', danger: true })) keep(list.filter((_, k) => k !== i)); }}>Remove</Button></div></Setting>)}</div>}
      {edit && <Dialog title={edit.at < list.length ? 'Change value' : 'New value'} wide="s" onClose={() => setEdit(null)} onSubmit={() => keep(edit.at < list.length ? list.map((x, k) => (k === edit.at ? { ...x, label: edit.label, value: edit.value } : x)) : [...list, { label: edit.label, value: edit.value }])} foot={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button kind="primary" type="submit" disabled={!edit.label.trim()}>Save</Button></>}>
        <div className="col g16"><Field label="Name" required><Input value={edit.label} onChange={(label) => setEdit({ ...edit, label })} maxLength={60} placeholder="Opening hours" /></Field><Field label="Value"><TextArea rows={3} value={edit.value} onChange={(value) => setEdit({ ...edit, value })} maxLength={2000} /></Field></div></Dialog>}
    </Card></div>
  );
}

export function Currencies() {
  const { data, error, refetch } = useGet<any>('/admin/currencies'), [add, setAdd] = useState<any>(null), save = (code: string, b: any) => attempt(async () => { await api.put(`/admin/currencies/${code}`, b); await refetch(); reboot(); }, 'Saved');
  return (
    <Page title="Currencies" help={data && `Reports and forecasts are in your main currency, ${data.base}.`} action={<Button kind="primary" icon={<Plus size={16} />} onClick={() => setAdd({ code: '', rate: null })}>Add a currency</Button>}>
      <div className="card">{!data ? <Loading error={error} /> : <table className="tbl"><thead><tr><th>Currency</th><th style={{ width: 230 }}>One unit equals</th><th style={{ width: 80 }}>In use</th></tr></thead><tbody>{data.list.map((c: any) => <tr key={c.code}><td><span className="med">{c.code}</span> <span className="muted">{c.name}</span></td><td>{c.code === data.base ? <span className="muted">Main currency</span> : <Rate rate={c.rate} base={data.base} onSave={(rate) => save(c.code, { rate, active: c.active })} />}</td><td><Switch label={`${c.code} in use`} checked={c.active} disabled={c.code === data.base} onChange={(active) => save(c.code, { rate: c.rate, active })} /></td></tr>)}</tbody></table>}</div>
      <p className="muted small mt12">New rates count from now on. Deals, quotes and invoices keep the rate they were made with until you change them.</p>
      {add && <Dialog title="Add a currency" wide="s" onClose={() => setAdd(null)} onSubmit={async () => { if (await save(add.code, { rate: Number(add.rate), active: true })) setAdd(null); }} foot={<><Button onClick={() => setAdd(null)}>Cancel</Button><Button kind="primary" type="submit" disabled={!add.code || !(add.rate > 0)}>Add</Button></>}><div className="col g16"><Field label="Currency"><Select value={add.code} onChange={(code) => setAdd({ ...add, code })} options={data.all.filter((c: any) => !data.list.some((x: any) => x.code === c.code)).map((c: any) => ({ value: c.code, label: `${c.name} (${c.code})` }))} /></Field><Field label={`One ${add.code || 'unit'} in ${data.base}`}><NumberInput value={add.rate} onChange={(rate) => setAdd({ ...add, rate })} min={0} /></Field></div></Dialog>}
    </Page>
  );
}
function Rate({ rate, base, onSave }: { rate: number; base: string; onSave: (n: number) => void }) {
  const [v, setV] = useState<any>(rate);
  return <form className="row g6" onSubmit={(e) => { e.preventDefault(); if (Number(v) > 0) onSave(Number(v)); }}><NumberInput small aria-label="Rate" value={v} onChange={setV} /><span className="muted">{base}</span>{Number(v) !== rate && Number(v) > 0 && <Button size="s" kind="primary" type="submit">Save</Button>}</form>;
}

export function Documents() {
  const app = useApp(), d = useDraft<any>('/admin/settings/pdf'), org = useDraft<any>('/admin/settings/org', { body: (x: any) => ({ terms: x.terms, footer: x.footer }) }), pay = useDraft<any>('/admin/settings/payments'), sample = useSample(), v = d.v;
  if (!v || !org.v || !pay.v) return <Page title="Quotes and invoices"><div className="card"><Loading error={d.error || org.error || pay.error} /></div></Page>;
  const all = { dirty: d.dirty || org.dirty || pay.dirty, busy: d.busy || org.busy || pay.busy, save: async () => { if (d.dirty) await d.save(); if (org.dirty) await org.save(); if (pay.dirty) await pay.save(); }, reset: () => { d.reset(); org.reset(); pay.reset(); } };
  const kinds = ['quotes', 'sales_orders', 'invoices', 'purchase_orders'].filter((k) => app.mod(k));
  return (
    <Page title="Quotes and invoices" help="How your PDF documents look." action={sample && <a className="btn" href={`/api/records/${sample.module}/${sample.id}/pdf`} target="_blank" rel="noopener">See an example</a>}>
      <div className="col g16">
        <Card title="Titles"><div className="fields">{kinds.map((k) => <Field key={k} label={app.mod(k)!.plural}><Input value={v.titles?.[k] ?? ''} placeholder={app.mod(k)!.label} maxLength={60} onChange={(t) => d.set({ titles: { ...v.titles, [k]: t } })} /></Field>)}</div></Card>
        <Card title="What to show"><Setting title="Product codes"><Switch label="Product codes" checked={v.showCode} onChange={(showCode) => d.set({ showCode })} /></Setting><Setting title="Discounts"><Switch label="Discounts" checked={v.showDiscount} onChange={(showDiscount) => d.set({ showDiscount })} /></Setting><Setting title="Tax for each line"><Switch label="Tax for each line" checked={v.showTax} onChange={(showTax) => d.set({ showTax })} /></Setting><Setting title="A line to sign on"><Switch label="A line to sign on" checked={v.showSignature} onChange={(showSignature) => d.set({ showSignature })} /></Setting></Card>
        <Card title="Texts"><div className="col g16"><Field label="Terms" hint="Added to new quotes, orders and invoices that have no terms of their own."><TextArea rows={4} value={org.v.terms} onChange={(terms) => org.set({ terms })} maxLength={5000} /></Field><Field label="Bank details" hint="Printed as “How to pay” on unpaid invoices, and shown online."><TextArea rows={3} value={org.v.footer} onChange={(footer) => org.set({ footer })} maxLength={1000} placeholder={'IBAN …\nBIC …'} /></Field><Field label="Bottom of every page"><Input value={v.footer} onChange={(footer) => d.set({ footer })} maxLength={500} placeholder={`${app.org.company} · registered in …`} /></Field></div></Card>
        <Card title="Online payment"><Field label="Payment link" hint={<>Adds a “Pay online” button to invoices online. Use a payment link from Stripe, PayPal, Mollie, Razorpay or your bank. <code>{'{number}'}</code>, <code>{'{amount}'}</code> and <code>{'{currency}'}</code> are filled in. Record the payment here when the money arrives.</>} error={pay.errors.url}><Input value={pay.v.url} onChange={(url) => pay.set({ url })} placeholder="https://paypal.me/yourname/{amount}{currency}" /></Field></Card>
      </div>
      <SaveBar d={all} />
    </Page>
  );
}
function useSample(): { module: string; id: number } | null {
  const app = useApp(), m = ['invoices', 'quotes', 'sales_orders'].find((k) => app.perms(k).read), { data } = useGet<any[]>(m ? `/lookup/${m}` : null);
  return m && data?.[0] ? { module: m, id: data[0].id } : null;
}

export function PortalSettings() {
  const app = useApp(), d = useDraft<any>('/admin/settings/portal'), v = d.v;
  if (!v) return <Page title="Customer portal"><div className="card"><Loading error={d.error} /></div></Page>;
  const sw = (k: string, title: string, help?: string) => <Setting title={title} help={help}><Switch label={title} checked={v[k]} onChange={(on) => d.set({ [k]: on })} /></Setting>;
  return (
    <Page title="Customer portal" help="A private page where customers see their own quotes, invoices and support cases.">
      <div className="col g16"><Card>{sw('enabled', 'Open the portal to customers', 'Invite someone from their contact page: More, Invite to portal.')}</Card>
        {v.enabled && <><Card title="Customers can"><div>{sw('quotes', 'See and accept quotes')}{sw('invoices', 'See and pay invoices')}{sw('cases', 'Ask for help and follow their cases')}{sw('solutions', 'Read published help articles')}{sw('companyWide', 'See documents and cases of their whole company', 'Off: only their own.')}</div></Card>
          <Card title="Welcome text"><TextArea aria-label="Welcome text" rows={3} value={v.welcome} onChange={(welcome) => d.set({ welcome })} maxLength={1000} placeholder={`Welcome to ${app.org.company}. How can we help?`} /></Card><Card title="Address"><CopyField value={`${app.org.baseUrl || location.origin}/portal`} /></Card></>}</div>
      <SaveBar d={d} />
    </Page>
  );
}

/* ---------- connections ---------- */
const CHAT = { slack: 'Slack', teams: 'Microsoft Teams', google: 'Google Chat' } as Record<string, string>;
export function Integrations() {
  const { data, error, refetch } = useGet<any>('/admin/integrations', { stale: 0 }), mail = useDraft<any>('/admin/settings/mail'), [open, setOpen] = useState('');
  const done = () => { refetch(); refresh('/senders', '/me/notifications-setup'); reboot(); setOpen(''); };
  const row = (k: string, icon: ReactNode, title: string, help: string, need: string, on?: string) => <div className="set-row" key={k}><span className="faint">{icon}</span><div className="grow"><div className="med row g6">{title}{on ? <Tag color="green">Connected</Tag> : <Tag>Not connected</Tag>}</div><p>{help}</p><p className="faint">{on || `You need: ${need}`}</p></div><Button onClick={() => setOpen(k)}>{on ? 'Change' : 'Connect'}</Button></div>;
  return (
    <Page title="Connections" help="Everything here is optional. The CRM works without it, and nothing leaves this computer until you connect something.">
      <div className="col g16">
        <Card>{!data ? <Loading error={error} /> : <div>
          {row('smtp', <Mail size={20} />, 'Email for the whole company', 'Sends mailings, alerts, invitations, password resets and web form replies.', 'the SMTP server, user name and password of your email provider', data.smtp ? `${data.smtp.fromEmail} through ${data.smtp.host}` : data.sender && `${data.sender}, the mailbox your team shares`)}
          {row('microsoft', <KeyRound size={20} />, 'Microsoft 365 and Outlook.com', 'Lets people connect their Outlook mailbox by signing in at Microsoft. Set up once for everyone.', 'a free app registration at Microsoft, which takes a few minutes', data.microsoft && 'Ready. Everyone can now connect their mailbox under “Email accounts”')}
          {row('twilio', <Smartphone size={20} />, 'Text messages, WhatsApp and calls (Twilio)', 'Send and receive messages, and call from a contact’s page.', 'a Twilio account: Account SID, Auth Token and a phone number', data.twilio && `Number ${data.twilio.from}`)}
          {row('chat', <MessageSquare size={20} />, 'Team chat', 'Let workflows post to Slack, Microsoft Teams or Google Chat.', 'an “incoming webhook” address from your chat', data.chat && CHAT[data.chat.kind])}
          {row('ai', <Bot size={20} />, 'Writing assistant', 'Summaries, email drafts, and lists from a plain question.', 'an Anthropic API key, or an Ollama server of your own', data.ai && (data.ai.provider === 'ollama' ? `Ollama, ${data.ai.model}` : `Claude, ${data.ai.model || data.defaultModel}`))}
        </div>}</Card>
        {mail.v && <Card title="Email options"><Setting title="Check mailboxes every"><Select auto aria-label="Check every" value={mail.v.syncMinutes} onChange={(x) => mail.set({ syncMinutes: Number(x) })} options={[1, 2, 5, 10, 15, 30, 60].map((n) => ({ value: String(n), label: n === 1 ? 'minute' : `${n} minutes` }))} /></Setting><Setting title="Show when emails are opened and clicked" help="Adds an invisible picture and tracked links to emails you send. In some countries you must tell people about this."><Switch label="Track opens and clicks" checked={mail.v.tracking} onChange={(tracking) => mail.set({ tracking })} /></Setting><SaveBar d={mail} /></Card>}
        {data && <Card title="For developers"><div className="col g12"><p className="muted">Other programs can read and write everything through the API. Make a key under “Apps and calendar link”. <a href="/api/openapi.json" target="_blank" rel="noopener">API description (OpenAPI)</a></p><Field label="API address"><CopyField value={data.api} /></Field><Field label="Webhook signing secret" hint={<>Each webhook carries an <code>x-hearth-signature</code> header: <code>sha256=</code> and the HMAC of <code>x-hearth-timestamp</code>, a full stop and the body.</>}><CopyField value={data.webhookSecret} /></Field></div></Card>}
      </div>
      {open === 'smtp' && <Smtp first={data.smtp} onDone={done} onClose={() => setOpen('')} />}{open === 'microsoft' && <Microsoft first={data.microsoft} onDone={done} onClose={() => setOpen('')} />}{open === 'chat' && <Chat first={data.chat} onDone={done} onClose={() => setOpen('')} />}{open === 'twilio' && <Twilio first={data.twilio} base={data.baseUrl} onDone={done} onClose={() => setOpen('')} />}{open === 'ai' && <Ai first={data.ai} model={data.defaultModel} onDone={done} onClose={() => setOpen('')} />}
    </Page>
  );
}
function Connect({ id, title, help, has, body, children, onDone, onClose, ready, extra }: { id: string; title: string; help: ReactNode; has: boolean; body: () => any; children: (e: Record<string, string>) => ReactNode; onDone: () => void; onClose: () => void; ready: boolean; extra?: ReactNode }) {
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({});
  return <Dialog title={title} onClose={onClose} busy={busy} onSubmit={async () => { setBusy(true); setErrors({}); try { await api.put(`/admin/integrations/${id}`, body()); toast('Connected'); onDone(); } catch (e: any) { setErrors(e.fields ?? {}); fail(e); setBusy(false); } }} foot={<>{has && <Button kind="ghost" onClick={async () => { if (await ask({ title: `Disconnect ${title.toLowerCase()}?`, yes: 'Disconnect', danger: true })) attempt(async () => { await api.del(`/admin/integrations/${id}`); onDone(); }, 'Disconnected'); }}>Disconnect</Button>}{extra}<span className="grow muted small">{busy && 'Trying it out…'}</span><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={!ready}>{has ? 'Save' : 'Connect'}</Button></>}><div className="col g16"><div className="note-box info">{help}</div>{children(errors)}</div></Dialog>;
}
type P = { first: any; onDone: () => void; onClose: () => void };
function Smtp({ first, ...p }: P) {
  const app = useApp(), [v, setV] = useState<any>(first ?? { host: '', port: 465, secure: true, user: '', pass: '', fromName: app.org.company, fromEmail: '', perMinute: 60 }), set = (x: any) => setV({ ...v, ...x });
  return <Connect id="smtp" title="Email for the whole company" has={!!first} ready={!!v.host && !!v.fromEmail} body={() => ({ ...v, port: Number(v.port), perMinute: Number(v.perMinute) || 60 })} {...p} extra={first && <Act run={async () => { const r = await api.post('/admin/integrations/smtp/test'); toast(`Sent a test to ${r.to}`); }}>Send me a test</Act>} help="Use the mail server of your provider, or a sending service such as Postmark, SendGrid, Mailgun or Amazon SES. For large mailings a sending service is better: normal mailboxes allow only a few hundred emails a day. With Microsoft 365, connect a mailbox under “Email accounts” and share it with the team instead: it is then used here by itself.">{(e) => <>
    <div className="fields"><Field label="Sender name"><Input value={v.fromName} onChange={(fromName) => set({ fromName })} /></Field><Field label="Sender address" error={e.fromEmail}><Input type="email" value={v.fromEmail} onChange={(fromEmail) => set({ fromEmail })} /></Field></div>
    <div className="fields three"><Field label="Mail server (SMTP)" error={e.host}><Input value={v.host} onChange={(host) => set({ host })} placeholder="smtp.example.com" /></Field><Field label="Port" error={e.port}><Input type="number" value={v.port} onChange={(port) => set({ port, secure: port === '465' ? true : ['25', '587', '2525'].includes(port) ? false : v.secure })} /></Field><Field label="Encryption"><Select value={v.secure ? 's' : ''} onChange={(s) => set({ secure: s === 's' })} options={[{ value: 's', label: 'TLS from the start' }, { value: '', label: 'STARTTLS' }]} /></Field></div>
    <div className="fields"><Field label="User name"><Input value={v.user} onChange={(user) => set({ user })} autoComplete="off" /></Field><Field label="Password"><Password value={v.pass} onChange={(pass) => set({ pass })} name="smtp-password" /></Field><Field label="Emails per minute" hint="Your provider may limit this."><Input type="number" min={1} max={2000} value={v.perMinute} onChange={(perMinute) => set({ perMinute })} /></Field></div></>}</Connect>;
}
function Microsoft({ first, ...p }: P) {
  const [v, setV] = useState<any>(first ?? { clientId: '', secret: '', tenant: '' }), set = (x: any) => setV({ ...v, ...x }), o = location.origin, ok = o.startsWith('https://') || /^http:\/\/localhost(:|$)/.test(o);
  return <Connect id="microsoft" title="Microsoft 365" has={!!first} ready={!!v.clientId && !!v.secret} body={() => ({ clientId: v.clientId, secret: v.secret, tenant: v.tenant })} {...p} help="Microsoft wants to know which program reads your mail, so you register this CRM there. It is free.">{(e) => <>
    {!ok && <div className="note-box warn">Microsoft only works with an address that starts with https, or with http://localhost on the computer the CRM runs on. You are now at {o}.</div>}
    <ol className="steps"><li>Sign in at <a href="https://entra.microsoft.com" target="_blank" rel="noopener">entra.microsoft.com</a> and open App registrations, New registration.</li><li>Give it a name, such as “CRM”. Under Redirect URI choose “Web” and paste this address:<div className="mt8"><CopyField value={`${o}/oauth/microsoft`} /></div></li><li>Copy the two IDs from the overview page to here.</li><li>Open Certificates &amp; secrets, make a new client secret and copy its <b>Value</b>. Note the date it ends: you need a new one then.</li></ol>
    <Field label="Application (client) ID" error={e.clientId}><Input value={v.clientId} onChange={(clientId) => set({ clientId })} autoComplete="off" /></Field>
    <Field label="Directory (tenant) ID" hint="Leave empty only if you allowed accounts of other companies or personal accounts (Outlook.com)." error={e.tenant}><Input value={v.tenant} onChange={(tenant) => set({ tenant })} autoComplete="off" /></Field>
    <Field label="Client secret (value)" error={e.secret}><Password value={v.secret} onChange={(secret) => set({ secret })} name="microsoft-secret" /></Field></>}</Connect>;
}
function Chat({ first, ...p }: P) {
  const [v, setV] = useState<any>(first ?? { kind: 'slack', url: '' });
  const how = { slack: 'In Slack: Apps, “Incoming Webhooks”, Add to Slack, choose a channel and copy the address.', teams: 'In Teams: open the channel, Workflows, “Post to a channel when a webhook request is received”, and copy the address.', google: 'In Google Chat: open the space, Apps and integrations, Webhooks, and copy the address.' } as any;
  return <Connect id="chat" title="Team chat" has={!!first} ready={!!v.url} body={() => v} {...p} help={how[v.kind]}>{(e) => <><Radio name="Chat" value={v.kind} onChange={(kind) => setV({ ...v, kind })} options={Object.entries(CHAT).map(([value, label]) => ({ value, label }))} /><Field label="Webhook address" error={e.url}><Input value={v.url} onChange={(url) => setV({ ...v, url })} placeholder="https://" /></Field></>}</Connect>;
}
function Twilio({ first, base, ...p }: P & { base: string }) {
  const [v, setV] = useState<any>(first ?? { sid: '', token: '', from: '', whatsappFrom: '' }), set = (x: any) => setV({ ...v, ...x });
  return <Connect id="twilio" title="Twilio" has={!!first} ready={!!v.sid && !!v.token && !!v.from} body={() => ({ sid: v.sid, token: v.token, from: v.from.replace(/[\s()-]/g, ''), whatsappFrom: (v.whatsappFrom ?? '').replace(/[\s()-]/g, '') })} {...p} help="Sign up at twilio.com and buy a number. Account SID and Auth Token are on the first page of the Twilio console. Twilio charges for each message and call.">{(e) => <>
    <Field label="Account SID" error={e.sid}><Input value={v.sid} onChange={(sid) => set({ sid })} placeholder="AC…" /></Field><Field label="Auth Token" error={e.token}><Password value={v.token} onChange={(token) => set({ token })} name="twilio-token" /></Field>
    <div className="fields"><Field label="Your Twilio number" error={e.from}><Input value={v.from} onChange={(from) => set({ from })} placeholder="+14155550123" /></Field><Field label="WhatsApp sender" hint="Leave empty if you do not use WhatsApp." error={e.whatsappFrom}><Input value={v.whatsappFrom} onChange={(whatsappFrom) => set({ whatsappFrom })} placeholder="+14155550123" /></Field></div>
    <Field label="To receive messages" hint="Paste this in Twilio, on your number, under “A message comes in”. Twilio must be able to reach this computer from the internet."><CopyField value={`${base}/hooks/twilio`} /></Field></>}</Connect>;
}
function Ai({ first, model, ...p }: P & { model: string }) {
  const [v, setV] = useState<any>(first ?? { provider: 'claude', apiKey: '', model: '', url: 'http://localhost:11434', includePersonal: false }), set = (x: any) => setV({ ...v, ...x }), claude = v.provider === 'claude';
  return <Connect id="ai" title="Writing assistant" has={!!first} ready={claude ? !!v.apiKey : !!v.url && !!v.model} body={() => ({ provider: v.provider, apiKey: claude ? v.apiKey : undefined, model: v.model || undefined, url: claude ? undefined : v.url, includePersonal: v.includePersonal })} {...p} help={claude ? 'Make an API key at platform.claude.com. The record you ask about is sent to Anthropic, only when someone uses the assistant. Anthropic charges for use.' : 'Runs on your own computer or network. Nothing is sent outside.'}>{(e) => <>
    <Radio name="Assistant" value={v.provider} onChange={(provider) => set({ provider, model: '' })} options={[{ value: 'claude', label: 'Claude, by Anthropic', help: 'Best results. Needs internet and an API key.' }, { value: 'ollama', label: 'Ollama, on your own computer', help: 'Private and free. Needs a strong computer.' }]} />
    {claude ? <><Field label="API key" error={e.apiKey}><Password value={v.apiKey ?? ''} onChange={(apiKey) => set({ apiKey })} name="ai-key" /></Field><Field label="Model" hint={v.model && v.model !== model ? undefined : 'This model needs an Anthropic account with standard 30-day data retention. Accounts with zero data retention must enter another model.'}><Input value={v.model} placeholder={model} onChange={(m) => set({ model: m })} /></Field></> : <><Field label="Address"><Input value={v.url} onChange={(url) => set({ url })} /></Field><Field label="Model" hint="Its name in Ollama."><Input value={v.model} placeholder="llama3.1" onChange={(m) => set({ model: m })} /></Field></>}
    <Check checked={v.includePersonal} onChange={(includePersonal) => set({ includePersonal })}>Also send fields marked as personal data<span className="muted" style={{ display: 'block' }}>Such as email addresses and phone numbers. Off is safer.</span></Check></>}</Connect>;
}

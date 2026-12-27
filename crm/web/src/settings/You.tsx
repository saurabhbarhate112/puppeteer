import { KeyRound, Laptop, Mail, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { api } from '../lib/api.ts';
import { reboot, refresh, useApp, useGet } from '../lib/app.tsx';
import { setTheme, theme, type Theme } from '../lib/theme.ts';
import { Codes, NewPassword, Password, TwoStep } from '../shell/Auth.tsx';
import { zones } from '../shell/Setup.tsx';
import { Editor } from '../ui/Editor.tsx';
import { Act, ask, attempt, Button, Card, Check, CopyField, Dialog, Empty, fail, Field, Input, Loading, plural, Select, Segmented, Setting, Switch, Tag, toast } from '../ui/kit.tsx';
import { Page, Things } from './common.tsx';

export function Profile() {
  const app = useApp(), u = app.user, first = { name: u.name, title: u.title ?? '', phone: u.phone ?? '', timezone: u.timezone ?? '', signature: u.signature ?? '' }, [v, setV] = useState(first), dirty = JSON.stringify(v) !== JSON.stringify(first), look = theme.use();
  const set = (x: Partial<typeof v>) => setV({ ...v, ...x });
  return (
    <Page title="Your profile" help={u.email}>
      <div className="col g16">
        <Card title="About you"><div className="fields"><Field label="Name" required><Input value={v.name} onChange={(name) => set({ name })} maxLength={200} autoComplete="name" /></Field><Field label="Job title"><Input value={v.title} onChange={(title) => set({ title })} maxLength={120} /></Field><Field label="Phone"><Input type="tel" value={v.phone} onChange={(phone) => set({ phone })} maxLength={60} /></Field><Field label="Time zone"><Select value={v.timezone} empty={`Same as the company (${app.org.timezone})`} onChange={(timezone) => set({ timezone })} options={zones()} /></Field>
          <Field label="Email signature" full hint="Added below the emails you write."><Editor value={v.signature} onChange={(signature) => set({ signature })} minHeight={90} /></Field></div>
          <div className="row end mt16"><Act kind="primary" disabled={!dirty || !v.name.trim()} run={async () => { await api.patch('/me', v); await reboot(); toast('Saved'); }}>Save</Act></div></Card>
        <Card title="Preferences">
          <Setting title="Appearance"><Segmented label="Appearance" value={look} onChange={(t: Theme) => setTheme(t)} options={[{ value: 'system', label: 'Like my computer' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} /></Setting>
          <Setting title="Rows in a list"><Select auto aria-label="Rows in a list" value={String(u.prefs.rows ?? 50)} onChange={(r) => attempt(async () => { await api.patch('/me/prefs', { rows: Number(r) }); await reboot(); }, 'Saved')} options={['25', '50', '100', '200']} /></Setting>
          <Setting title="Available for new records" help="Switch this off when you are away. Assignment rules then skip you."><Switch label="Available" checked={u.available} onChange={(available) => attempt(async () => { await api.patch('/me', { available }); await reboot(); }, available ? 'You are available' : 'You are marked as away')} /></Setting>
        </Card>
      </div>
    </Page>
  );
}
const device = (ua: string) => `${/Edg/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : /Chrome/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'A browser'} on ${/iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'a device'}`;
export function Security() {
  const app = useApp(), { data, error, refetch } = useGet<any[]>('/me/sessions', { stale: 0 }), [step, setStep] = useState(false), [pw, setPw] = useState<null | 'off' | 'codes'>(null), [codes, setCodes] = useState<string[] | null>(null), [change, setChange] = useState(false);
  return (
    <Page title="Password and sign-in">
      <div className="col g16">
        <Card><Setting title="Password" help="Changing it signs you out everywhere else."><Button onClick={() => setChange(true)}>Change password</Button></Setting>
          <Setting title={<span className="row g6">Two-step sign-in {app.user.twoStep ? <Tag color="green">On</Tag> : <Tag>Off</Tag>}</span>} help="After your password you also enter a code from an app on your phone. This stops others even if they know your password.">{app.user.twoStep ? <div className="row"><Button onClick={() => setPw('codes')}>New recovery codes</Button><Button onClick={() => setPw('off')}>Switch off</Button></div> : <Button kind="primary" onClick={() => setStep(true)}>Set up</Button>}</Setting></Card>
        <Card title="Where you are signed in" actions={(data?.length ?? 0) > 1 && <Act size="s" run={async () => { await api.del('/me/sessions/others'); refetch(); toast('Signed out everywhere else'); }}>Sign out everywhere else</Act>}>{!data ? <Loading error={error} rows={2} /> : <div className="rows flush">{data.map((s) => <div key={s.id}>{/iPhone|Android/.test(s.ua) ? <Smartphone size={18} className="faint" /> : <Laptop size={18} className="faint" />}<span className="grow"><span className="med">{device(s.ua ?? '')}</span>{s.current && <Tag color="green">This one</Tag>}<span className="muted small" style={{ display: 'block' }}>{s.ip}, last used {app.fmt.ago(s.seen_at)}</span></span>{!s.current && <Act size="s" run={async () => { await api.del(`/me/sessions/${s.id}`); refetch(); }}>Sign out</Act>}</div>)}</div>}</Card>
      </div>
      {change && <Dialog title="Change password" wide="s" onClose={() => setChange(false)}><NewPassword current save={async (password, current) => { await api.post('/me/password', { current, password }); setChange(false); refetch(); toast('Password changed'); }} /></Dialog>}
      {step && <Dialog title="Set up two-step sign-in" wide="m" onClose={() => { setStep(false); reboot(); }}><TwoStep onDone={() => { setStep(false); reboot(); }} /></Dialog>}
      {pw && <Confirm title={pw === 'off' ? 'Switch off two-step sign-in' : 'New recovery codes'} text={pw === 'off' ? 'Your account will only be protected by its password.' : 'Your old recovery codes stop working.'} yes={pw === 'off' ? 'Switch off' : 'Make new codes'} onClose={() => setPw(null)} run={async (password) => { if (pw === 'off') { await api.post('/me/2fa/off', { password }); await reboot(); } else setCodes((await api.post('/me/2fa/codes', { password })).codes); }} />}
      {codes && <Dialog title="Your recovery codes" onClose={() => setCodes(null)}><Codes codes={codes} onDone={() => setCodes(null)} /></Dialog>}
    </Page>
  );
}
/** Ask for the password once more before something sensitive. */
export function Confirm({ title, text, yes, onClose, run, danger, children }: { title: string; text?: string; yes: string; onClose: () => void; run: (password: string) => Promise<any>; danger?: boolean; children?: React.ReactNode }) {
  const [p, setP] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); setErr(''); try { await run(p); onClose(); } catch (e: any) { setErr(e.message); setBusy(false); } };
  return <Dialog title={title} wide="s" onClose={onClose} busy={busy} onSubmit={go} foot={<><Button onClick={onClose}>Cancel</Button><Button kind={danger ? 'danger' : 'primary'} type="submit" busy={busy} disabled={!p}>{yes}</Button></>}><div className="col g16">{text && <p className="muted">{text}</p>}{children}<Field label="Your password" error={err}><Password value={p} onChange={setP} autoFocus /></Field></div></Dialog>;
}
export function Notifications() {
  const { data, error, refetch } = useGet<any>('/me/notifications-setup'), [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const chosen = (t: any) => data.chosen[t.key] ?? { app: true, email: t.email }, set = (key: string, x: any) => attempt(async () => { await api.put('/me/notifications-setup', { ...Object.fromEntries(data.types.map((t: any) => [t.key, chosen(t)])), [key]: x }); await refetch(); });
  return (
    <Page title="Notifications" help="Choose what you want to hear about.">
      <div className="col g16"><Card>{!data ? <Loading error={error} /> : <table className="tbl"><thead><tr><th>Tell me when</th><th style={{ width: 90, textAlign: 'center' }}>In the app</th><th style={{ width: 90, textAlign: 'center' }}>By email</th></tr></thead><tbody>{data.types.map((t: any) => { const c = chosen(t); return <tr key={t.key}><td style={{ whiteSpace: 'normal' }}>{t.label}</td><td style={{ textAlign: 'center' }}><Check aria-label={`${t.label}: in the app`} checked={c.app} onChange={(app) => set(t.key, { ...c, app })} /></td><td style={{ textAlign: 'center' }}><Check aria-label={`${t.label}: by email`} checked={c.email} onChange={(email) => set(t.key, { ...c, email })} /></td></tr>; })}</tbody></table>}{data && !data.emailReady && <p className="muted small mt12">Emails start once an administrator connects a mail server.</p>}</Card>
        <Card><Setting title="Pop-ups on this computer" help="Show new notifications even when the CRM is in the background.">{perm === 'unsupported' ? <span className="muted">Not available in this browser</span> : perm === 'granted' ? <Tag color="green">On</Tag> : perm === 'denied' ? <span className="muted">Blocked. Allow it in your browser’s settings.</span> : <Button onClick={async () => setPerm(await Notification.requestPermission())}>Switch on</Button>}</Setting></Card></div>
    </Page>
  );
}

/* ---------- mailboxes ---------- */
const HOSTS: Record<string, { label: string; smtp: [string, number, boolean]; imap: [string, number, boolean]; help: string }> = {
  gmail: { label: 'Gmail or Google Workspace', smtp: ['smtp.gmail.com', 465, true], imap: ['imap.gmail.com', 993, true], help: 'Google needs an “app password” here, not your normal one. In your Google account: Security, 2-Step Verification, App passwords.' },
  outlook: { label: 'Outlook or Microsoft 365', smtp: ['smtp.office365.com', 587, false], imap: ['outlook.office365.com', 993, true], help: 'You sign in at Microsoft on the next page. The CRM never sees your password.' },
  yahoo: { label: 'Yahoo', smtp: ['smtp.mail.yahoo.com', 465, true], imap: ['imap.mail.yahoo.com', 993, true], help: 'Yahoo needs an app password: Account security, Generate app password.' },
  icloud: { label: 'iCloud', smtp: ['smtp.mail.me.com', 587, false], imap: ['imap.mail.me.com', 993, true], help: 'Apple needs an app-specific password from your Apple account page.' },
  zoho: { label: 'Zoho Mail', smtp: ['smtp.zoho.com', 465, true], imap: ['imap.zoho.com', 993, true], help: 'Switch on IMAP in Zoho Mail settings first. With two-step sign-in you need an app password.' },
  fastmail: { label: 'Fastmail', smtp: ['smtp.fastmail.com', 465, true], imap: ['imap.fastmail.com', 993, true], help: 'Make an app password in Settings, Privacy and security.' },
  other: { label: 'Another provider', smtp: ['', 465, true], imap: ['', 993, true], help: 'Your provider’s help pages list the names of the mail servers.' },
};
/** Leaves for Microsoft's sign-in page. It sends people back to MicrosoftReturn. */
const microsoft = async (b: any) => { try { location.assign((await api.post('/mailboxes/microsoft/start', b)).url); } catch (e) { fail(e); } };
export function MicrosoftReturn() {
  const [, go] = useLocation(), [error, setError] = useState(''), once = useRef(false);
  useEffect(() => {
    if (once.current) return; once.current = true;
    const q = new URLSearchParams(location.search), state = q.get('state'), code = q.get('code');
    history.replaceState(null, '', location.pathname); // the code is used up; no need to keep it in the address
    if (!state || !code) { setError(q.get('error') === 'access_denied' && !/AADSTS/.test(q.get('error_description') ?? '') ? 'You cancelled the sign-in.' : q.get('error_description')?.split(/\r?\n/)[0] || 'Microsoft did not send an answer.'); return; }
    api.post('/mailboxes/microsoft/finish', { state, code }).then((r: any) => { toast(`${r.email} is connected`); refresh('/mailboxes', '/senders'); reboot(); go('/settings/mailboxes', { replace: true }); }, (e: any) => setError(e.message));
  }, []);
  return <Page title="Connecting your mailbox"><div className="card">{error ? <Empty icon={<Mail size={26} />} title="That did not work" action={<Button kind="primary" onClick={() => go('/settings/mailboxes', { replace: true })}>Back to email accounts</Button>}>{error}</Empty> : <Loading rows={2} />}</div></Page>;
}
export function Mailboxes() {
  const app = useApp(), [edit, setEdit] = useState<any>(null);
  return <><Things path="/mailboxes" title="Email accounts" help="Send from your own address and see replies next to the right person." empty="No mailbox connected yet" icon={<Mail size={26} />} addLabel="Connect a mailbox" onAdd={() => setEdit({})} onEdit={setEdit} after={() => { reboot(); refresh('/senders'); }}
    patchActive={(b: any, active) => api.put(`/mailboxes/${b.id}`, { name: b.name, email: b.email, shared: b.shared, inbound: b.inbound, smtp: b.smtp && { ...b.smtp, hasPass: undefined }, imap: b.imap && { ...b.imap, hasPass: undefined }, active })}
    line={(b: any) => <>{b.email} · {[b.smtp && 'sends', b.imap && 'receives'].filter(Boolean).join(' and ')}{b.lastSync && `, checked ${app.fmt.ago(b.lastSync)}`}{b.error && <span className="bad"> · {b.error}</span>}</>} tag={(b: any) => b.shared && <Tag>Shared</Tag>} more={(b: any) => [b.microsoft && { label: 'Sign in again', onClick: () => microsoft({ id: b.id, name: b.name, email: b.email, shared: b.shared, inbound: b.inbound, send: !!b.smtp, receive: !!b.imap }) }, !!b.imap && { label: 'Check for email now', onClick: async () => { const r = await api.post(`/mailboxes/${b.id}/sync`); toast(r?.stored ? plural(r.stored, 'new email') : 'No new email'); refresh('/mailboxes', '/emails'); } }]} deleteBody={() => 'Emails that are already here stay.'} />
    {edit && <MailboxForm first={edit} onClose={() => setEdit(null)} />}</>;
}
function MailboxForm({ first, onClose }: { first: any; onClose: () => void }) {
  const app = useApp(), fresh = !first.id, [kind, setKind] = useState<string>(fresh ? '' : 'other'), [busy, setBusy] = useState(false), [more, setMore] = useState(!fresh);
  const [v, setV] = useState<any>(fresh ? { name: app.user.name, email: app.user.email, user: '', pass: '', shared: false, inbound: 'match', send: true, receive: true, smtp: null, imap: null } : { ...first, user: first.smtp?.user ?? first.imap?.user ?? '', pass: '', send: !!first.smtp, receive: !!first.imap, smtp: first.smtp ?? { host: '', port: 465, secure: true }, imap: first.imap ?? { host: '', port: 993, secure: true } });
  const set = (x: any) => setV((o: any) => ({ ...o, ...x })), pick = (k: string) => { const h = HOSTS[k]; setKind(k); setMore(k === 'other'); set({ smtp: { host: h.smtp[0], port: h.smtp[1], secure: h.smtp[2] }, imap: { host: h.imap[0], port: h.imap[1], secure: h.imap[2] } }); };
  const ms = kind === 'outlook' || !!first.microsoft, blocked = ms && fresh && !app.can.microsoft;
  const save = async () => {
    setBusy(true);
    if (ms && fresh) { await microsoft({ name: v.name, email: v.email, shared: v.shared, inbound: v.inbound, send: v.send, receive: v.receive }); setBusy(false); return; }
    const user = v.user || v.email, server = (s: any) => ({ host: s.host.trim(), port: Number(s.port), secure: s.secure, user, pass: v.pass });
    try { const b = { name: v.name, email: v.email, shared: v.shared, inbound: v.inbound, active: first.active ?? true, smtp: v.send ? { ...server(v.smtp), fromName: v.name, fromEmail: v.email, perMinute: v.smtp.perMinute ?? 60 } : null, imap: v.receive ? server(v.imap) : null }; if (first.id) await api.put(`/mailboxes/${first.id}`, b); else await api.post('/mailboxes', b); toast('Mailbox connected'); refresh('/mailboxes', '/senders'); await reboot(); onClose(); } catch (e) { fail(e); setBusy(false); }
  };
  const server = (k: 'smtp' | 'imap', label: string) => <div className="fields three"><Field label={label}><Input value={v[k].host} onChange={(host) => set({ [k]: { ...v[k], host } })} placeholder={k === 'smtp' ? 'smtp.example.com' : 'imap.example.com'} /></Field><Field label="Port"><Input type="number" value={v[k].port} onChange={(port) => set({ [k]: { ...v[k], port, secure: ['465', '993'].includes(port) ? true : ['587', '25', '143'].includes(port) ? false : v[k].secure } })} /></Field><Field label="Encryption"><Select value={v[k].secure ? 's' : ''} onChange={(s) => set({ [k]: { ...v[k], secure: s === 's' } })} options={[{ value: 's', label: 'TLS from the start' }, { value: '', label: 'STARTTLS' }]} /></Field></div>;
  if (!kind) return <Dialog title="Who is your email with?" onClose={onClose}><div className="tiles" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>{Object.entries(HOSTS).map(([k, h]) => <button key={k} className="tile" onClick={() => pick(k)}><Mail size={18} /><span className="med">{h.label}</span></button>)}</div></Dialog>;
  return (
    <Dialog title={fresh ? HOSTS[kind].label : first.name} onClose={onClose} busy={busy} onSubmit={save} foot={<><span className="grow muted small">{busy && 'Trying to connect…'}</span><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={!v.email || blocked || (fresh && !v.pass && kind !== 'other' && !ms) || (!v.send && !v.receive)}>{fresh ? ms ? 'Sign in with Microsoft' : 'Connect' : 'Save'}</Button></>}>
      <div className="col g16">{fresh && (blocked ? <div className="note-box warn"><div>Microsoft no longer lets other programs in with a password. Instead you sign in at Microsoft, and that has to be set up once for the company. {app.admin('setup') ? <Link href="/settings/integrations" className="link">Set it up in Connections</Link> : 'Ask an administrator to do this in Settings, Connections.'}</div></div> : <div className="note-box info">{HOSTS[kind].help}</div>)}
        <div className="fields"><Field label="Your name" hint="Shown to people you write to."><Input value={v.name} onChange={(name) => set({ name })} /></Field><Field label="Email address"><Input type="email" value={v.email} disabled={ms && !fresh} onChange={(email) => set({ email })} /></Field>{!ms && <Field label="Password" hint={!fresh ? 'Leave empty to keep it.' : undefined} full><Password value={v.pass} onChange={(pass) => set({ pass })} name="mailbox-password" /></Field>}</div>
        <div className="row g16"><Check checked={v.send} onChange={(send) => set({ send })}>Send</Check><Check checked={v.receive} onChange={(receive) => set({ receive })}>Receive</Check></div>
        {ms ? null : more ? <><Field label="User name" hint="Usually the email address."><Input value={v.user} placeholder={v.email} onChange={(user) => set({ user })} /></Field>{v.send && server('smtp', 'Sending server (SMTP)')}{v.receive && server('imap', 'Receiving server (IMAP)')}</> : <button className="link small" type="button" style={{ alignSelf: 'flex-start' }} onClick={() => setMore(true)}>Server details</button>}
        {app.admin('setup') && <><hr /><Check checked={v.shared} onChange={(shared) => set({ shared })}>The whole team may send from it<span className="muted" style={{ display: 'block' }}>For addresses such as info@ or support@. Writing from your phone? Put this address in BCC, and the email is filed here too.</span></Check>{v.shared && v.receive && <Field label="When an unknown person writes" hint={v.inbound !== 'match' && 'Emails from a website form with lines such as “Name: Jane Doe” and “Phone: 555 0100” fill in those fields by themselves.'}><Select value={v.inbound} onChange={(inbound) => set({ inbound })} options={[{ value: 'match', label: 'Only file email from people we know' }, { value: 'lead', label: 'Make a new lead' }, { value: 'case', label: 'Make a new support case' }]} /></Field>}</>}
        {!blocked && <p className="faint small">{ms ? 'Microsoft gives the CRM a key for this mailbox only. It is stored encrypted on this server, and you can take it back at any time in your Microsoft account.' : 'The password is stored encrypted on this server and only used to reach your mail provider.'}</p>}</div>
    </Dialog>
  );
}

/* ---------- keys and calendar ---------- */
export function Keys() {
  const app = useApp(), { data, error, refetch } = useGet<any[]>('/me/keys'), [link, setLink] = useState(''), [fresh, setFresh] = useState<any>(null), [key, setKey] = useState('');
  return (
    <Page title="Apps and calendar link" help="Connect other programs to your account.">
      <div className="col g16">
        <Card title="Your calendar in other apps"><p className="muted mb12">Add this address in Google Calendar, Outlook or Apple Calendar to see your meetings, calls and tasks there. It updates by itself.</p>{link ? <div className="col g8"><CopyField value={link} /><div><Button size="s" onClick={async () => { if (await ask({ title: 'Make a new address?', body: 'The old one stops working.', yes: 'Make a new one' })) attempt(async () => setLink((await api.post('/me/calendar-link', { renew: true })).url)); }}>Make a new address</Button></div></div> : <Act run={async () => setLink((await api.post('/me/calendar-link', {})).url)}>Show the address</Act>}</Card>
        <Card title="API keys" actions={<Button size="s" onClick={() => setFresh({ name: '', readonly: true, days: '365' })}>New key</Button>}><p className="muted mb12">For programs that read or write CRM data. A key can do what you can do. <a href="/api/openapi.json" target="_blank" rel="noopener">API description</a></p>{!data ? <Loading error={error} rows={2} /> : !data.length ? <Empty icon={<KeyRound size={22} />} title="No keys" /> : <div className="rows flush">{data.map((k) => <div key={k.id}><span className="grow"><span className="med">{k.name}</span> {k.readonly && <Tag>Read only</Tag>}<span className="muted small" style={{ display: 'block' }}>{k.prefix}… · {k.used_at ? `used ${app.fmt.ago(k.used_at)}` : 'never used'}{k.expires_at && ` · until ${app.fmt.date(k.expires_at)}`}</span></span><Button size="s" onClick={async () => { if (await ask({ title: `Delete the key “${k.name}”?`, body: 'Programs that use it stop working right away.', yes: 'Delete', danger: true })) attempt(async () => { await api.del(`/me/keys/${k.id}`); refetch(); }); }}>Delete</Button></div>)}</div>}</Card>
      </div>
      {fresh && <Confirm title="New API key" yes="Make key" onClose={() => setFresh(null)} run={async (password) => { if (!fresh.name.trim()) throw new Error('Give the key a name'); const r = await api.post('/me/keys', { name: fresh.name, readonly: fresh.readonly, days: fresh.days ? Number(fresh.days) : null, password }); setKey(r.key); refetch(); }}><Field label="What is it for?"><Input value={fresh.name} onChange={(name) => setFresh({ ...fresh, name })} placeholder="Website" /></Field><Field label="Valid for"><Select value={fresh.days} empty="No end date" onChange={(days) => setFresh({ ...fresh, days })} options={[{ value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: '1 year' }]} /></Field><Check checked={fresh.readonly} onChange={(readonly) => setFresh({ ...fresh, readonly })}>Only read, never change</Check></Confirm>}
      {key && <Dialog title="Your new key" onClose={() => setKey('')} foot={<Button kind="primary" onClick={() => setKey('')}>Done</Button>}><div className="col g12"><div className="note-box warn">Copy it now. It is not shown again.</div><CopyField value={key} /><p className="muted small">Send it with each request as <code>Authorization: Bearer …</code></p></div></Dialog>}
    </Page>
  );
}

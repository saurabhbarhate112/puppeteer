import { CalendarClock, ChevronDown, FileText, Paperclip, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { zonedToUtc } from '../../../shared/dates.ts';
import { api } from '../lib/api.ts';
import { touched, refresh, useApp, useGet, type MailRequest } from '../lib/app.tsx';
import { Editor } from '../ui/Editor.tsx';
import { Act, ask, Button, Check, DateInput, Dialog, fail, Field, Input, LinkBtn, Menu, Picker, Pop, Select, toast } from '../ui/kit.tsx';
import { FileInput } from './FieldInput.tsx';

/** A local date and time in some time zone → ISO. */
export const zoned = (local: string, tz: string) => (/Z$/.test(local) ? local : zonedToUtc(local.slice(0, 10), local.slice(11, 16), tz));
const split = (s: string) => s.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).map((x) => /<([^>]+)>/.exec(x)?.[1] ?? x);
/** Write one email. Mail merge fields and templates are filled in before you see them. */
export default function Compose({ req, onClose }: { req: MailRequest; onClose: () => void }) {
  const app = useApp(), sign = app.user.signature ? `<br><br>${app.user.signature}` : '', start = (req.body ?? '<p><br></p>') + (req.body?.includes(app.user.signature || '\0') ? '' : sign) + (req.quote ?? '');
  const [v, setV] = useState({ to: req.to ?? '', cc: req.cc ?? '', bcc: '', subject: req.subject ?? '', body: start, private: false, attachPdf: !!req.attachPdf, sendAt: req.sendAt ?? '' }), [files, setFiles] = useState<any[]>([]), [more, setMore] = useState(!!req.cc), [later, setLater] = useState(!!req.sendAt), [template, setTemplate] = useState<number | null>(null), [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [from, setFrom] = useState<string>('auto'), first = useRef(JSON.stringify(v));
  const { data: templates } = useGet<any[]>('/templates', { stale: 60000 }), { data: senders } = useGet<any[]>('/senders', { stale: 60000 });
  const m = req.module ? app.mod(req.module) : undefined, set = (x: Partial<typeof v>) => { setV((o) => ({ ...o, ...x })); setErrors({}); };
  const list = useMemo(() => (templates ?? []).filter((t) => !t.module || t.module === req.module), [templates]);
  useEffect(() => { if (req.templateName && templates) { const t = templates.find((x) => x.name === req.templateName); if (t) use(t); } }, [templates]);
  async function use(t: any) {
    try { const p = await api.post('/emails/preview', { module: req.module, recordId: req.recordId, templateId: t.id }); set({ subject: p.subject, body: p.body + (p.body.includes(app.user.signature || '\0') ? '' : sign) + (req.quote ?? ''), ...(!v.to && p.to ? { to: p.to } : {}) }); setTemplate(t.id); } catch (e) { fail(e); }
  }
  useEffect(() => { if (!req.to && req.recordId && !req.templateName) api.post('/emails/preview', { module: req.module, recordId: req.recordId }).then((p) => { if (p.to) setV((o) => (o.to ? o : { ...o, to: p.to })); if (p.optedOut) toast('This person unsubscribed from mailings. Only write if they expect to hear from you.'); }).catch(() => {}); }, []);
  const send = async () => {
    const e: Record<string, string> = {}, to = split(v.to);
    if (!to.length) e.to = 'Add at least one address';
    else if ([...to, ...split(v.cc), ...split(v.bcc)].some((x) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && !/^[^\s@]+@[^\s@]+$/.test(x))) e.to = 'One of the addresses is not complete';
    if (later && !v.sendAt) e.sendAt = 'Choose when to send it';
    if (later && v.sendAt && new Date(zoned(v.sendAt, app.fmt.opts.tz)).getTime() < Date.now()) e.sendAt = 'Choose a time in the future';
    if (Object.keys(e).length) return setErrors(e);
    if (!v.subject.trim() && !(await ask({ title: 'Send without a subject?', yes: 'Send anyway' }))) return;
    if (/\battach(ed|ment)/i.test(v.body.replace(/<blockquote[\s\S]*/i, '').replace(/<[^>]+>/g, ' ')) && !files.length && !v.attachPdf && !req.replyTo && !(await ask({ title: 'Send without an attachment?', body: 'Your message mentions one, but nothing is attached.', yes: 'Send anyway' }))) return;
    setBusy(true);
    try {
      await api.post('/emails', { module: req.module, recordId: req.recordId, to, cc: split(v.cc), bcc: split(v.bcc), subject: v.subject, body: v.body, templateId: template ?? undefined, ...(from !== 'auto' ? { accountId: from === 'org' ? null : Number(from) } : {}), fileIds: files.map((f) => f.id), sendAt: later ? zoned(v.sendAt, app.fmt.opts.tz) : undefined, replyTo: req.replyTo, private: v.private, attachPdf: v.attachPdf, markSent: req.markSent });
      toast(later ? `Email planned for ${app.fmt.dateTime(zoned(v.sendAt, app.fmt.opts.tz))}` : 'Email sent');
      touched(req.module, req.recordId); refresh('/emails'); onClose();
    } catch (x) { fail(x); setBusy(false); }
  };
  if (!app.can.email) return <Dialog title="Connect your email first" wide="s" onClose={onClose} foot={<><Button onClick={onClose}>Not now</Button><LinkBtn to="/settings/mailboxes" kind="primary">Connect mailbox</LinkBtn></>}><p className="muted">Hearth sends email through your own mail account, so replies reach you and nothing passes through anyone else. It takes about two minutes.</p>{v.to && <p className="mt12">For now you can <a href={`mailto:${v.to}`}>write from your usual mail program</a>.</p>}</Dialog>;
  return (
    <Dialog side wide="l" title={req.replyTo ? 'Reply' : 'New email'} onClose={onClose} busy={busy} guard={() => JSON.stringify(v) !== first.current && v.body !== start} onSubmit={send}
      foot={<><span className="grow row g8 wrap">{m?.features.lineItems && <Check checked={v.attachPdf} onChange={(attachPdf) => set({ attachPdf })}>Attach the PDF</Check>}<Check checked={v.private} onChange={(p) => set({ private: p })}>Only I can read it</Check></span><Button onClick={onClose}>Cancel</Button><Button icon={<CalendarClock size={15} />} className={later ? 'on' : ''} aria-pressed={later} onClick={() => setLater(!later)}>{later ? 'Send now instead' : 'Send later'}</Button><Button kind="primary" type="submit" busy={busy}>{later ? 'Schedule' : 'Send'}</Button></>}>
      <div className="col g12">
        {(senders?.length ?? 0) > 1 && <Field label="From"><Select value={from} onChange={setFrom} options={[{ value: 'auto', label: `${senders![0].name || senders![0].email} <${senders![0].email}>` }, ...senders!.slice(1).map((s) => ({ value: s.id === null ? 'org' : String(s.id), label: `${s.name || s.email} <${s.email}>` }))]} /></Field>}
        <Field label="To" error={errors.to}><Input value={v.to} onChange={(to) => set({ to })} type="text" inputMode="email" autoComplete="off" placeholder="name@company.com, another@company.com" suffix={!more ? <button type="button" className="link small" style={{ pointerEvents: 'auto' }} onClick={() => setMore(true)}>Cc / Bcc</button> : undefined} /></Field>
        {more && <div className="fields"><Field label="Cc"><Input value={v.cc} onChange={(cc) => set({ cc })} autoComplete="off" /></Field><Field label="Bcc"><Input value={v.bcc} onChange={(bcc) => set({ bcc })} autoComplete="off" /></Field></div>}
        <Field label="Subject"><Input value={v.subject} onChange={(subject) => set({ subject })} maxLength={500} /></Field>
        {later && <Field label="Send at" error={errors.sendAt} hint={`Your time zone: ${app.fmt.opts.tz}`}><DateInput time value={v.sendAt} onChange={(sendAt) => set({ sendAt })} /></Field>}
        <div className="row g6 wrap">
          <div style={{ width: 230 }}><Picker small value={template} placeholder="Use a template" options={list.map((t) => ({ value: t.id, label: t.name, group: t.folder, sub: t.subject }))} onChange={(id) => { const t = list.find((x) => x.id === id); if (t) use(t); }} /></div>
          {app.can.ai && req.recordId && <Write module={req.module!} id={req.recordId} put={(d) => set({ subject: v.subject || d.subject, body: d.body.trim().startsWith('<') ? d.body + sign + (req.quote ?? '') : d.body.split(/\n{2,}/).map((p: string) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('') + sign + (req.quote ?? '') })} />}
          {app.can.ai && <Menu align="start" label="Improve the text" button={(p) => <Button size="s" {...p} icon={<Sparkles size={14} />}>Improve<ChevronDown size={13} /></Button>} items={[['Make it shorter', 'shorter'], ['Make it friendlier', 'friendlier'], ['Make it more formal', 'formal'], ['Fix spelling and grammar', 'fix']].map(([label, how]) => ({ label, onClick: async () => { const cut = v.body.indexOf(sign || '\0'), own = cut > 0 ? v.body.slice(0, cut) : v.body, plain = own.replace(/<br>/g, '\n').replace(/<\/p>/g, '\n\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').trim(); if (!plain) return toast('Write something first', { bad: true }); toast('Working on it…'); const r = await api.post('/assistant/rewrite', { text: plain, how }); set({ body: r.text.split(/\n{2,}/).map((p: string) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`).join('') + (cut > 0 ? v.body.slice(cut) : '') }); } }))} />}
        </div>
        <Editor label="Message" value={v.body} onChange={(body) => set({ body })} minHeight={260} merge={req.recordId ? undefined : []} />
        {m && req.recordId && <p className="faint small row g4"><FileText size={13} />Saved on the timeline of {req.name || m.label.toLowerCase()}.</p>}
        <Field label={<span className="row g4"><Paperclip size={13} />Attachments</span>}><FileInput files={files} onChange={setFiles} /></Field>
      </div>
    </Dialog>
  );
}
function Write({ module, id, put }: { module: string; id: number; put: (d: { subject: string; body: string }) => void }) {
  const [goal, setGoal] = useState('');
  return <Pop width={340} label="Draft with AI" button={(p) => <Button size="s" {...p} icon={<Sparkles size={14} />}>Draft for me</Button>}>{(close) => <div style={{ padding: 12 }} className="col g12"><Field label="What should it say?" hint="It uses what you know about this record. Always read it before sending."><Input value={goal} onChange={setGoal} autoFocus placeholder="Ask for a call next week about the offer" maxLength={1000} /></Field><div className="row end"><Act kind="primary" size="s" run={async () => { put(await api.post('/assistant/email', { module, id, goal })); close(); }}>Write draft</Act></div></div>}</Pop>;
}

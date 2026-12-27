import { ChevronDown } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link } from 'wouter';
import { KEYS } from '../shell/Shell.tsx';
import { useApp } from '../lib/app.tsx';
import { Card, PageHead, SearchBox, useTitle } from '../ui/kit.tsx';

type A = { q: string; a: string; to?: string; go?: string; admin?: boolean };
const HELP: [string, A[]][] = [
  ['The first day', [
    { q: 'What is the difference between a lead, a contact, a company and a deal?', a: 'A lead is someone who might buy, and whom you do not know well yet. When they turn out to be serious you convert the lead: that makes a contact (the person), a company, and a deal (what they may buy, with an amount and a closing date). A deal moves through stages until it is won or lost.' },
    { q: 'How do I bring in my existing list?', a: 'Open Leads or Contacts, choose the arrow next to “New”, then Import. Drop your Excel or CSV file. The columns are matched for you; check them and start. You can undo an import afterwards.', to: '/m/contacts/import', go: 'Import contacts' },
    { q: 'How do I find something?', a: 'Press Ctrl K (or /) anywhere and type a name, email address, phone number or invoice number. It searches everything you may see.' },
    { q: 'How do I add a colleague?', a: 'Go to Settings, People, and choose “Add a person”. They get their own sign-in and see what their role allows.', to: '/settings/people', go: 'Open People', admin: true },
  ]],
  ['Every day', [
    { q: 'What should I do today?', a: 'Home shows one thing at a time: a task that is due, a deal that went quiet, a new lead or a late invoice. Call or write from the card, or choose Later to move it to another day. After a call, press how it went: the call is saved and, if needed, it comes back by itself. What comes next is on the right.', to: '/home', go: 'Go to Home' },
    { q: 'How do I change something quickly?', a: 'On a record, point at a field and click it: type and press Enter. In a list, do the same with the pencil in a cell. On the board, drag a deal to another stage.' },
    { q: 'How do I change many records at once?', a: 'Tick the boxes in a list. A bar appears where you can change a field, the owner or tags, send a mass email, add to a campaign, merge or delete.' },
    { q: 'How do I save a list with a filter?', a: 'Set the filter and the columns you like, then choose “Save as new view”. You can share it with the team.' },
    { q: 'I deleted something by mistake.', a: 'Open the recycle bin in Settings and restore it. Deleted records stay there for the number of days set by your administrator.', to: '/settings/bin', go: 'Open recycle bin' },
  ]],
  ['Email and calendar', [
    { q: 'How do I send and receive email from here?', a: 'Connect your mailbox in Settings, Email accounts. For Outlook you sign in at Microsoft. Gmail and most others need an “app password”; the CRM tells you where to make one. After that you can write from any record, and replies are filed with the right person by themselves.', to: '/settings/mailboxes', go: 'Connect a mailbox' },
    { q: 'How do I see when an email was opened?', a: 'Sent emails show “Opened” or “Clicked”. Treat opens as a hint: some mail programs hide them.' },
    { q: 'How can customers book a meeting by themselves?', a: 'Make a booking page in Settings and put its link in your signature or on your website. It only offers times that are free in your calendar.', to: '/settings/booking', go: 'Booking pages' },
    { q: 'How do I see my calendar on my phone?', a: 'Open the calendar, choose Options, then “Show it in my phone or Outlook”, and add the address there.', to: '/calendar', go: 'Open calendar' },
  ]],
  ['Selling', [
    { q: 'How do I make a quote or an invoice?', a: 'Open the deal and choose “Create quote”. Add products, send it as a PDF or as a link the customer can accept online. Turn it into an order or invoice with one click.' },
    { q: 'How do I record a payment?', a: 'Open the invoice and choose “Record payment”. Part payments are fine. The balance and status follow by themselves.' },
    { q: 'How is the forecast worked out?', a: 'It adds up deals by closing date. The stage of a deal says how sure it is. You can set the target per person.', to: '/forecast', go: 'Open forecast' },
  ]],
  ['Making it yours', [
    { q: 'How do I add a field?', a: 'Settings, Modules and fields, choose the module and “Add field”. Text, number, money, date, list, link to another record, formula, file and more. No programming needed.', to: '/settings/modules', go: 'Modules and fields', admin: true },
    { q: 'How do I change the stages of a deal?', a: 'Settings, Sales pipelines. You can rename, reorder, add and remove stages, or have several pipelines.', to: '/settings/pipelines', go: 'Pipelines', admin: true },
    { q: 'How do I make something happen by itself?', a: 'Settings, Workflows. Choose when it starts (for example “a lead is created”), who it is for, and what happens: send an email, create a task, change a field, tell a colleague.', to: '/settings/workflows', go: 'Workflows', admin: true },
    { q: 'How do I put a form on my website?', a: 'Settings, Web forms. Choose the fields, copy the code and paste it into your website. Entries arrive as leads.', to: '/settings/webforms', go: 'Web forms', admin: true },
    { q: 'My website already sends enquiries by email. Can they become leads?', a: 'Yes. Connect that mailbox in Settings, Email accounts, tick “The whole team may send from it”, and choose “Make a lead” for unknown people. Lines such as “Name: Jane Doe” fill the right fields by themselves.', to: '/settings/mailboxes', go: 'Email accounts', admin: true },
    { q: 'Our prices or opening hours are in many templates. Must I change them all?', a: 'Not if you make them an own value: Settings, Company, Your own values. Insert it in your templates with “Insert field”. Change it once, and every template follows.', to: '/settings/company', go: 'Company', admin: true },
  ]],
  ['Your data', [
    { q: 'Where is my data?', a: 'On the computer or server where Hearth runs, in one folder. Nothing is sent anywhere unless you connect a service such as your mail account.' },
    { q: 'Are there backups?', a: 'Yes, automatic ones, every day unless your administrator changed it. You can make one at any time, download it and restore it.', to: '/settings/backups', go: 'Backups', admin: true },
    { q: 'How do I get my data out?', a: 'Every list has an Export button, in Excel or CSV. To take everything at once, open Settings, Backups and choose “Download everything as spreadsheets”. A backup holds everything, files included.' },
  ]],
];
export default function Help() {
  const app = useApp(), [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null), admin = (['setup', 'users', 'customize', 'automation', 'data'] as const).some((k) => app.admin(k));
  useTitle('Help');
  const list = HELP.map(([t, l]) => [t, l.filter((x) => (admin || !x.admin) && (!q || `${x.q} ${x.a}`.toLowerCase().includes(q.toLowerCase())))] as const).filter(([, l]) => l.length);
  return (
    <div className="page narrow"><PageHead title="Help" sub="Short answers to common questions." /><div className="mb16"><SearchBox value={q} onChange={setQ} placeholder="What do you want to do?" delay={60} /></div>
      <div className="col g16">{list.map(([t, l]) => <Card key={t} title={t}><div className="rows flush">{l.map((x) => { const on = open === x.q || !!q; return <div key={x.q} style={{ display: 'block' }}><button className="row" style={{ width: '100%', textAlign: 'left' }} aria-expanded={on} onClick={() => setOpen(on ? null : x.q)}><span className="med grow">{x.q}</span><ChevronDown size={16} className="faint" style={{ transform: on ? 'rotate(180deg)' : undefined }} /></button>{on && <div className="mt8 muted" style={{ maxWidth: 640 }}>{x.a}{x.to && <> <Link href={x.to}>{x.go}</Link></>}</div>}</div>; })}</div></Card>)}
        {!list.length && <p className="muted">No answer for that. Try another word.</p>}
        <Card title="Keyboard shortcuts"><dl className="kv" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: '8px 24px' }}>{KEYS.map(([what, keys]) => <Fragment key={what}><dt>{what}</dt><dd className="muted">{keys}</dd></Fragment>)}</dl></Card></div>
    </div>
  );
}

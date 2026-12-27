/** Reads connected mailboxes over IMAP and files messages under the right records. */
import { ImapFlow } from 'imapflow';
import { simpleParser, type ParsedMail, type AddressObject } from 'mailparser';
import { db, json, now } from '../db/index.ts';
import { systemCtx, usersById } from '../core/access.ts';
import { saveBuffer } from '../core/files.ts';
import { notify } from '../core/notify.ts';
import { createRecord, load } from '../core/records.ts';
import { decrypt } from '../security/crypto.ts';
import { fieldsFromText } from './fields.ts';
import { accessToken, dropToken } from './microsoft.ts';
import { linkEmail, toText } from './send.ts';
import { signal, unsubscribe } from './track.ts';
import { escapeHtml } from '../core/merge.ts';

export interface Imap { host: string; port: number; secure: boolean; user: string; pass: string; /** Microsoft token instead of the password. */ access?: string }
type Mode = 'match' | 'lead' | 'case';

const client = (i: Imap) => new ImapFlow({ host: i.host, port: i.port, secure: i.secure, auth: i.access ? { user: i.user, accessToken: i.access } : { user: i.user, pass: i.pass }, logger: false, socketTimeout: 60000, greetingTimeout: 15000 } as any);
export async function testImap(i: Imap): Promise<void> { const c = client(i); c.on('error', () => {}); await c.connect(); await c.logout(); }

const addrs = (a?: AddressObject | AddressObject[]) => (a ? [a].flat().flatMap((x) => x.value).flatMap((v) => v.group ?? [v]).map((v) => ({ email: (v.address ?? '').toLowerCase(), name: v.name })) : []).filter((x) => x.email);

/** Store one message. Exported so the parsing rules can be tested without a mail server. */
export function ingest(account: { id: number; user_id: number | null; email: string; inbound: Mode }, mail: ParsedMail): 'stored' | 'duplicate' | 'ignored' {
  const id = mail.messageId ?? null;
  if (id && db.get('SELECT 1 FROM emails WHERE message_id = ?', [id])) return 'duplicate';
  const from = addrs(mail.from)[0];
  if (!from) return 'ignored';
  const to = addrs(mail.to), cc = addrs(mail.cc);
  const ours = new Set([account.email.toLowerCase(), ...db.all('SELECT email FROM email_accounts').map((x) => x.email.toLowerCase())]);
  // A colleague writing to a customer from their own mail program, with this mailbox in BCC or CC, sends rather than receives.
  const staff = db.get('SELECT id FROM users WHERE email = ? COLLATE NOCASE', [from.email]);
  const outgoing = ours.has(from.email) || (!!staff && [...to, ...cc].some((x) => !ours.has(x.email)));
  const refs = [mail.inReplyTo, ...[mail.references ?? []].flat()].filter(Boolean) as string[];
  const parent = refs.length ? db.get(`SELECT * FROM emails WHERE message_id IN (${refs.map(() => '?').join(',')}) ORDER BY id DESC LIMIT 1`, refs) : null;

  if (/^(mailer-daemon|postmaster)@/i.test(from.email)) {
    const body = (mail.text ?? '') + mail.attachments.map((a) => a.content.toString('utf8')).join('\n');
    const bounced = /<([^<>\s]+@[^<>\s]+)>/g;
    for (const m of body.matchAll(bounced)) { const e = db.get('SELECT id, user_id, to_addrs FROM emails WHERE message_id = ?', [`<${m[1]}>`]); if (e) { db.run("UPDATE emails SET status = 'bounced', error = 'The address rejected the message' WHERE id = ?", [e.id]); notify([e.user_id], 'email', `Email to ${e.to_addrs} bounced`); return 'stored'; } }
    return 'ignored';
  }
  const auto = String(mail.headers.get('auto-submitted') ?? 'no') !== 'no' || !!mail.headers.get('x-autoreply');
  const text = mail.text ?? toText(typeof mail.html === 'string' ? mail.html : '');
  if (!outgoing && !auto && /^\s*(please\s+)?unsubscribe\b/i.test(mail.subject ?? '') || (!outgoing && parent && /^\s*unsubscribe\s*[.!]?\s*($|\n)/i.test(text))) unsubscribe(from.email, 'Email reply');

  const others = (outgoing ? [...to, ...cc] : [from, ...to, ...cc]).map((x) => x.email).filter((e) => !ours.has(e));
  return db.tx(() => {
    const emailId = db.insert('emails', {
      direction: outgoing ? 'out' : 'in', account_id: account.id, user_id: (outgoing && staff?.id) || account.user_id, from_addr: from.email, to_addrs: to.map((x) => x.email).join(', '), cc: cc.map((x) => x.email).join(', '), subject: (mail.subject ?? '(no subject)').slice(0, 500),
      html: typeof mail.html === 'string' ? mail.html.slice(0, 1e6) : `<pre style="white-space:pre-wrap;font:inherit">${escapeHtml(text.slice(0, 2e5))}</pre>`, body_text: text.slice(0, 2e5), message_id: id, in_reply_to: mail.inReplyTo ?? null, thread: parent?.thread ?? id ?? null,
      status: outgoing ? 'sent' : 'received', at: (mail.date && mail.date.getTime() < Date.now() + 864e5 ? mail.date : new Date()).toISOString(), is_read: outgoing,
    });
    const parentLinks = parent ? db.all('SELECT record_id AS id, module FROM email_links WHERE email_id = ?', [parent.id]) : [];
    let links = linkEmail(emailId, others, parentLinks[0] as any);
    for (const l of parentLinks) { db.run('INSERT OR IGNORE INTO email_links (email_id, record_id, module) VALUES (?, ?, ?)', [emailId, l.id, l.module]); if (!links.some((x) => x.id === l.id)) links.push(l as any); }

    const target = account.inbound === 'case' ? 'cases' : 'leads', form = !outgoing && !parent && account.inbound !== 'match' ? fieldsFromText(systemCtx(account.user_id), target, text) : null;
    if (form?.email && form.email !== from.email) links = [...links, ...linkEmail(emailId, [form.email]).filter((l) => !links.some((x) => x.id === l.id))]; // written by a website on somebody's behalf
    if (!outgoing && (!auto || form) && account.inbound !== 'match') {
      const ctx = systemCtx(account.user_id, { source: 'email' });
      const [first, ...rest] = (form ? '' : from.name || from.email.split('@')[0]).split(/\s+/), sender = form?.email ?? from.email;
      if (account.inbound === 'case' && !links.some((l) => l.module === 'cases')) {
        const contact = links.find((l) => l.module === 'contacts');
        const c = createRecord(ctx, 'cases', { name: (mail.subject || 'Email enquiry').slice(0, 255), description: text.slice(0, 20000), origin: 'Email', contact_id: contact?.id ?? null, account_id: contact ? load('contacts', contact.id)?.account_id : null, ...form, email: sender }, { loose: true });
        links.push({ module: 'cases', id: c });
      } else if (account.inbound === 'lead' && !links.length && !staff) {
        const who = form ? { ...form, last_name: form.last_name ?? sender.split('@')[0] } : { first_name: rest.length ? first : null, last_name: rest.length ? rest.join(' ') : first, description: `${mail.subject ?? ''}\n\n${text.slice(0, 5000)}` };
        links.push({ module: 'leads', id: createRecord(ctx, 'leads', { source: form ? 'Website' : 'Email campaign', ...who, email: sender }, { loose: true }) });
      }
      for (const l of links) db.run('INSERT OR IGNORE INTO email_links (email_id, record_id, module) VALUES (?, ?, ?)', [emailId, l.id, l.module]);
    }
    if (!links.length) { db.run('DELETE FROM emails WHERE id = ?', [emailId]); return 'ignored'; }

    const fileIds = mail.attachments.filter((a) => !a.related && a.size < 20e6).slice(0, 20).map((a) => saveBuffer(a.content, a.filename ?? 'attachment', account.user_id));
    if (fileIds.length) db.run('UPDATE emails SET file_ids = ? WHERE id = ?', [JSON.stringify(fileIds), emailId]);
    if (!outgoing && (!auto || form)) {
      if (parent?.direction === 'out') signal(parent, 'reply');
      else {
        const l = links[0];
        const rec = load(l.module, l.id);
        if (rec) notify([rec.owner_id ?? account.user_id], 'email', `New email from ${from.name || from.email}: ${mail.subject ?? ''}`, { module: l.module, recordId: l.id });
      }
    }
    return 'stored';
  });
}

const busy = new Set<number>();
export async function syncAccount(id: number): Promise<{ stored: number }> {
  if (busy.has(id)) return { stored: 0 };
  busy.add(id);
  const a = db.get('SELECT * FROM email_accounts WHERE id = ?', [id]);
  let stored = 0;
  let c: ImapFlow | null = null;
  try {
    const cfg = json<Imap | null>(a?.imap ? decrypt(a.imap) : null, null);
    if (!a || !cfg?.host) return { stored: 0 };
    const state = json<Record<string, { validity: string; uid: number }>>(a.state, {});
    c = client(a.oauth ? { ...cfg, access: await accessToken(id) } : cfg);
    c.on('error', () => {});
    await c.connect();
    const boxes = await c.list();
    const sent = boxes.find((b) => b.specialUse === '\\Sent') ?? boxes.find((b) => /^(\[gmail\]\/)?sent( mail| items| messages)?$/i.test(b.path));
    for (const box of ['INBOX', sent?.path].filter(Boolean) as string[]) {
      const lock = await c.getMailboxLock(box);
      try {
        const mb = c.mailbox as any;
        const validity = String(mb.uidValidity);
        const st = state[box]?.validity === validity ? state[box] : { validity, uid: 0 };
        // First sync looks back 30 days; after that only new messages are fetched.
        const uids = ((await c.search(st.uid ? { uid: `${st.uid + 1}:*` } : { since: new Date(Date.now() - 30 * 864e5) }, { uid: true })) || []).filter((u) => u > st.uid).sort((x, y) => x - y).slice(0, 500);
        for (const uid of uids) {
          const m = await c.fetchOne(String(uid), { source: { maxLength: 25 * 1048576 } as any }, { uid: true });
          if (m && m.source) { try { if (ingest(a as any, await simpleParser(m.source)) === 'stored') stored++; } catch (e) { console.error('Could not read a message', (e as Error).message); } }
          st.uid = uid;
        }
        if (!st.uid) st.uid = Math.max(0, Number(mb.uidNext ?? 1) - 1);
        state[box] = st;
        db.run('UPDATE email_accounts SET state = ? WHERE id = ?', [JSON.stringify(state), id]);
      } finally { lock.release(); }
    }
    db.run('UPDATE email_accounts SET last_sync_at = ?, last_error = NULL WHERE id = ?', [now(), id]);
    return { stored };
  } catch (e: any) {
    if (e.authenticationFailed && a?.oauth) dropToken(id); // the next check starts with a new one
    const msg = e.authenticationFailed ? a?.oauth ? 'Microsoft refused access to this mailbox. If this stays, sign in again.' : 'The mail server rejected the user name or password' : e.message;
    db.run('UPDATE email_accounts SET last_error = ?, last_sync_at = ? WHERE id = ?', [String(msg).slice(0, 300), now(), id]);
    throw new Error(msg);
  } finally {
    busy.delete(id);
    if (c) try { await c.logout(); } catch { c.close(); }
  }
}
export async function syncAll(): Promise<void> {
  for (const a of db.all('SELECT id FROM email_accounts WHERE active = 1 AND imap IS NOT NULL')) await syncAccount(a.id).catch(() => {});
}
export { usersById };

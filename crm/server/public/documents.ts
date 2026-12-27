/** Quotes, orders and invoices shared by link – and how they look on screen. Also used by the portal. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { lineAmounts } from '../../shared/money.ts';
import { db, now } from '../db/index.ts';
import { getModule } from '../meta/service.ts';
import { systemCtx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { bad } from '../core/errors.ts';
import { notify } from '../core/notify.ts';
import { lineItems, load, updateRecord } from '../core/records.ts';
import { getSetting, org } from '../core/settings.ts';
import { touch } from '../automation/scoring.ts';
import { documentPdf } from '../features/pdf.ts';
import { cash, day, h, lines, message, page, type Safe } from './page.ts';
import { today } from '../../shared/dates.ts';

/** “Pay online” button address, if the company set one: supports {number}, {amount} and {currency}. */
const payUrl = (r: any) => {
  const u = getSetting<{ url?: string }>('payments')?.url;
  return u && r.balance > 0 ? u.replace(/\{?\{(number|amount|currency)\}\}?/g, (_, k) => encodeURIComponent(k === 'number' ? r.number : k === 'amount' ? Number(r.balance).toFixed(2) : r.currency)) : '';
};

export function documentView(module: string, r: any, x: { pdf: string; actions?: Safe | '' | null }): Safe {
  const m = getModule(module);
  const items = lineItems(r.id);
  const account = r.account_id ? load('accounts', r.account_id) : null, contact = r.contact_id ? load('contacts', r.contact_id) : null;
  const facts: [string, string][] = ([['Date', day(r.invoice_date ?? r.created_at)], [module === 'quotes' ? 'Valid until' : 'Due', day(r.valid_until ?? r.due_date)]] as [string, string][]).filter(([, v]) => v);
  const sums: [string, number][] = [['Subtotal', r.subtotal], ...(r.discount_total ? [['Discount', -r.discount_total] as [string, number]] : []), ...(r.tax_total ? [['Tax', r.tax_total] as [string, number]] : []), ...(r.shipping ? [['Shipping', r.shipping] as [string, number]] : []), ...(r.adjustment ? [['Adjustment', r.adjustment] as [string, number]] : [])];
  return h`<div class="card"><div class="row"><div class="grow"><h1>${m.label} ${r.number}</h1><p class="mute">${r.name}</p></div><span class="tag">${module === 'quotes' && r.status === 'Draft' ? 'Sent' : r.status}</span></div>
<p>${account?.name && h`<b>${account.name}</b><br>`}${contact?.name}</p><p class="mute">${facts.map(([k, v], i) => h`${i ? ' · ' : ''}${k}: ${v}`)}</p>
<div class="scroll"><table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>${items.map((l) => h`<tr><td>${l.product_name}${l.description && h`<br><span class="small mute">${lines(l.description)}</span>`}</td><td class="r">${l.quantity}</td><td class="r">${cash(l.unit_price, r.currency)}</td><td class="r">${cash(lineAmounts(l).total, r.currency)}</td></tr>`)}</tbody></table></div>
<table class="sum"><tbody>${sums.map(([k, v]) => h`<tr><td>${k}</td><td class="r">${cash(v, r.currency)}</td></tr>`)}<tr class="t"><td>Total</td><td class="r">${cash(r.total, r.currency)}</td></tr>${module === 'invoices' && h`<tr><td>Paid</td><td class="r">${cash(r.amount_paid, r.currency)}</td></tr><tr class="t"><td>Balance due</td><td class="r">${cash(r.balance, r.currency)}</td></tr>`}</tbody></table>
${module === 'invoices' && r.balance > 0 && org().footer && h`<h2>How to pay</h2><p>${lines(org().footer)}</p>`}${r.description && h`<p>${lines(r.description)}</p>`}${r.terms && h`<h2>Terms</h2><p class="small mute">${lines(r.terms)}</p>`}
<div class="row"><a class="btn alt" href="${x.pdf}">Download PDF</a>${payUrl(r) && h`<a class="btn" href="${payUrl(r)}">Pay online</a>`}</div></div>${x.actions ?? ''}`;
}
export const canDecide = (r: any) => ['Draft', 'Sent'].includes(r.status) && (!r.valid_until || r.valid_until >= today(org().timezone));
export const decisionForm = (action: string, error = ''): Safe => h`<form class="card" method="post" action="${action}"><h2>Your decision</h2>${error && h`<div class="alert" role="alert">${error}</div>`}<div class="f"><label for="by" class="req">Your full name</label><input id="by" name="by" required maxlength="120" autocomplete="name"><div class="small mute">Typing your name and choosing Accept works as your signature.</div></div><div class="f"><label for="comment">Comment</label><textarea id="comment" name="comment" maxlength="2000"></textarea></div><div class="row"><button name="decision" value="accept">Accept quote</button><button class="alt" name="decision" value="decline">Decline</button></div></form>`;

export function decideQuote(r: any, d: { decision: string; by: string; comment?: string; ip: string; token?: string }): void {
  if (!canDecide(r)) throw bad('This quote can no longer be accepted or declined.');
  const by = String(d.by ?? '').trim().slice(0, 120);
  if (by.length < 2) throw bad('Type your full name first.');
  const yes = d.decision === 'accept';
  const ctx = systemCtx(r.owner_id, { source: 'portal', ip: d.ip });
  db.tx(() => {
    updateRecord(ctx, 'quotes', r.id, { status: yes ? 'Accepted' : 'Declined' }, { transition: true });
    if (d.token) db.run('UPDATE public_links SET decision = ?, decided_at = ?, decided_by = ?, decided_ip = ? WHERE token = ?', [yes ? 'accepted' : 'declined', now(), by, d.ip, d.token]);
    db.insert('notes', { module: 'quotes', record_id: r.id, user_id: null, portal_author: by, internal: 0, body: `${yes ? 'Accepted' : 'Declined'} online.${d.comment?.trim() ? '\n' + String(d.comment).trim().slice(0, 2000) : ''}`, created_at: now() });
    audit(ctx, yes ? 'quote.accepted' : 'quote.declined', { module: 'quotes', recordId: r.id, name: r.name, details: { by, ip: d.ip } });
    notify([r.owner_id], 'form', `${by} ${yes ? 'accepted' : 'declined'} quote ${r.number}`, { body: d.comment, module: 'quotes', recordId: r.id });
  });
}
export async function sendPdf(reply: FastifyReply, module: string, id: number): Promise<FastifyReply> {
  const f = await documentPdf(module, id);
  return reply.type('application/pdf').header('content-disposition', `inline; filename="${f.name.replace(/[^\w .-]/g, '_')}"`).header('cache-control', 'no-store').send(f.data);
}

export default async function documents(app: FastifyInstance): Promise<void> {
  const find = (tok: string) => { const l = db.get('SELECT * FROM public_links WHERE token = ?', [tok]); const r = l && load(l.module, l.record_id); return l && r ? { l, r } : null; };
  const show = (req: FastifyRequest, reply: FastifyReply, l: any, r: any, error = '') => page(req, reply, { title: `${getModule(l.module).label} ${r.number}`, wide: true, body: documentView(l.module, r, { pdf: `/q/${l.token}/pdf`, actions: l.module !== 'quotes' ? '' : l.decision ? h`<div class="card"><p>${l.decided_by} ${l.decision} this quote on ${day(l.decided_at)}.</p></div>` : canDecide(r) ? decisionForm(`/q/${l.token}`, error) : '' }) });
  app.get('/q/:token', async (req: any, reply) => {
    const x = find(req.params.token);
    if (!x) return message(req, reply, 'Not found', 'This link is no longer valid. Please ask for a new one.', { status: 404 });
    const { l, r } = x;
    // Colleagues checking the link do not count as customer views.
    if (!req.ctx) {
      db.run('UPDATE public_links SET views = views + 1, viewed_at = ? WHERE token = ?', [now(), l.token]);
      if (!l.views) {
        notify([r.owner_id], 'email', `${getModule(l.module).label} ${r.number} was opened by the customer`, { module: l.module, recordId: r.id });
        if (r.contact_id && l.module === 'quotes') touch(systemCtx(r.owner_id), 'contacts', r.contact_id, 'quote_viewed');
      }
    }
    return show(req, reply, l, r);
  });
  app.get('/q/:token/pdf', async (req: any, reply) => { const x = find(req.params.token); return x ? sendPdf(reply, x.l.module, x.r.id) : message(req, reply, 'Not found', 'This link is no longer valid.', { status: 404 }); });
  app.post('/q/:token', async (req: any, reply) => {
    const x = find(req.params.token);
    if (!x || x.l.module !== 'quotes') return message(req, reply, 'Not found', 'This link is no longer valid.', { status: 404 });
    try { decideQuote(x.r, { decision: req.body?.decision, by: req.body?.by, comment: req.body?.comment, ip: req.ip, token: x.l.token }); } catch (e: any) { if (!e.status) throw e; return show(req, reply, x.l, x.r, e.message); }
    return reply.redirect(`/q/${x.l.token}`, 303);
  });
}

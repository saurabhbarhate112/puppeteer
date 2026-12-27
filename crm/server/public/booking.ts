/** Booking pages: visitors pick a free time in someone's calendar. */
import type { FastifyInstance } from 'fastify';
import { addDays, dateIn, today, weekday, zonedToUtc } from '../../shared/dates.ts';
import { db, json, now } from '../db/index.ts';
import { systemCtx, usersById } from '../core/access.ts';
import { AppError, bad } from '../core/errors.ts';
import { notify } from '../core/notify.ts';
import { createRecord, load, updateRecord } from '../core/records.ts';
import { org } from '../core/settings.ts';
import { isEmail } from '../core/values.ts';
import { hmac, safeEqual } from '../security/crypto.ts';
import { limited } from '../security/limits.ts';
import { h, message, moment, page } from './page.ts';

export type Hours = Record<string, [string, string][]>;
const pageBy = (slug: string) => {
  const p = db.get('SELECT b.*, u.name AS host, u.timezone FROM booking_pages b JOIN users u ON u.id = b.user_id AND u.active = 1 WHERE b.slug = ? AND b.active = 1', [String(slug).toLowerCase()]);
  return p ? { ...(p as any), hours: json<Hours>(p.hours, {}), tz: (p.timezone || org().timezone) as string } : null;
};

/** Free start times (UTC) between two dates in the host's calendar. */
export function freeSlots(p: any, from: string, days: number): string[] {
  const out: string[] = [];
  const first = today(p.tz), last = addDays(first, p.days_ahead);
  const start = from < first ? first : from;
  const busy = db.all("SELECT start_at, COALESCE(end_at, start_at) AS end_at FROM m_meetings WHERE owner_id = ? AND deleted_at IS NULL AND status <> 'Cancelled' AND end_at > ? AND start_at < ? UNION ALL SELECT start_at, strftime('%Y-%m-%dT%H:%M:%fZ', start_at, '+' || COALESCE(duration, 15) || ' minutes') FROM m_calls WHERE owner_id = ? AND deleted_at IS NULL AND status = 'Planned' AND start_at > ? AND start_at < ?",
    [p.user_id, zonedToUtc(addDays(start, -1), '00:00', p.tz), zonedToUtc(addDays(start, days + 1), '00:00', p.tz), p.user_id, zonedToUtc(addDays(start, -1), '00:00', p.tz), zonedToUtc(addDays(start, days + 1), '00:00', p.tz)]).map((b) => [Date.parse(b.start_at) - p.buffer * 6e4, Date.parse(b.end_at) + p.buffer * 6e4]);
  const earliest = Date.now() + p.notice_hours * 36e5;
  for (let i = 0; i < days; i++) {
    const d = addDays(start, i);
    if (d > last || org().holidays.includes(d)) continue;
    for (const [a, b] of p.hours[weekday(d)] ?? []) {
      const end = Date.parse(zonedToUtc(d, b, p.tz));
      for (let t = Date.parse(zonedToUtc(d, a, p.tz)); t + p.duration * 6e4 <= end; t += Math.max(15, p.duration) * 6e4) {
        if (t < earliest || busy.some(([x, y]) => t < y && t + p.duration * 6e4 > x)) continue;
        out.push(new Date(t).toISOString());
      }
    }
  }
  return out;
}
const cancelToken = (id: number) => `${id.toString(36)}.${hmac(`booking:${id}`).slice(0, 24)}`;

const CLIENT = (slug: string) => `(function(){
var slots=[],day="",slot="",$=function(i){return document.getElementById(i)};
var key=function(d){return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2)};
var btn=function(t,on,f){var b=document.createElement("button");b.type="button";b.className="pick";b.textContent=t;b.setAttribute("aria-pressed",on);b.onclick=f;return b};
function draw(){var by={};slots.forEach(function(s){var k=key(new Date(s));(by[k]=by[k]||[]).push(s)});var ks=Object.keys(by).sort();
$("days").replaceChildren();$("slots").replaceChildren();
if(!ks.length){$("hint").textContent="There are no free times at the moment. Please check back later.";return}
if(!by[day])day=ks[0];$("hint").textContent="Times are shown in your time zone ("+Intl.DateTimeFormat().resolvedOptions().timeZone+").";
ks.forEach(function(k){var p=k.split("-");$("days").append(btn(new Date(p[0],p[1]-1,p[2]).toLocaleDateString(undefined,{weekday:"short",day:"numeric",month:"short"}),k===day,function(){day=k;slot="";draw()}))});
by[day].forEach(function(s){$("slots").append(btn(new Date(s).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"}),s===slot,function(){slot=s;draw();$("form").hidden=false;$("chosen").textContent=new Date(s).toLocaleString(undefined,{weekday:"long",day:"numeric",month:"long",hour:"numeric",minute:"2-digit"});$("name").focus()}))})}
function load(){return fetch("/book/${slug}/slots").then(function(r){return r.json()}).then(function(j){slots=j.slots;draw()})}
load().catch(function(){$("hint").textContent="Could not load the calendar. Please refresh the page."});
$("form").onsubmit=function(e){e.preventDefault();var b=$("send");b.disabled=true;$("error").hidden=true;
fetch("/book/${slug}",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({slot:slot,name:$("name").value,email:$("email").value,phone:$("phone").value,note:$("note").value,website:$("w").value})}).then(function(r){return r.json().then(function(j){return{ok:r.ok,j:j}})}).then(function(r){if(r.ok){location.href=r.j.url}else{$("error").textContent=r.j.error;$("error").hidden=false;b.disabled=false;slot="";load()}}).catch(function(){$("error").textContent="Something went wrong. Please try again.";$("error").hidden=false;b.disabled=false})};
})()`;

export default async function booking(app: FastifyInstance): Promise<void> {
  app.get('/book/:slug', async (req: any, reply) => {
    const p = pageBy(req.params.slug);
    if (!p) return message(req, reply, 'Page not found', 'This booking page does not exist or has been switched off.', { status: 404 });
    return page(req, reply, {
      title: p.title, script: CLIENT(p.slug),
      body: h`<div class="card"><h1>${p.title}</h1><p class="mute">${p.duration} minutes with ${p.host}${p.location ? ` · ${p.location}` : ''}</p>${p.description && h`<p>${p.description}</p>`}<h2>Choose a time</h2><p class="small mute" id="hint" role="status">Loading free times…</p><div class="days" id="days"></div><div class="slots" id="slots"></div></div>
<form class="card" id="form" hidden><h2 id="chosen"></h2><div class="alert" id="error" role="alert" hidden></div><div class="f"><label for="name" class="req">Your name</label><input id="name" required maxlength="120" autocomplete="name"></div><div class="f"><label for="email" class="req">Email</label><input id="email" type="email" required maxlength="200" autocomplete="email"></div><div class="f"><label for="phone">Phone</label><input id="phone" type="tel" maxlength="40" autocomplete="tel"></div><div class="f"><label for="note">Anything we should know?</label><textarea id="note" maxlength="2000"></textarea></div><div class="hp" aria-hidden="true"><input id="w" tabindex="-1" autocomplete="off"></div><button id="send">Book this time</button></form>`,
    });
  });
  app.get('/book/:slug/slots', async (req: any, reply) => {
    const p = pageBy(req.params.slug);
    if (!p) return reply.code(404).send({ error: 'Not found' });
    return { slots: freeSlots(p, today(p.tz), p.days_ahead + 1).slice(0, 3000) };
  });
  app.post('/book/:slug', async (req: any, reply) => {
    const p = pageBy(req.params.slug);
    if (!p) return reply.code(404).send({ error: 'This booking page has been switched off.' });
    if (limited(`book:${req.ip}`, 10, 600)) return reply.code(429).send({ error: 'Too many bookings from this address. Try again later.' });
    const b = req.body ?? {};
    const name = String(b.name ?? '').trim().slice(0, 120), email = String(b.email ?? '').trim().toLowerCase();
    if (b.website) return { url: `/book/${p.slug}` };
    if (!name || !isEmail(email)) throw bad('Enter your name and a valid email address.');
    const slot = String(b.slot ?? '');
    if (!Number.isFinite(Date.parse(slot))) throw bad('Choose a time first.');
    const id = db.tx(() => {
      if (!freeSlots(p, dateIn(slot, p.tz), 1).includes(slot)) throw new AppError(409, 'Sorry, that time was just taken. Please choose another.');
      const ctx = systemCtx(p.user_id, { source: 'booking' });
      let who: any = null;
      for (const m of ['contacts', 'leads']) { const r = db.get(`SELECT id, name FROM m_${m} WHERE email = ? AND deleted_at IS NULL${m === 'leads' ? ' AND converted_at IS NULL' : ''} LIMIT 1`, [email]); if (r) { who = { module: m, id: r.id }; break; } }
      if (!who) { const parts = name.split(/\s+/); who = { module: 'leads', id: createRecord(ctx, 'leads', { first_name: parts.slice(0, -1).join(' ') || null, last_name: parts[parts.length - 1], email, phone: String(b.phone ?? '').slice(0, 40) || null, source: 'Online booking', owner_id: p.user_id }, { loose: true }) }; }
      const mid = createRecord(ctx, 'meetings', { name: `${p.title}: ${name}`, start_at: slot, end_at: new Date(Date.parse(slot) + p.duration * 6e4).toISOString(), location: p.location || null, attendees: email, related: who, contact_id: who.module === 'contacts' ? who.id : null, description: String(b.note ?? '').slice(0, 2000), owner_id: p.user_id, remind_at: Date.parse(slot) - 15 * 6e4 > Date.now() ? new Date(Date.parse(slot) - 15 * 6e4).toISOString() : null });
      notify([p.user_id], 'form', `${name} booked “${p.title}”`, { body: moment(slot), module: 'meetings', recordId: mid });
      return mid;
    });
    return { url: `/booked/${cancelToken(id)}` };
  });
  const booked = (tok: string) => {
    const [a, sig] = String(tok).split('.');
    const id = parseInt(a, 36);
    return Number.isSafeInteger(id) && sig && safeEqual(sig, hmac(`booking:${id}`).slice(0, 24)) ? load('meetings', id) : null;
  };
  app.get('/booked/:token', async (req: any, reply) => {
    const m = booked(req.params.token);
    if (!m) return message(req, reply, 'Booking not found', 'This link is no longer valid.', { status: 404 });
    if (m.status === 'Cancelled') return message(req, reply, 'Booking cancelled', 'This meeting has been cancelled.');
    const tz = usersById().get(m.owner_id)?.timezone || org().timezone;
    return page(req, reply, {
      title: 'You are booked', script: `var t=document.querySelector("time");if(t)t.textContent=new Date(t.dateTime).toLocaleString(undefined,{weekday:"long",day:"numeric",month:"long",hour:"numeric",minute:"2-digit",timeZoneName:"short"});`,
      body: h`<div class="card"><h1>You are booked</h1><p>${m.name.split(':')[0]} with ${usersById().get(m.owner_id)?.name}</p><p><time datetime="${m.start_at}">${moment(m.start_at)} (${tz})</time></p>${m.location && h`<p class="mute">${m.location}</p>`}<p class="small mute">Keep this page’s address if you may need to cancel.</p><form method="post" action="/booked/${req.params.token}/cancel"><button class="alt">Cancel this booking</button></form></div>`,
    });
  });
  app.post('/booked/:token/cancel', async (req: any, reply) => {
    const m = booked(req.params.token);
    if (!m) return message(req, reply, 'Booking not found', 'This link is no longer valid.', { status: 404 });
    if (m.start_at < now()) return message(req, reply, 'Too late to cancel', 'This meeting has already started.');
    if (m.status !== 'Cancelled') { updateRecord(systemCtx(m.owner_id, { source: 'booking' }), 'meetings', m.id, { status: 'Cancelled' }); notify([m.owner_id], 'form', `Cancelled: ${m.name}`, { module: 'meetings', recordId: m.id }); }
    return message(req, reply, 'Booking cancelled', 'We have let your host know.');
  });
}

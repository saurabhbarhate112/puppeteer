/** Web forms: hosted page, embeddable frame, spam protection, approval queue and automatic reply. */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { FieldDef } from '../../shared/types.ts';
import { db, json, now } from '../db/index.ts';
import { getField, getModule, hasModule } from '../meta/service.ts';
import { systemCtx, type Ctx } from '../core/access.ts';
import { audit } from '../core/audit.ts';
import { AppError, bad, notFound } from '../core/errors.ts';
import { saveStream } from '../core/files.ts';
import { notify } from '../core/notify.ts';
import { addTags, createRecord, load, updateRecord } from '../core/records.ts';
import { isEmail } from '../core/values.ts';
import { emailOf } from '../automation/actions.ts';
import { touch } from '../automation/scoring.ts';
import { fireEvent } from '../automation/workflows.ts';
import { canSend, queueEmail } from '../mail/send.ts';
import { hmac, safeEqual } from '../security/crypto.ts';
import { table } from '../meta/service.ts';
import { limited } from '../security/limits.ts';
import { h, message, page, raw, type Safe } from './page.ts';

export interface FormField { key: string; label?: string; help?: string; required?: boolean; hidden?: boolean; value?: any }
export interface FormSettings {
  title: string; intro: string; button: string; thanks: string; redirect: string; accent: string; ownerId: number | null; approval: boolean; replyTemplateId: number | null;
  notify: number[]; tags: string[]; onDuplicate: 'create' | 'update'; consent: string; campaignId: number | null; allowFile: boolean;
}
export const FORM_DEFAULTS: FormSettings = { title: '', intro: '', button: 'Send', thanks: 'Thank you. We will be in touch shortly.', redirect: '', accent: '', ownerId: null, approval: false, replyTemplateId: null, notify: [], tags: [], onDuplicate: 'create', consent: '', campaignId: null, allowFile: false };
export const FORM_TYPES = new Set(['text', 'textarea', 'email', 'phone', 'url', 'number', 'decimal', 'currency', 'percent', 'date', 'datetime', 'boolean', 'picklist', 'multipicklist']);

const formBy = (tok: string) => {
  const f = db.get('SELECT * FROM webforms WHERE token = ?', [tok]);
  return f && hasModule(f.module) ? { id: f.id as number, token: f.token as string, name: f.name as string, module: f.module as string, active: !!f.active, created_by: f.created_by as number, fields: json<FormField[]>(f.fields, []).filter((x) => getField(f.module, x.key)), settings: { ...FORM_DEFAULTS, ...json<Partial<FormSettings>>(f.settings, {}) } } : null;
};
type Form = NonNullable<ReturnType<typeof formBy>>;

const stamp = (tok: string) => { const t = Date.now().toString(36); return `${t}.${hmac(`form:${tok}:${t}`).slice(0, 20)}`; };
/** Milliseconds since the form was opened, or -1 when the stamp is missing or forged. */
function age(tok: string, s: string): number { const [t, sig] = String(s ?? '').split('.'); return t && sig && safeEqual(sig, hmac(`form:${tok}:${t}`).slice(0, 20)) ? Date.now() - parseInt(t, 36) : -1; }

function control(fd: FieldDef, f: FormField, v: any): Safe {
  const id = `f_${fd.key}`, name = fd.key, req = raw(f.required || fd.required ? 'required' : '');
  const opts = (fd.options.options ?? []).filter((o) => !o.inactive);
  switch (fd.type) {
    case 'textarea': return h`<textarea id="${id}" name="${name}" maxlength="20000" ${req}>${v ?? ''}</textarea>`;
    case 'boolean': return h`<label class="c"><input type="checkbox" id="${id}" name="${name}" value="true" ${raw(v === 'true' || v === true ? 'checked' : '')}>${f.label || fd.label}</label>`;
    case 'picklist': return h`<select id="${id}" name="${name}" ${req}><option value="">Choose…</option>${opts.map((o) => h`<option ${raw(v === o.value ? 'selected' : '')}>${o.value}</option>`)}</select>`;
    case 'multipicklist': return h`<div role="group" aria-label="${f.label || fd.label}">${opts.map((o) => h`<label class="c"><input type="checkbox" name="${name}" value="${o.value}" ${raw([v].flat().includes(o.value) ? 'checked' : '')}>${o.value}</label>`)}</div>`;
    default: {
      const type = { email: 'email', phone: 'tel', url: 'url', date: 'date', datetime: 'datetime-local', number: 'number', decimal: 'number', currency: 'number', percent: 'number' }[fd.type as string] ?? 'text';
      const auto = { email: 'email', phone: 'tel', mobile: 'tel', first_name: 'given-name', last_name: 'family-name', company: 'organization', title: 'organization-title', website: 'url', city: 'address-level2', country: 'country-name', zip: 'postal-code', street: 'street-address' }[fd.key] ?? 'on';
      return h`<input id="${id}" name="${name}" type="${type}" value="${v ?? ''}" autocomplete="${auto}" ${raw(type === 'number' ? 'step="any" inputmode="decimal"' : 'maxlength="500"')} ${req}>`;
    }
  }
}

function formBody(f: Form, values: any, errors: Record<string, string>, top: string, embed: boolean): Safe {
  const s = f.settings;
  return h`<div class="card"><h1>${s.title || f.name}</h1>${s.intro && h`<p class="mute">${s.intro}</p>`}${top && h`<div class="alert" role="alert">${top}</div>`}
<form method="post" action="/f/${f.token}${embed ? '?embed=1' : ''}" ${raw(s.allowFile ? 'enctype="multipart/form-data"' : '')}>
<input type="hidden" name="_t" value="${stamp(f.token)}"><div class="hp" aria-hidden="true"><label>Leave this empty<input name="_website" tabindex="-1" autocomplete="off"></label></div>
${f.fields.filter((x) => !x.hidden).map((x) => { const fd = getField(f.module, x.key)!; return h`<div class="f">${fd.type !== 'boolean' && h`<label for="f_${fd.key}" class="${x.required || fd.required ? 'req' : ''}">${x.label || fd.label}</label>`}${control(fd, x, values[x.key])}${x.help && h`<div class="small mute">${x.help}</div>`}${errors[x.key] && h`<div class="err">${errors[x.key]}</div>`}</div>`; })}
${s.allowFile && h`<div class="f"><label for="_file">Attach a file</label><input type="file" id="_file" name="_file"></div>`}
${s.consent && h`<div class="f"><label class="c"><input type="checkbox" name="_consent" value="yes" required>${s.consent}</label></div>`}
<button>${s.button || 'Send'}</button></form></div>`;
}

/** Turn a submission into a record. Also used when a queued entry is approved. */
export function acceptEntry(form: Form, data: any, fileId?: number | null): number {
  const s = form.settings;
  const ctx: Ctx = systemCtx(form.created_by, { source: 'webform' });
  return db.tx(() => {
    const m = getModule(form.module);
    const values: any = { ...data };
    if (s.ownerId) values.owner_id = s.ownerId;
    if (getField(form.module, 'source') && !values.source && getField(form.module, 'source')!.options.options?.some((o) => o.value === 'Web form')) values.source = 'Web form';
    if (getField(form.module, 'origin') && !values.origin) values.origin = 'Web form';
    let id = 0;
    if (s.onDuplicate === 'update' && values.email && getField(form.module, 'email')) id = Number(db.value(`SELECT id FROM ${table(form.module)} WHERE email = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1`, [String(values.email).trim().toLowerCase()]) ?? 0);
    if (id) { const { owner_id: _o, source: _s, ...rest } = values; updateRecord(ctx, form.module, id, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== '' && v !== null))); } else {
      if (form.module === 'cases' && values.email && !values.contact_id) { const c = db.get('SELECT id, account_id FROM m_contacts WHERE email = ? AND deleted_at IS NULL LIMIT 1', [String(values.email).trim().toLowerCase()]); if (c) { values.contact_id = c.id; values.account_id = c.account_id; } }
      id = createRecord(ctx, form.module, values, { tags: s.tags });
    }
    if (s.tags.length) addTags(form.module, id, s.tags);
    if (fileId) db.insert('attachments', { file_id: fileId, module: form.module, record_id: id, user_id: null, created_at: now() });
    if (s.consent) db.insert('consents', { record_id: id, module: form.module, purpose: s.consent.slice(0, 300), basis: 'Consent', status: 'Given', note: `Web form “${form.name}”`, at: now(), user_id: null });
    if (s.campaignId && ['leads', 'contacts'].includes(form.module)) db.run("INSERT INTO campaign_members (campaign_id, record_id, module, status, added_at) VALUES (?, ?, ?, 'Responded', ?) ON CONFLICT(campaign_id, record_id) DO UPDATE SET status = 'Responded'", [s.campaignId, id, form.module, now()]);
    if (m.features.person) touch(ctx, form.module, id, 'form_submitted');
    fireEvent(ctx, form.module, id, 'form');
    const rec = load(form.module, id)!;
    const email = emailOf(form.module, rec);
    if (s.replyTemplateId && email && canSend(rec.owner_id)) queueEmail({ module: form.module, recordId: id, rec, to: [email], templateId: s.replyTemplateId, userId: rec.owner_id });
    notify([rec.owner_id, ...s.notify], 'form', `New response to “${form.name}”: ${rec.name}`, { module: form.module, recordId: id });
    return id;
  });
}
export function decideEntry(ctx: Ctx, entryId: number, approve: boolean): number | null {
  const e = db.get('SELECT * FROM webform_entries WHERE id = ?', [entryId]);
  if (!e) throw notFound();
  if (e.status !== 'pending') throw bad('This response was already handled');
  const form = formBy(String(db.value('SELECT token FROM webforms WHERE id = ?', [e.form_id])));
  if (!form) throw notFound('That form no longer exists');
  return db.tx(() => {
    const { _file, ...data } = json<any>(e.data, {});
    const id = approve ? acceptEntry(form, data, _file) : null;
    db.run('UPDATE webform_entries SET status = ?, record_id = ? WHERE id = ?', [approve ? 'accepted' : 'rejected', id, entryId]);
    audit(ctx, approve ? 'form.accept' : 'form.reject', { name: form.name, recordId: id ?? undefined, module: form.module });
    return id;
  });
}

/** Url-encoded and multipart bodies end up in the same shape. */
export async function readForm(req: FastifyRequest, allowFile: boolean): Promise<{ data: Record<string, any>; fileId: number | null }> {
  if (!(req as any).isMultipart?.()) return { data: (req.body as any) ?? {}, fileId: null };
  const data: Record<string, any> = {};
  let fileId: number | null = null;
  for await (const p of (req as any).parts({ limits: { files: 1, fields: 200, fieldSize: 1024 * 1024 } })) {
    if (p.type === 'file') { if (p.filename && allowFile && !fileId) fileId = await saveStream(p.file, p.filename, null); else p.file.resume(); } else data[p.fieldname] = p.fieldname in data ? [data[p.fieldname], p.value].flat() : p.value;
  }
  return { data, fileId };
}

export default async function forms(app: FastifyInstance): Promise<void> {
  app.get('/f/:token', async (req: any, reply) => {
    const embed = req.query.embed === '1';
    const f = formBy(req.params.token);
    if (!f || !f.active) return message(req, reply, 'This form is closed', 'It is no longer accepting responses.', { status: 404, embed });
    db.run('UPDATE webforms SET visits = visits + 1 WHERE id = ?', [f.id]);
    const preset = Object.fromEntries(Object.entries(req.query as Record<string, string>).filter(([k]) => f.fields.some((x) => x.key === k && !x.hidden)));
    return page(req, reply, { title: f.settings.title || f.name, body: formBody(f, preset, {}, '', embed), embed, accent: f.settings.accent });
  });
  app.post('/f/:token', async (req: any, reply) => {
    const embed = req.query.embed === '1';
    const f = formBy(req.params.token);
    if (!f || !f.active) return message(req, reply, 'This form is closed', 'It is no longer accepting responses.', { status: 404, embed });
    if (limited(`form:${req.ip}`, 20, 600)) return message(req, reply, 'Please slow down', 'Too many responses from this address. Try again in a few minutes.', { status: 429, embed });
    const { data, fileId } = await readForm(req, f.settings.allowFile);
    const thanks = () => (f.settings.redirect && /^https?:\/\//i.test(f.settings.redirect)
      ? page(req, reply, { title: 'Thank you', body: h`<div class="card"><h1>Thank you</h1><p class="mute">${f.settings.thanks}</p><p><a href="${f.settings.redirect}" target="_top">Continue</a></p></div>`, embed, accent: f.settings.accent, script: `window.top.location.href=${JSON.stringify(f.settings.redirect).replace(/</g, '\\u003c')}` })
      : message(req, reply, 'Thank you', f.settings.thanks || FORM_DEFAULTS.thanks, { embed, accent: f.settings.accent }));
    const opened = age(f.token, data._t);
    // Bots fill the hidden box or answer instantly. They get the same page, and nothing is stored.
    if (data._website || opened < 0 || opened > 48 * 36e5) return data._website || opened < 0 ? thanks() : page(req, reply, { title: f.name, body: formBody(f, data, {}, 'This page was open for a long time. Please send it again.', embed), embed, accent: f.settings.accent });
    if (opened < 1200) return thanks();
    const values: any = {}, errors: Record<string, string> = {};
    for (const x of f.fields) {
      const fd = getField(f.module, x.key)!;
      let v = x.hidden ? x.value : data[x.key];
      if (fd.type === 'boolean') v = v === 'true' || v === true;
      if (fd.type === 'multipicklist') v = v ? [v].flat() : [];
      if (typeof v === 'string') v = v.trim();
      if (x.required && (v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length))) errors[x.key] = 'Please fill this in';
      if (fd.type === 'email' && v && !isEmail(v)) errors[x.key] = 'Enter a valid email address';
      if (v !== undefined && v !== '') values[x.key] = v;
    }
    if (f.settings.consent && data._consent !== 'yes') errors._consent = 'Please tick the box to continue';
    const again = (top: string, er: Record<string, string>) => page(req, reply, { title: f.name, body: formBody(f, data, er, top, embed), embed, accent: f.settings.accent, status: 422 });
    if (Object.keys(errors).length) return again(errors._consent ?? 'Please check the highlighted answers.', errors);
    try {
      db.tx(() => {
        const pending = f.settings.approval;
        const id = pending ? null : acceptEntry(f, values, fileId);
        db.insert('webform_entries', { form_id: f.id, at: now(), data: JSON.stringify({ ...values, ...(fileId ? { _file: fileId } : {}) }), status: pending ? 'pending' : 'accepted', record_id: id, referrer: String(req.headers.referer ?? '').slice(0, 300) || null, ip: req.ip });
        db.run('UPDATE webforms SET submissions = submissions + 1 WHERE id = ?', [f.id]);
        if (pending) notify([f.settings.ownerId ?? f.created_by, ...f.settings.notify], 'form', `“${f.name}” has a response waiting for approval`);
      });
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      return again(e.fields && Object.keys(e.fields).some((k) => f.fields.some((x) => x.key === k && !x.hidden)) ? 'Please check the highlighted answers.' : e.message, e.fields ?? {});
    }
    return thanks();
  });
  /** One line to paste into a website: adds the form in a frame that grows with its content. */
  app.get('/embed.js', async (_req, reply) => reply.type('application/javascript').header('cache-control', 'public, max-age=3600').header('cross-origin-resource-policy', 'cross-origin').send(`(function(){var s=document.currentScript,f=document.createElement("iframe"),b=new URL(s.src).origin;f.src=b+"/f/"+encodeURIComponent(s.dataset.form)+"?embed=1";f.style.cssText="width:100%;border:0;min-height:320px";f.title=s.dataset.title||"Form";s.parentNode.insertBefore(f,s);addEventListener("message",function(e){if(e.source===f.contentWindow&&e.data&&e.data.hearthHeight)f.style.height=Math.min(6000,e.data.hearthHeight)+"px"})})();`));
}

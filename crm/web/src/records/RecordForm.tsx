import { AlertTriangle, ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { addDays, addMonths, dateIn, timeIn } from '../../../shared/dates.ts';
import { matches } from '../../../shared/filter.ts';
import type { LineItem } from '../../../shared/money.ts';
import type { FieldDef, Layout, LayoutSection } from '../../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { touched, useApp, useToday, type App, type FormRequest } from '../lib/app.tsx';
import { ask, Button, cx, Dialog, fail, Field, Loading, Select, toast, useDebounced } from '../ui/kit.tsx';
import { FieldInput, TagPicker } from './FieldInput.tsx';
import { blankLine, LineItems } from './LineItems.tsx';

/** Which layout a person uses, and what the layout rules do for the current values. */
export function layoutFor(app: App, module: string, layoutId?: number | null): Layout | undefined {
  const all = app.layouts[module] ?? [];
  return all.find((l) => l.id === layoutId) ?? all.find((l) => l.profileIds.includes(app.user.profileId)) ?? all.find((l) => l.isDefault) ?? all[0];
}
export function applyRules(app: App, module: string, values: any): { hidden: Set<string>; required: Set<string>; locked: Set<string> } {
  const out = { hidden: new Set<string>(), required: new Set<string>(), locked: new Set<string>() };
  const rules = app.layoutRules[module] ?? [];
  // Fields that a rule shows stay hidden until that rule applies.
  for (const r of rules) for (const k of r.then.show ?? []) out.hidden.add(k);
  for (const r of rules) {
    if (!matches(r.when, (k) => (k === 'related' ? values.related?.id : k === 'tags' ? values.tags : values[k]), (k) => app.field(module, k), { tz: app.fmt.opts.tz, weekStart: app.org.weekStart, fiscalStart: app.org.fiscalStart, userId: app.user.id })) continue;
    for (const k of r.then.show ?? []) out.hidden.delete(k);
    for (const k of r.then.hide ?? []) out.hidden.add(k);
    for (const k of r.then.require ?? []) out.required.add(k);
    for (const k of r.then.readonly ?? []) out.locked.add(k);
  }
  return out;
}
const TOTALS = new Set(['subtotal', 'discount', 'discount_type', 'discount_total', 'tax_total', 'shipping', 'adjustment', 'total', 'amount_paid', 'balance']);
function defaults(app: App, module: string, today: string): Record<string, any> {
  const v: Record<string, any> = {}, m = app.mod(module)!;
  for (const f of m.fields) if (f.defaultValue !== null && f.defaultValue !== undefined && f.access !== 'readonly') v[f.key] = f.defaultValue === '{today}' ? today : f.defaultValue;
  v.owner_id = app.user.id;
  if (m.features.currency) v.currency = app.org.currency;
  const next = new Date(Math.ceil((Date.now() + 6e5) / 18e5) * 18e5).toISOString(), local = (iso: string) => `${dateIn(iso, app.fmt.opts.tz)}T${timeIn(iso, app.fmt.opts.tz)}`;
  if (module === 'deals') { const p = app.pipelines.find((x) => x.isDefault) ?? app.pipelines[0]; v.pipeline = p?.name; v.stage = p?.stages[0]?.name; v.close_date = addMonths(today, 1); }
  if (module === 'meetings') { v.start_at = local(next); v.end_at = local(new Date(Date.parse(next) + 18e5).toISOString()); }
  if (module === 'calls') v.start_at = local(next);
  if (module === 'tasks') v.due_date = today;
  if (module === 'invoices') { v.invoice_date = today; v.due_date = v.due_date ?? addDays(today, 14); }
  if (module === 'quotes') v.valid_until = v.valid_until ?? addDays(today, 30);
  if (module === 'purchase_orders') v.order_date = today;
  return v;
}
export default function RecordForm({ req, onClose }: { req: FormRequest; onClose: () => void }) {
  const app = useApp(), m = app.mod(req.module), [error, setError] = useState<unknown>(null), today = useToday();
  const [start, setStart] = useState<any>(() => (req.id || !m ? null : { ...defaults(app, req.module, today), ...req.values }));
  useEffect(() => { if (req.id) api.get(`/records/${req.module}/${req.id}?plain=1`).then(setStart, setError); }, [req.id]);
  if (!m) return null;
  if (!start) return <Dialog title={m.label} onClose={onClose} wide="l"><Loading error={error} /></Dialog>;
  return <Form req={req} start={start} onClose={onClose} />;
}
function Form({ req, start, onClose }: { req: FormRequest; start: any; onClose: () => void }) {
  const app = useApp(), [, go] = useLocation(), m = app.mod(req.module)!, isNew = !req.id;
  const [v, setV] = useState<Record<string, any>>(start), [refs, setRefs] = useState<Record<string, string>>({ ...(start._refs ?? {}), ...(req.values?._refs ?? {}) }), [tags, setTags] = useState<string[] | null>(null);
  const [items, setItems] = useState<LineItem[]>(() => start.line_items ?? req.lineItems ?? (m.features.lineItems ? [blankLine()] : [])), [itemsChanged, setItemsChanged] = useState(isNew && !!m.features.lineItems);
  const [errors, setErrors] = useState<Record<string, string>>({}), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), changed = useRef(new Set<string>());
  const [layoutId, setLayoutId] = useState<number | null>(start.layout_id ?? null), [open, setOpen] = useState<Record<string, boolean>>({}), box = useRef<HTMLDivElement>(null);
  const layouts = app.layouts[req.module] ?? [], layout = layoutFor(app, req.module, layoutId);
  const rules = useMemo(() => applyRules(app, req.module, v), [v, app]);
  const put = (x: Record<string, any>) => { for (const k of Object.keys(x)) changed.current.add(k); setV((w) => ({ ...w, ...x })); setDirty(true); };
  const set = (f: FieldDef, value: any, name?: string) => {
    const x: Record<string, any> = { [f.key]: value };
    if (f.type === 'lookup') setRefs((r) => ({ ...r, [f.key]: name ?? '' }));
    // A choice that depends on another list is cleared when it no longer fits.
    for (const g of m.fields) if (g.options.dependsOn === f.key && v[g.key] && g.options.dependency?.[value ?? ''] && !g.options.dependency[value ?? ''].includes(v[g.key])) x[g.key] = null;
    if (req.module === 'deals' && f.key === 'pipeline') { const p = app.pipelines.find((q) => q.name === value); if (p && !p.stages.some((s) => s.name === v.stage)) { x.stage = p.stages[0]?.name; x.probability = p.stages[0]?.probability; } }
    if (req.module === 'deals' && f.key === 'stage') { const s = app.pipelines.find((p) => p.name === v.pipeline)?.stages.find((q) => q.name === value); if (s) x.probability = s.probability; }
    if (req.module === 'meetings' && f.key === 'start_at' && value && v.start_at && v.end_at) { const d = new Date(v.end_at).getTime() - new Date(v.start_at).getTime(), e = new Date(new Date(value).getTime() + (d > 0 ? d : 18e5)); x.end_at = new Date(e.getTime() - e.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); }
    put(x); setErrors((e) => { const { [f.key]: _, ...r } = e; return r; });
    if (f.type === 'lookup' && value) fillFrom(f, value);
  };
  /** Choosing a contact brings its company; choosing a company brings its address. */
  const fillFrom = async (f: FieldDef, id: number) => {
    try {
      if (f.options.module === 'contacts' && app.field(req.module, 'account_id') && !v.account_id) { const c = await api.get(`/records/contacts/${id}?plain=1`); if (c.account_id) { setRefs((r) => ({ ...r, account_id: c._refs?.account_id })); setV((w) => { if (w.account_id) return w; changed.current.add('account_id'); return { ...w, account_id: c.account_id }; }); if (app.field(req.module, 'billing_street')) fillFrom(app.field(req.module, 'account_id')!, c.account_id); } }
      if (['accounts', 'vendors'].includes(f.options.module!) && app.field(req.module, 'billing_street')) { const a = await api.get(`/records/${f.options.module}/${id}?plain=1`); setV((w) => { const x: any = {}; for (const p of ['billing', 'shipping']) if (!['street', 'city', 'zip'].some((k) => w[`${p}_${k}`])) for (const k of ['street', 'city', 'state', 'zip', 'country']) { const y = a[`${p}_${k}`] ?? (p === 'shipping' ? a[`billing_${k}`] : null) ?? a[k]; if (y) { x[`${p}_${k}`] = y; changed.current.add(`${p}_${k}`); } } return { ...w, ...x }; }); }
    } catch { /* only a convenience */ }
  };
  const save = async (another = false) => {
    if (busy) return;
    const e: Record<string, string> = {};
    for (const s of layout?.sections ?? []) for (const lf of s.fields) { const f = app.field(req.module, lf.key); if (!f || rules.hidden.has(f.key) || f.access === 'readonly' || f.readonly) continue; const x = v[f.key]; if ((f.required || lf.required || rules.required.has(f.key)) && f.type !== 'boolean' && (f.type === 'related' ? !v.related : x === null || x === undefined || x === '' || (Array.isArray(x) && !x.length))) e[f.key] = `${f.label} is needed`; }
    if (Object.keys(e).length) return show(e, '');
    setBusy(true); setMessage('');
    const values: Record<string, any> = {};
    for (const f of m.fields) if (!f.readonly && f.access !== 'readonly' && (isNew ? v[f.key] !== undefined : changed.current.has(f.key))) values[f.key] = v[f.key];
    if (m.fields.some((f) => f.type === 'related') && (isNew ? v.related : changed.current.has('related'))) values.related = v.related;
    if (m.features.currency && (isNew || changed.current.has('currency'))) values.currency = v.currency;
    if (layoutId && layoutId !== start.layout_id) values.layout_id = layoutId;
    const lineItems = itemsChanged ? items.filter((l) => l.product_id || l.product_name?.trim() || l.description?.trim() || Number(l.unit_price)).map(({ total: _t, id: _i, ...l }) => l) : undefined;
    try {
      const r = isNew ? await api.post(`/records/${req.module}`, { values, lineItems, tags: tags ?? undefined }, { form: true }) : await api.patch(`/records/${req.module}/${req.id}`, { values, lineItems, tags: tags ?? undefined, ifModified: start.modified_at }, { form: true });
      const id = r.id ?? req.id;
      touched(req.module, id);
      req.onSaved?.(id, r.record);
      if (another) { toast(`${m.label} saved`); const keep: any = { ...defaults(app, req.module, dateIn(new Date(), app.fmt.opts.tz)), ...req.values }; setV(keep); setItems(m.features.lineItems ? [blankLine()] : []); setErrors({}); setDirty(false); setTags(null); setBusy(false); changed.current.clear(); box.current?.querySelector<HTMLElement>('input')?.focus(); return; }
      onClose();
      const activity = ['tasks', 'meetings', 'calls'].includes(req.module);
      if (isNew && !req.stay && !activity) go(`/m/${req.module}/${id}`);
      toast(isNew ? `${m.label} added` : 'Saved', isNew && activity && !req.stay ? { action: { label: 'Open', run: () => go(`/m/${req.module}/${id}`) } } : {});
    } catch (x) {
      setBusy(false);
      const a = x as ApiError;
      if (a.status === 409 && !isNew) { if (await ask({ title: 'Someone else changed this record', body: `${a.message}\n\nSave your version of the fields you edited anyway?`, yes: 'Save mine' })) { start.modified_at = undefined; return save(); } return; }
      if (a instanceof ApiError) show(a.fields, Object.keys(a.fields).some((k) => app.field(req.module, k)) ? '' : a.message); else fail(x);
    }
  };
  const show = (e: Record<string, string>, msg: string) => {
    setErrors(e); setMessage(msg);
    const sec = layout?.sections.filter((s) => s.fields.some((f) => e[f.key])).map((s) => [s.id, true]);
    if (sec?.length) setOpen((o) => ({ ...o, ...Object.fromEntries(sec) }));
    setTimeout(() => { const el = box.current?.querySelector<HTMLElement>('[aria-invalid=true], .note-box.bad'); el?.scrollIntoView({ block: 'center' }); el?.focus?.(); }, 30);
  };
  const placed = new Set(layout?.sections.flatMap((s) => s.fields.map((f) => f.key)) ?? []);
  const stray = Object.keys(errors).filter((k) => !placed.has(k) || rules.hidden.has(k));
  const money = m.features.currency && app.currencies.length > 1;
  const section = (s: LayoutSection, i: number) => {
    const fields = s.fields.map((lf) => ({ lf, f: app.field(req.module, lf.key)! })).filter(({ f }) => f && !rules.hidden.has(f.key) && !(m.features.lineItems && TOTALS.has(f.key)) && !(f.readonly && (isNew || f.type === 'autonumber')) && !['formula', 'rollup', 'autonumber'].includes(f.type));
    if (!fields.length) return null;
    const need = fields.some(({ lf, f }) => f.required || lf.required || rules.required.has(f.key));
    const isOpen = open[s.id] ?? (i === 0 || need || (!s.collapsed && !isNew) || fields.some(({ f }) => v[f.key] && !f.defaultValue) || fields.length <= 3);
    return (
      <section key={s.id} className="col g12">
        {(i > 0 || s.title) && <button type="button" className="row g6" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [s.id]: !isOpen })} style={{ padding: '4px 0' }}><h3>{s.title || 'Details'}</h3><ChevronDown size={15} className="faint" style={{ transform: isOpen ? undefined : 'rotate(-90deg)', transition: 'transform .12s' }} />{!isOpen && <span className="faint small clip">{fields.map(({ f }) => f.label).slice(0, 5).join(', ')}</span>}</button>}
        {isOpen && <div className={cx('fields', s.columns === 1 && 'one')}>
          {fields.map(({ lf, f }) => { const wide = ['textarea', 'subform', 'related'].includes(f.type), ro = f.readonly || f.access === 'readonly' || lf.readonly || rules.locked.has(f.key); return <Field key={f.key} full={wide && s.columns !== 1} label={f.label} required={f.required || lf.required || rules.required.has(f.key)} hint={f.help || undefined} error={errors[f.key]}><FieldInput f={f} values={v} refs={refs} disabled={ro} onChange={(x, n) => set(f, x, n)} /></Field>; })}
          {i === 0 && money && <Field label="Currency" hint={v.currency !== app.org.currency ? `1 ${v.currency} = ${app.fmt.num(app.currencies.find((c) => c.code === v.currency)?.rate ?? 1, 6)} ${app.org.currency}` : undefined}><Select value={v.currency} onChange={(currency) => put({ currency })} options={app.currencies.map((c) => ({ value: c.code, label: `${c.code} – ${c.name}` }))} /></Field>}
          {fields.some(({ f }) => f.key === 'shipping_street') && (v.billing_street || v.billing_city) && <div className="full"><button type="button" className="link small" onClick={() => put(Object.fromEntries(['street', 'city', 'state', 'zip', 'country'].map((k) => [`shipping_${k}`, v[`billing_${k}`]])))}>Use the billing address for shipping</button></div>}
        </div>}
      </section>
    );
  };
  return (
    <Dialog title={req.title ?? (isNew ? `New ${m.label.toLowerCase()}` : `Edit ${start.name ?? m.label.toLowerCase()}`)} wide={m.features.lineItems ? 'xl' : 'l'} busy={busy} onClose={onClose} guard={() => dirty} onSubmit={() => save()}
      head={layouts.length > 1 && <div style={{ width: 170 }}><Select small aria-label="Form layout" value={layout?.id} onChange={(x) => setLayoutId(Number(x))} options={layouts.map((l) => ({ value: String(l.id), label: l.name }))} /></div>}
      foot={<><span className="left faint small hide-s">{dirty ? 'Ctrl + Enter saves' : ''}</span><Button onClick={onClose}>Cancel</Button>{isNew && !req.onSaved && <Button disabled={busy} onClick={() => save(true)}>Save and add another</Button>}<Button type="submit" kind="primary" busy={busy}>Save</Button></>}>
      <div ref={box} className="col g20" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }}>
        {(message || stray.length > 0) && <div className="note-box bad" role="alert" tabIndex={-1}>{message}{stray.map((k) => <div key={k}>{errors[k]}</div>)}</div>}
        {isNew && <Similar module={req.module} values={v} />}
        {layout?.sections.slice(0, 1).map((s) => section(s, 0))}
        {m.features.lineItems && <section className="col g12"><h3>Products and services</h3><LineItems items={items} onChange={(l) => { setItems(l); setItemsChanged(true); setDirty(true); }} values={v} setValue={(k, x) => put({ [k]: x })} errors={errors.line_items} /></section>}
        {layout?.sections.slice(1).map((s, i) => section(s, i + 1))}
        {isNew && !['tasks', 'meetings', 'calls'].includes(req.module) && <Field label="Tags"><TagPicker value={tags ?? []} onChange={(t) => { setTags(t); setDirty(true); }} /></Field>}
      </div>
    </Dialog>
  );
}
/** “This may already be here”, while a new person or company is typed. */
function Similar({ module, values }: { module: string; values: any }) {
  const app = useApp(), key = JSON.stringify(['email', 'phone', 'mobile', 'website', 'first_name', 'last_name', 'name'].map((k) => values[k] ?? '')), d = useDebounced(key, 500), [hits, setHits] = useState<any[]>([]);
  const on = ['leads', 'contacts', 'accounts', 'vendors', 'products'].includes(module);
  useEffect(() => { if (!on || d === JSON.stringify(['', '', '', '', '', '', ''])) { setHits([]); return; } let live = true; api.post(`/records/${module}/similar`, { values }).then((r) => live && setHits(r)).catch(() => {}); return () => { live = false; }; }, [d]);
  if (!hits.length) return null;
  return <div className="note-box warn row top" role="status"><AlertTriangle size={16} className="warn" style={{ marginTop: 2 }} /><div className="grow"><div className="med">This may already be in your CRM</div>{hits.slice(0, 4).map((h) => <div key={h.id}><Link href={`/m/${h.module ?? module}/${h.id}`} target="_blank">{h.name}</Link> <span className="muted small">{[h.email, h.phone, h._refs?.account_id ?? h.company, h.owner && `with ${h.owner}`].filter(Boolean).join(' · ')}</span></div>)}</div><span className="sr">{app.mod(module)?.label}</span></div>;
}

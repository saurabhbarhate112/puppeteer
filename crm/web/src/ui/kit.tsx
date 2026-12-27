import { AlertCircle, Check as Tick, CheckCircle2, ChevronDown, Search, X } from 'lucide-react';
import { createContext, use, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type Ref, type RefObject, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'wouter';
import { ApiError } from '../lib/api.ts';
import { store } from '../lib/store.ts';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

/* ---------- buttons ---------- */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'danger' | 'ghost' | 'soft'; size?: 's' | 'l'; icon?: ReactNode; busy?: boolean; ref?: Ref<HTMLButtonElement> };
export function Button({ kind, size, icon, busy, className, children, type = 'button', disabled, ...p }: BtnProps) {
  return <button type={type} className={cx('btn', kind, size, !children && 'icon', className)} disabled={disabled || busy} aria-busy={busy || undefined} title={!children ? p['aria-label'] : undefined} {...p}>{busy ? <span className="spin s" /> : icon}{children}</button>;
}
/** A button that runs something and shows that it is working. Errors appear as a message. */
export function Act({ run, ...p }: Omit<BtnProps, 'onClick' | 'busy'> & { run: () => any }) {
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  return <Button {...p} busy={busy} onClick={async () => { setBusy(true); try { await run(); } catch (e) { fail(e); } finally { if (alive.current) setBusy(false); } }} />;
}
export const LinkBtn = ({ to, kind, size, icon, children, ...p }: { to: string; kind?: BtnProps['kind']; size?: 's' | 'l'; icon?: ReactNode; children?: ReactNode; 'aria-label'?: string; className?: string }) => <Link href={to} className={cx('btn', kind, size, !children && 'icon', p.className)} aria-label={p['aria-label']} title={!children ? p['aria-label'] : undefined}>{icon}{children}</Link>;

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} aria-label={o.title} title={o.title} onClick={() => onChange(o.value)}>{o.label}</button>)}</div>;
}
export function Tabs<T extends string>({ value, onChange, tabs, label = 'Sections', children }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode; count?: number }[]; label?: string; children?: ReactNode }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => <button key={t.value} type="button" role="tab" aria-selected={t.value === value} tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)} onKeyDown={(e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { const n = tabs[(i + d + tabs.length) % tabs.length]; onChange(n.value); (e.currentTarget.parentElement!.children[(i + d + tabs.length) % tabs.length] as HTMLElement).focus(); } }}>{t.label}{t.count !== undefined && <span className="count">{t.count}</span>}</button>)}
      {children}
    </div>
  );
}

/* ---------- form pieces ---------- */
interface FieldCtx { id: string; error?: string; hint?: string }
const FC = createContext<FieldCtx | null>(null);
export function Field({ label, required, hint, error, children, full, className }: { label?: ReactNode; required?: boolean; hint?: ReactNode; error?: string; children: ReactNode; full?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cx('field', full && 'full', className)}>
      {label && <label htmlFor={id} id={id + 'l'} onClick={() => { const el = document.getElementById(id); if (el && !(el as HTMLInputElement).labels) el.focus(); }}>{label}{required && <span className="req" aria-hidden>*</span>}</label>}
      <FC value={{ id, error, hint: hint ? id + 'h' : undefined }}>{children}</FC>
      {error ? <div className="err" id={id + 'e'} role="alert"><AlertCircle size={13} />{error}</div> : hint ? <div className="hint" id={id + 'h'}>{hint}</div> : null}
    </div>
  );
}
/** A helper control inside a field, which has its own name. */
export const Aside = ({ children }: { children: ReactNode }) => <FC value={null}>{children}</FC>;
/** For controls the browser cannot tie to a label by itself. */
export const useLabelled = (own?: string) => { const c = use(FC); return own || !c ? {} : { 'aria-labelledby': c.id + 'l' }; };
export function useFieldProps(id?: string) {
  const c = use(FC);
  return c ? { id: id ?? c.id, 'aria-invalid': c.error ? true : undefined, 'aria-describedby': c.error ? c.id + 'e' : c.hint } as const : { id } as const;
}
export function Input({ value, onChange, icon, suffix, small, className, ref, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & { value: any; onChange?: (v: string) => void; icon?: ReactNode; suffix?: ReactNode; small?: boolean; ref?: Ref<HTMLInputElement> }) {
  const f = useFieldProps(p.id);
  const box = <input {...f} {...p} ref={ref} className={cx('input', small && 's', className)} value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} />;
  return icon || suffix ? <div className={cx('affix', p.type === 'search' && 'grow')}>{icon}{box}{suffix && <span className="suf">{suffix}</span>}</div> : box;
}
export function DateInput({ time, ...p }: Parameters<typeof Input>[0] & { time?: boolean }) {
  return <Input {...p} type={time ? 'datetime-local' : 'date'} max={p.max ?? (time ? '9999-12-31T23:59' : '9999-12-31')} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* not supported here */ } }} />;
}
export function TextArea({ value, onChange, grow = true, className, ref, ...p }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> & { value: any; onChange?: (v: string) => void; grow?: boolean; ref?: RefObject<HTMLTextAreaElement | null> }) {
  const f = useFieldProps(p.id), own = useRef<HTMLTextAreaElement>(null), r = ref ?? own;
  useLayoutEffect(() => { const t = r.current; if (!t || !grow) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 420) + 'px'; }, [value, grow]);
  return <textarea {...f} {...p} ref={r} className={cx('area', className)} value={value ?? ''} onChange={(e) => onChange?.(e.target.value)} />;
}
export type Opt = { value: string; label: string; group?: string; disabled?: boolean };
export function Select({ value, onChange, options, empty, small, auto, className, ...p }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'> & { value: any; onChange: (v: string) => void; options: (Opt | string)[]; empty?: string; small?: boolean; auto?: boolean }) {
  const f = useFieldProps(p.id);
  const list = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o)) as Opt[];
  const v = String(value ?? ''), missing = v !== '' && !list.some((o) => o.value === v);
  const groups = [...new Set(list.map((o) => o.group))];
  const one = (o: Opt) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>;
  return (
    <select {...f} {...p} className={cx('select', small && 's', auto && 'auto', className)} value={v} onChange={(e) => onChange(e.target.value)}>
      {(empty !== undefined || v === '') && !list.some((o) => o.value === '') && <option value="" disabled={empty === undefined} hidden={empty === undefined}>{empty ?? 'Choose…'}</option>}
      {missing && <option value={v}>{v}</option>}
      {groups.length > 1 || groups[0] ? groups.map((g) => (g ? <optgroup key={g} label={g}>{list.filter((o) => o.group === g).map(one)}</optgroup> : list.filter((o) => !o.group).map(one))) : list.map(one)}
    </select>
  );
}
export function Check({ checked, onChange, children, some, ...p }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; some?: boolean; disabled?: boolean; 'aria-label'?: string; onShift?: boolean }) {
  const r = useRef<HTMLInputElement>(null);
  useEffect(() => { if (r.current) r.current.indeterminate = !!some && !checked; }, [some, checked]);
  return <label className="check"><input ref={r} type="checkbox" checked={checked} disabled={p.disabled} aria-label={p['aria-label']} onChange={(e) => onChange(e.target.checked)} />{children && <span>{children}</span>}</label>;
}
export function Radio<T extends string>({ value, onChange, options, name }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; help?: ReactNode }[]; name: string }) {
  return <div className="col" role="radiogroup" aria-label={name}>{options.map((o) => <label key={o.value} className="check"><input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} /><span><span className="med">{o.label}</span>{o.help && <span className="muted small" style={{ display: 'block' }}>{o.help}</span>}</span></label>)}</div>;
}
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <input type="checkbox" role="switch" className="switch" checked={checked} disabled={disabled} aria-label={label} onChange={(e) => onChange(e.target.checked)} />;
}
/** A setting: name and explanation on the left, control on the right. */
export const Setting = ({ title, help, children }: { title: ReactNode; help?: ReactNode; children: ReactNode }) => <div className="set-row"><div className="grow"><div className="med">{title}</div>{help && <p>{help}</p>}</div><div className="fit" style={{ maxWidth: '60%' }}>{children}</div></div>;
export function SearchBox({ value, onChange, placeholder, delay = 220, autoFocus, small, label }: { value: string; onChange: (v: string) => void; placeholder: string; delay?: number; autoFocus?: boolean; small?: boolean; label?: string }) {
  const [v, setV] = useState(value), t = useRef<any>(0), sent = useRef(value);
  useEffect(() => { if (value !== sent.current) { sent.current = value; setV(value); } }, [value]);
  const push = (x: string, now = false) => { setV(x); clearTimeout(t.current); const go = () => { sent.current = x; onChange(x); }; if (now) go(); else t.current = setTimeout(go, delay); };
  useEffect(() => () => clearTimeout(t.current), []);
  return <Input type="search" small={small} icon={<Search size={15} />} value={v} placeholder={placeholder} aria-label={label ?? placeholder} autoFocus={autoFocus} onChange={(x) => push(x)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); push(v, true); } if (e.key === 'Escape' && v) { e.preventDefault(); e.stopPropagation(); push('', true); } }} />;
}

/* ---------- little things ---------- */
export const Tag = ({ color, children, onRemove, dot }: { color?: string; children: ReactNode; onRemove?: () => void; dot?: boolean }) => <span className={cx('tag', `c-${color || 'gray'}`)}>{dot && <span className="dot" />}<span className="clip">{children}</span>{onRemove && <button type="button" aria-label="Remove" onClick={onRemove}><X size={12} /></button>}</span>;
const HUES = ['blue', 'teal', 'purple', 'amber', 'pink', 'green', 'orange', 'red'];
export function Avatar({ name, size, square }: { name: string; size?: 's' | 'l'; square?: boolean }) {
  const w = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return <span className={cx('av', size, square && 'sq', `c-${HUES[h % HUES.length]}`)} aria-hidden>{((w[0]?.[0] ?? '?') + (w.length > 1 ? w[w.length - 1][0] : w[0]?.[1] ?? '')).toUpperCase()}</span>;
}
export const Empty = ({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) => <div className="empty">{icon}<h3>{title}</h3>{children && <p>{children}</p>}{action && <div className="row">{action}</div>}</div>;
export const Skeleton = ({ rows = 5, h = 14, gap = 18 }: { rows?: number; h?: number; gap?: number }) => <div aria-hidden style={{ display: 'grid', gap, padding: 16 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ height: h, width: `${92 - ((i * 17) % 38)}%` }} />)}</div>;
export function Loading({ error, rows, retry }: { error?: unknown; rows?: number; retry?: () => void }) {
  if (error) return <Empty icon={<AlertCircle size={26} />} title={error instanceof ApiError && error.status === 404 ? 'Not found' : error instanceof ApiError && error.status === 403 ? 'No access' : 'This could not be loaded'} action={retry && <Button onClick={retry}>Try again</Button>}>{(error as Error).message}</Empty>;
  return <Skeleton rows={rows} />;
}
export const Card = ({ title, actions, children, className, flush }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) => <section className={cx('card', className)}>{(title || actions) && <div className="card-head"><h2 className="grow clip">{title}</h2>{actions}</div>}{flush ? children : <div className="card-body">{children}</div>}</section>;
export const PageHead = ({ title, sub, children, back }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; back?: ReactNode }) => <div className="page-head"><div className="grow">{back}<h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>{children}</div>;
export function useTitle(t: string) { useEffect(() => { document.title = t ? `${t} · Hearth` : 'Hearth CRM'; }, [t]); }
export const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`);
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export function CopyField({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [ok, setOk] = useState(false);
  return <div className="row"><input className="input" readOnly value={value} aria-label={label} onFocus={(e) => e.target.select()} /><Button icon={ok ? <Tick size={15} /> : undefined} onClick={async () => { try { await navigator.clipboard.writeText(value); } catch { const t = document.createElement('textarea'); t.value = value; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); } setOk(true); setTimeout(() => setOk(false), 1600); }}>{ok ? 'Copied' : 'Copy'}</Button></div>;
}
export function useDebounced<T>(v: T, ms = 250): T { const [d, set] = useState(v); useEffect(() => { const t = setTimeout(() => set(v), ms); return () => clearTimeout(t); }, [v, ms]); return d; }

/* ---------- messages ---------- */
interface Toast { id: number; text: string; bad?: boolean; action?: { label: string; run: () => any } }
const toasts = store<Toast[]>([]);
let tid = 0;
export function toast(text: string, o: { bad?: boolean; action?: Toast['action'] } = {}) {
  const id = ++tid;
  toasts.set((l) => [...l.slice(-3), { id, text, ...o }]);
  setTimeout(() => toasts.set((l) => l.filter((t) => t.id !== id)), o.action || o.bad ? 8000 : 3600);
}
export const fail = (e: unknown) => { if ((e as any)?.name !== 'AbortError') toast(e instanceof Error ? [e.message, ...Object.values((e as ApiError).fields ?? {}).filter((m) => m !== e.message && !e.message.includes(m))].slice(0, 3).join(' · ') : 'Something went wrong', { bad: true }); };
/** Run something; show a message if it fails. */
export const attempt = async (fn: () => any, ok?: string): Promise<boolean> => { try { await fn(); if (ok) toast(ok); return true; } catch (e) { fail(e); return false; } };
export function Toasts() {
  const list = toasts.use(), r = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = r.current as any; if (!el?.showPopover) return; try { if (el.matches(':popover-open')) el.hidePopover(); if (list.length) el.showPopover(); } catch { /* old browser */ } }, [list]);
  return <div className="toasts" ref={r} popover="manual" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={cx('toast', t.bad && 'bad')}>{t.bad ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}<span className="grow">{t.text}</span>{t.action && <button className="link" onClick={() => { toasts.set((l) => l.filter((x) => x.id !== t.id)); attempt(t.action!.run); }}>{t.action.label}</button>}<button className="x" aria-label="Dismiss" onClick={() => toasts.set((l) => l.filter((x) => x.id !== t.id))}><X size={15} /></button></div>)}</div>;
}

/* ---------- dialogs ---------- */
const Layer = createContext<HTMLElement | null>(null);
export function Dialog({ title, onClose, children, foot, wide, side, busy, label, onSubmit, head, guard }: { title?: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: 's' | 'm' | 'l' | 'xl'; side?: boolean; busy?: boolean; label?: string; onSubmit?: () => void; head?: ReactNode; guard?: () => boolean }) {
  const [el, setEl] = useState<HTMLDialogElement | null>(null), close = useRef(onClose), g = useRef(guard);
  close.current = onClose; g.current = guard;
  const leave = useCallback(async () => { if (g.current?.() && !(await ask({ title: 'Leave without saving?', body: 'What you typed here will be lost.', yes: 'Leave', no: 'Keep editing', danger: true }))) return; close.current(); }, []);
  useEffect(() => {
    if (!el) return;
    const was = document.activeElement as HTMLElement | null;
    if (!el.open) el.showModal();
    const first = el.querySelector<HTMLElement>('[autofocus], .dlg-body input:not([type=hidden], [type=checkbox], [type=file], [readonly]), .dlg-body select, .dlg-body textarea, .dlg-body .fake-input');
    first?.focus({ preventScroll: true });
    return () => { was?.focus?.({ preventScroll: true }); };
  }, [el]);
  const body = <>{(title || head) && <div className="dlg-head">{title && <h2>{title}</h2>}{head}<Button kind="ghost" size="s" aria-label="Close" icon={<X size={17} />} onClick={leave} /></div>}<div className="dlg-body">{children}</div>{foot && <div className="dlg-foot">{foot}</div>}</>;
  return createPortal(
    <dialog ref={setEl} className={cx(wide, side && 'side')} aria-label={label ?? (typeof title === 'string' ? title : undefined)} aria-busy={busy} onCancel={(e) => { e.preventDefault(); if (e.target === e.currentTarget) leave(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); leave(); } }} onMouseDown={(e) => { if (e.target === e.currentTarget) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) leave(); } }}>
      <Layer value={el}>{el && (onSubmit ? <form noValidate style={{ display: 'contents' }} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!busy) onSubmit(); }}>{body}</form> : body)}</Layer>
    </dialog>, document.body);
}
interface Ask { title: string; body?: ReactNode; yes?: string; no?: string; danger?: boolean; input?: { label: string; value?: string; required?: boolean; type?: string; placeholder?: string; area?: boolean; match?: string } }
const asking = store<(Ask & { done: (v: any) => void }) | null>(null);
/** A question with a yes/no answer, or one line of text. Resolves to false/null when cancelled. */
export function ask(a: Ask & { input: NonNullable<Ask['input']> }): Promise<string | null>;
export function ask(a: Ask): Promise<boolean>;
export function ask(a: Ask): Promise<any> { return new Promise((done) => asking.set({ ...a, done })); }
export function Asker() {
  const a = asking.use();
  return a ? <AskBox key={a.title} a={a} /> : null;
}
function AskBox({ a }: { a: Ask & { done: (v: any) => void } }) {
  const [v, setV] = useState(a.input?.value ?? '');
  const end = (x: any) => { asking.set(null); a.done(x); };
  const ok = !a.input || ((!a.input.required || v.trim()) && (!a.input.match || v === a.input.match));
  return <Dialog title={a.title} wide="s" onClose={() => end(a.input ? null : false)} onSubmit={() => ok && end(a.input ? v : true)} foot={<><Button onClick={() => end(a.input ? null : false)}>{a.no ?? 'Cancel'}</Button><Button type="submit" kind={a.danger ? 'danger' : 'primary'} disabled={!ok} autoFocus={!a.input}>{a.yes ?? 'OK'}</Button></>}>
    {a.body && <div className="muted pre" style={{ marginBottom: a.input ? 14 : 0 }}>{a.body}</div>}
    {a.input && <Field label={a.input.label}>{a.input.area ? <TextArea value={v} onChange={setV} autoFocus rows={3} placeholder={a.input.placeholder} /> : <Input value={v} onChange={setV} autoFocus type={a.input.type ?? 'text'} placeholder={a.input.placeholder} autoComplete={a.input.type === 'password' ? 'current-password' : 'off'} />}</Field>}
  </Dialog>;
}

/* ---------- menus and popovers ---------- */
export function Popover({ anchor, onClose, children, className, align = 'start', width, label, role = 'dialog' }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode; className?: string; align?: 'start' | 'end'; width?: number | 'anchor'; label?: string; role?: string }) {
  const layer = use(Layer), [el, setEl] = useState<HTMLDivElement | null>(null), [pos, setPos] = useState<any>({ opacity: 0 }); // not “hidden”: hidden things cannot take the focus
  const close = useRef(onClose); close.current = onClose;
  useLayoutEffect(() => {
    if (!anchor || !el) return;
    const place = () => {
      const a = anchor.getBoundingClientRect(), w = width === 'anchor' ? Math.max(a.width, 200) : el.offsetWidth, h = el.scrollHeight + 2, vw = innerWidth, vh = innerHeight;
      const below = vh - a.bottom - 12, above = a.top - 12, up = h > below && above > below;
      const left = Math.min(Math.max(8, align === 'end' ? a.right - w : a.left), Math.max(8, vw - w - 8));
      // A dialog that is animating or transformed becomes the frame for fixed children, so measure against it.
      const o = layer && el.offsetParent === layer ? layer.getBoundingClientRect() : { left: 0, top: 0 };
      setPos({ left: left - o.left, top: (up ? Math.max(8, a.top - 4 - Math.min(h, above)) : a.bottom + 4) - o.top, maxHeight: Math.max(120, up ? above : below), ...(width ? { width: width === 'anchor' ? w : width } : {}) });
    };
    place();
    const ro = new ResizeObserver(place); ro.observe(el);
    addEventListener('resize', place); addEventListener('scroll', place, true);
    return () => { ro.disconnect(); removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [anchor, el, align, width, layer]);
  useEffect(() => {
    const down = (e: MouseEvent) => { const t = e.target as Node; if (el && !el.contains(t) && !anchor?.contains(t) && !(t as HTMLElement).closest?.('.pop')) close.current(); };
    document.addEventListener('mousedown', down, true);
    return () => document.removeEventListener('mousedown', down, true);
  }, [el, anchor]);
  return createPortal(<div ref={setEl} className={cx('pop', className)} style={pos} role={role} aria-label={label} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); anchor?.focus(); } }}>{children}</div>, layer ?? document.body);
}
/** A button that opens a floating panel. */
export function Pop({ button, children, align, width, label, className }: { button: (p: { onClick: () => void; ref: (e: any) => void; 'aria-expanded': boolean; 'aria-haspopup': 'dialog' | 'menu' }) => ReactNode; children: (close: () => void) => ReactNode; align?: 'start' | 'end'; width?: number | 'anchor'; label?: string; className?: string }) {
  const [open, setOpen] = useState(false), [a, setA] = useState<HTMLElement | null>(null);
  return <>{button({ onClick: () => setOpen((o) => !o), ref: setA, 'aria-expanded': open, 'aria-haspopup': 'dialog' })}{open && <Popover anchor={a} align={align} width={width} label={label} className={className} onClose={() => setOpen(false)}>{children(() => setOpen(false))}</Popover>}</>;
}
export interface MenuItem { label?: ReactNode; icon?: ReactNode; onClick?: () => any; to?: string; href?: string; danger?: boolean; disabled?: boolean; hint?: ReactNode; on?: boolean; head?: string; sep?: boolean; hidden?: boolean }
export function Menu({ items, button, align = 'end', label }: { items: (MenuItem | false | null | undefined)[]; button: Parameters<typeof Pop>[0]['button']; align?: 'start' | 'end'; label?: string }) {
  return <Pop button={(p) => button({ ...p, 'aria-haspopup': 'menu' })} align={align} label={label}>{(close) => <MenuList items={items} close={close} />}</Pop>;
}
export function MenuList({ items, close }: { items: (MenuItem | false | null | undefined)[]; close: () => void }) {
  const r = useRef<HTMLDivElement>(null);
  useEffect(() => { r.current?.querySelector<HTMLElement>('.item:not(:disabled)')?.focus({ preventScroll: true }); }, []);
  const move = (e: React.KeyboardEvent) => {
    const all = [...r.current!.querySelectorAll<HTMLElement>('.item:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLElement);
    const n = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
    if (n !== null) { e.preventDefault(); all[(n + all.length) % all.length]?.focus(); }
  };
  return (
    <div className="menu" role="menu" ref={r} onKeyDown={move}>
      {items.filter((i): i is MenuItem => !!i && !i.hidden).map((i, k) => {
        if (i.sep) return <div key={k} className="sep" role="separator" />;
        if (i.head) return <div key={k} className="head">{i.head}</div>;
        const inner = <>{i.icon}<span className="grow clip">{i.label}</span>{i.on && <Tick size={15} />}{i.hint && <span className="hint">{i.hint}</span>}</>;
        const cls = cx('item', i.danger && 'red');
        if (i.to) return <Link key={k} href={i.to} className={cls} role="menuitem" onClick={() => { close(); i.onClick?.(); }}>{inner}</Link>;
        if (i.href) return <a key={k} href={i.href} className={cls} role="menuitem" target="_blank" rel="noreferrer" onClick={close}>{inner}</a>;
        return <button key={k} type="button" className={cls} role={i.on === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={i.on} disabled={i.disabled} onClick={() => { close(); attempt(() => i.onClick?.()); }}>{inner}</button>;
      })}
    </div>
  );
}

/* ---------- pick from a list ---------- */
export interface Choice { value: any; label: string; sub?: string; color?: string; group?: string; person?: boolean }
/** One or many choices from a searchable list. `load` fetches choices from the server while typing. */
export function Picker({ value, onChange, options, load, many, placeholder = 'Choose…', clearable, labels, onCreate, createLabel, small, disabled, label, foot, autoOpen, onDone }: { value: any; onChange: (v: any, picked?: Choice) => void; options?: Choice[]; load?: (q: string) => Promise<Choice[]>; many?: boolean; placeholder?: string; clearable?: boolean; labels?: Record<string, string>; onCreate?: (q: string) => void; createLabel?: (q: string) => string; small?: boolean; disabled?: boolean; label?: string; foot?: ReactNode; autoOpen?: boolean; onDone?: () => void }) {
  const f = useFieldProps(), named = useLabelled(label);
  const [open, setOpen] = useState(!!autoOpen), [a, setA] = useState<HTMLElement | null>(null), known = useRef(new Map<string, string>());
  const list: any[] = many ? (Array.isArray(value) ? value : value === null || value === undefined || value === '' ? [] : [value]) : [];
  const name = (v: any) => options?.find((o) => String(o.value) === String(v))?.label ?? labels?.[String(v)] ?? known.current.get(String(v)) ?? String(v);
  const color = (v: any) => options?.find((o) => String(o.value) === String(v))?.color;
  const has = many ? list.length > 0 : value !== null && value !== undefined && value !== '';
  const shut = () => { setOpen(false); onDone?.(); };
  return (
    <>
      <div {...f} {...named} ref={setA} role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-disabled={disabled} aria-label={label} tabIndex={disabled ? -1 : 0} className={cx('fake-input', many && 'multi')} style={{ cursor: disabled ? 'not-allowed' : 'pointer', ...(small && !many ? { height: 28, fontSize: 13 } : {}), ...(disabled ? { background: 'var(--surface-2)' } : {}) }}
        onClick={() => !disabled && setOpen(true)} onKeyDown={(e) => { if (disabled || e.target !== e.currentTarget) return; if (['Enter', ' ', 'ArrowDown'].includes(e.key)) { e.preventDefault(); setOpen(true); } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) setOpen(true); else if (e.key === 'Backspace' && clearable && !many) onChange(null); }}>
        {!has && <span className="faint grow clip">{placeholder}</span>}
        {many ? list.map((v) => <Tag key={String(v)} color={color(v)} onRemove={disabled ? undefined : () => onChange(list.filter((x) => x !== v))}>{name(v)}</Tag>) : has && <span className="grow clip">{color(value) ? <Tag color={color(value)}>{name(value)}</Tag> : name(value)}</span>}
        {clearable && has && !many && !disabled && <button type="button" aria-label="Clear" className="faint" onClick={(e) => { e.stopPropagation(); onChange(null); }}><X size={14} /></button>}
        <ChevronDown size={14} style={{ marginLeft: 'auto' }} />
      </div>
      {open && <Popover anchor={a} width="anchor" onClose={shut} role="presentation"><PickList {...{ value, options, load, many, onCreate, createLabel, foot }} chosen={many ? list : has ? [value] : []} close={() => { shut(); a?.focus(); }} pick={(c) => {
        known.current.set(String(c.value), c.label);
        if (many) onChange(list.some((x) => String(x) === String(c.value)) ? list.filter((x) => String(x) !== String(c.value)) : [...list, c.value], c);
        else { onChange(c.value, c); shut(); a?.focus(); }
      }} /></Popover>}
    </>
  );
}
export function PickList({ options, load, chosen = [], pick, close, onCreate, createLabel, foot, placeholder = 'Search…' }: { options?: Choice[]; load?: (q: string) => Promise<Choice[]>; chosen?: any[]; pick: (c: Choice) => void; close: () => void; onCreate?: (q: string) => void; createLabel?: (q: string) => string; foot?: ReactNode; placeholder?: string }) {
  const [q, setQ] = useState(''), [cur, setCur] = useState(0), [got, setGot] = useState<Choice[] | null>(null), [gotFor, setFor] = useState<string | null>(null), eager = useRef(false), r = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (!load) return; let live = true; const t = setTimeout(() => load(q).then((x) => { if (live) { setGot(x); setFor(q); } }, () => { if (live) { setGot([]); setFor(q); } }), q ? 140 : 0); return () => { live = false; clearTimeout(t); }; }, [q]);
  const n = q.trim().toLowerCase();
  const list = load ? got ?? [] : (options ?? []).filter((o) => !n || o.label.toLowerCase().includes(n) || o.sub?.toLowerCase().includes(n)).slice(0, 300);
  useEffect(() => setCur(0), [q, got]);
  useEffect(() => { r.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  // Until the matches for what was typed are in, nothing new is offered and Enter waits.
  const late = !!load && gotFor !== q;
  const canNew = !late && !!onCreate && !!n && !list.some((o) => o.label.toLowerCase() === n), last = list.length + (canNew ? 1 : 0) - 1;
  const take = (i: number) => { if (i < list.length) pick(list[i]); else if (canNew) { onCreate!(q.trim()); close(); } };
  useEffect(() => { if (!late && eager.current) { eager.current = false; if (last >= 0) take(0); } }, [late]);
  useEffect(() => { eager.current = false; }, [q]);
  const search = !!load || (options?.length ?? 0) > 7 || !!onCreate;
  return (
    <div onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setCur((c) => Math.min(last, c + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setCur((c) => Math.max(0, c - 1)); } else if (e.key === 'Enter') { e.preventDefault(); if (late) eager.current = true; else if (last >= 0) take(cur); } else if (e.key === 'Tab') close(); }}>
      <div style={{ padding: '6px 6px 0', position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1 }} className={search ? '' : 'sr'}><input ref={input} className="input s" placeholder={placeholder} aria-label="Search" role="searchbox" aria-controls={id} aria-activedescendant={last >= 0 ? `${id}-${cur}` : undefined} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="menu" role="listbox" id={id} ref={r} aria-multiselectable={undefined}>
        {list.map((o, i) => <div key={String(o.value)}>{o.group && o.group !== list[i - 1]?.group && <div className="head">{o.group}</div>}<button type="button" tabIndex={-1} role="option" id={`${id}-${i}`} aria-selected={chosen.some((c) => String(c) === String(o.value))} className={cx('item', i === cur && 'cur')} onMouseMove={() => i !== cur && setCur(i)} onClick={() => take(i)}>{o.person && <Avatar name={o.label} size="s" />}<span className="grow" style={{ minWidth: 0 }}><span className="clip" style={{ display: 'block' }}>{o.color ? <Tag color={o.color}>{o.label}</Tag> : o.label}</span>{o.sub && <span className="faint small clip" style={{ display: 'block' }}>{o.sub}</span>}</span>{chosen.some((c) => String(c) === String(o.value)) && <Tick size={15} />}</button></div>)}
        {canNew && <button type="button" tabIndex={-1} role="option" aria-selected={false} id={`${id}-${list.length}`} className={cx('item', cur === list.length && 'cur')} onClick={() => take(list.length)}>{createLabel?.(q.trim()) ?? `Add “${q.trim()}”`}</button>}
        {!list.length && !canNew && <div className="faint small" style={{ padding: '8px 9px' }}>{late ? 'Searching…' : 'Nothing found'}</div>}
      </div>
      {foot && <div style={{ borderTop: '1px solid var(--line)', padding: 5, position: 'sticky', bottom: 0, background: 'var(--surface)' }}>{foot}</div>}
    </div>
  );
}
/** Reorder by dragging or with the arrow keys. */
export function useSort<T>(list: T[], onChange: (l: T[]) => void) {
  const from = useRef<number | null>(null), [over, setOver] = useState<number | null>(null);
  const move = (a: number, b: number) => { if (a === b || b < 0 || b >= list.length) return; const l = [...list]; l.splice(b, 0, l.splice(a, 1)[0]); onChange(l); };
  return {
    move, over,
    item: (i: number) => ({ onDragOver: (e: React.DragEvent) => { if (from.current !== null) { e.preventDefault(); if (over !== i) setOver(i); } }, onDrop: (e: React.DragEvent) => { if (from.current === null) return; e.preventDefault(); move(from.current, i); from.current = null; setOver(null); } }),
    handle: (i: number) => ({ draggable: true, tabIndex: 0, role: 'button', 'aria-label': 'Move. Use the up and down arrow keys.', className: 'drag-h', onDragStart: (e: React.DragEvent) => { from.current = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }, onDragEnd: () => { from.current = null; setOver(null); }, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, i + (e.key === 'ArrowUp' ? -1 : 1)); } } }),
  };
}

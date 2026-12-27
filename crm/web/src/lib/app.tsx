import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useMemo, type ReactNode } from 'react';
import * as F from '../../../shared/format.ts';
import type { AdminPerms, FieldDef, Layout, LayoutRule, ModuleDef, ModulePerms, Pipeline } from '../../../shared/types.ts';
import { api, ApiError } from './api.ts';
import { store } from './store.ts';

export interface Boot {
  installed: boolean; version: string; canReset?: boolean;
  user: { id: number; name: string; email: string; title: string; phone: string; timezone: string; tz: string; signature: string; prefs: any; roleId: number; profileId: number; available: boolean; twoStep: boolean; admin: AdminPerms; team: number[] };
  step: 'password' | '2fa' | null;
  org: { company: string; currency: string; locale: string; dateFormat: 'dmy' | 'mdy' | 'ymd'; weekStart: number; fiscalStart: number; timezone: string; accent: string; logo: boolean; baseUrl: string };
  modules: ModuleDef[]; layouts: Record<string, Layout[]>; layoutRules: Record<string, LayoutRule[]>; pipelines: Pipeline[];
  currencies: { code: string; name: string; symbol?: string; rate?: number }[]; users: { id: number; name: string; active: boolean }[]; tags: { name: string; color: string }[]; ownValues: { key: string; label: string }[]; webTabs: { id: number; name: string; url: string; icon: string }[];
  unread: number; approvals: number; can: { email: boolean; sms: boolean; ai: boolean; microsoft: boolean; chat: boolean; portal: boolean }; session: string;
}
export const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 20_000, gcTime: 10 * 60_000, retry: (n, e) => n < 2 && e instanceof ApiError && (e.status === 0 || e.status >= 502), refetchOnWindowFocus: true, networkMode: 'always' }, mutations: { networkMode: 'always' } },
});

const NONE: ModulePerms = { read: false, create: false, edit: false, delete: false, import: false, export: false };
export interface App extends Boot {
  mod: (key: string) => ModuleDef | undefined;
  field: (module: string, key: string) => FieldDef | undefined;
  perms: (module: string) => ModulePerms;
  admin: (k: keyof AdminPerms) => boolean;
  person: (id: number | null | undefined) => string;
  people: { id: number; name: string }[];
  fmt: {
    money: (v: any, currency?: string, compact?: boolean) => string; exact: (v: any, currency?: string) => string; num: (v: any, digits?: number) => string;
    date: (v: any) => string; time: (v: any) => string; dateTime: (v: any) => string; ago: (v: any) => string; day: (d: string) => string; field: (f: Pick<FieldDef, 'type' | 'options'>, v: any, currency?: string) => string; opts: F.FormatOptions;
  };
}
const Ctx = createContext<App>(null as any);
export const useApp = () => use(Ctx);

export function AppProvider({ boot, children }: { boot: Boot; children: ReactNode }) {
  const app = useMemo<App>(() => makeApp(boot), [boot]);
  return <Ctx value={app}>{children}</Ctx>;
}
function makeApp(b: Boot): App {
  const mods = new Map(b.modules.map((m) => [m.key, m]));
  const fields = new Map(b.modules.map((m) => [m.key, new Map(m.fields.map((f) => [f.key, f]))]));
  const users = new Map(b.users.map((u) => [u.id, u.name]));
  const opts: F.FormatOptions = { locale: b.org.locale, currency: b.org.currency, tz: b.user.tz, dateFormat: b.org.dateFormat };
  const rel = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  const ago = (v: any) => {
    if (!v) return '';
    const s = (Date.parse(v) - Date.now()) / 1000, a = Math.abs(s);
    if (a < 45) return 'just now';
    if (a < 3600) return rel.format(Math.round(s / 60), 'minute');
    if (a < 86400 * 0.9) return rel.format(Math.round(s / 3600), 'hour');
    if (a < 86400 * 7) return rel.format(Math.round(s / 86400), 'day');
    return F.date(v.length > 10 ? localDate(v, opts.tz) : v, opts);
  };
  return {
    ...b,
    mod: (k) => mods.get(k), field: (m, k) => fields.get(m)?.get(k), perms: (m) => mods.get(m)?.perms ?? NONE,
    admin: (k) => !!(b.user.admin?.setup || b.user.admin?.[k]), person: (i) => (i ? users.get(i) ?? 'Former user' : ''), people: b.users.filter((u) => u.active),
    fmt: {
      money: (v, c, compact) => F.money(v, c || opts.currency, opts, compact), exact: (v, c) => F.exactMoney(v, c || opts.currency, opts), num: (v, d) => F.number(v, opts, d), date: (v) => F.date(v && v.length > 10 ? localDate(v, opts.tz) : v, opts), time: (v) => (v ? F.time(v, opts) : ''), dateTime: (v) => F.dateTime(v, opts), ago, field: (f, v, c) => F.formatField(f, v, opts, c), opts,
      day: (d) => { const t = localDate(new Date().toISOString(), opts.tz), n = Math.round((Date.parse(d) - Date.parse(t)) / 864e5); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' }).format(new Date(d + 'T00:00Z')) + ', ' + F.date(d, opts); },
    },
  };
}
export const localDate = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
export const useToday = () => { const { fmt } = useApp(); return localDate(new Date().toISOString(), fmt.opts.tz); };
export const useBootQuery = () => useQuery<Boot>({ queryKey: ['boot'], queryFn: () => api.get('/boot'), staleTime: Infinity, refetchOnWindowFocus: false });
export const reboot = () => client.invalidateQueries({ queryKey: ['boot'] });

/** GET with caching. */
export function useGet<T = any>(path: string | null, o: { key?: any[]; stale?: number; keep?: boolean; poll?: number } = {}) {
  return useQuery<T>({ queryKey: o.key ?? ['get', path], queryFn: ({ signal }: { signal: AbortSignal }) => api.get<T>(path!, signal), enabled: path !== null, staleTime: o.stale ?? 5000, ...(o.keep ? { placeholderData: (was: T | undefined) => was } : {}), refetchInterval: o.poll } as any);
}
/** Refresh everything shown about these records after a change. */
export function touched(module?: string, id?: number) {
  const c = client;
  if (module) for (const k of ['list', 'count', 'totals', 'board']) c.invalidateQueries({ queryKey: [k, module] });
  if (id) { c.invalidateQueries({ queryKey: ['rec', module, id] }); c.invalidateQueries({ queryKey: ['timeline', id] }); }
  for (const k of ['related', 'home', 'calendar', 'widget', 'recents']) c.invalidateQueries({ queryKey: [k] });
}
export const refresh = (...keys: string[]) => { for (const k of keys) client.invalidateQueries({ predicate: (q) => q.queryKey[0] === k || (q.queryKey[0] === 'get' && String(q.queryKey[1] ?? '').startsWith(k)) }); };
export { useQueryClient };

/** What the record form should open with; one dialog can open on top of another. */
export interface FormRequest { key: number; module: string; id?: number; values?: Record<string, any>; lineItems?: any[]; title?: string; onSaved?: (id: number, record: any) => void; stay?: boolean }
export const forms = store<FormRequest[]>([]);
let n = 0;
export const openForm = (r: Omit<FormRequest, 'key'>) => forms.set((l) => [...l, { ...r, key: ++n }]);
export const closeForm = (key: number) => forms.set((l) => l.filter((x) => x.key !== key));

/** An email being written. */
export interface MailRequest { key: number; module?: string; recordId?: number; name?: string; to?: string; cc?: string; subject?: string; body?: string; quote?: string; templateName?: string; replyTo?: number; attachPdf?: boolean; markSent?: boolean; sendAt?: string }
export const mails = store<MailRequest | null>(null);
export const openMail = (r: Omit<MailRequest, 'key'>) => mails.set({ ...r, key: ++n });

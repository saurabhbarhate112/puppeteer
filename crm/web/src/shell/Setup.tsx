import { Check } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '../lib/api.ts';
import { client, type Boot } from '../lib/app.tsx';
import { ACCENTS } from '../lib/theme.ts';
import { Button, Card, Check as Tick, Field, Input, Radio, Select, Switch, useTitle } from '../ui/kit.tsx';
import { Brand, Password } from './Auth.tsx';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const lang = navigator.language || 'en-US';
const BY_REGION: Record<string, string> = { US: 'USD', GB: 'GBP', IN: 'INR', CA: 'CAD', AU: 'AUD', NZ: 'NZD', JP: 'JPY', CN: 'CNY', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', ZA: 'ZAR', BR: 'BRL', MX: 'MXN', SG: 'SGD', AE: 'AED' };
export const zones = (): string[] => { try { return (Intl as any).supportedValuesOf('timeZone'); } catch { return [zone]; } };

/** First start: company, your account, what to show. Three short steps. */
export default function Setup({ boot }: { boot: Boot & { modules: any[]; currencies: any[] } }) {
  useTitle('Welcome');
  const region = lang.split('-')[1] ?? '', guess = BY_REGION[region] ?? (/^Europe\//.test(zone) ? 'EUR' : 'USD');
  const [step, setStep] = useState(0), [err, setErr] = useState<Record<string, string>>({}), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const [v, setV] = useState({ company: '', name: '', email: '', password: '', currency: guess, timezone: zone, locale: lang, dateFormat: region === 'US' ? 'mdy' : 'dmy', weekStart: ['US', 'CA', 'IN', 'JP'].includes(region) ? 0 : 1, accent: 'navy', privateRecords: false, hidden: [] as string[], sample: true });
  const set = (x: Partial<typeof v>) => { setV({ ...v, ...x }); setErr({}); setMsg(''); };
  const groups = useMemo(() => [...new Set(boot.modules.map((m: any) => m.group))].filter((g) => g !== 'Sales' && g !== 'Activities').map((g) => ({ g, keys: boot.modules.filter((m: any) => m.group === g).map((m: any) => m.key), names: boot.modules.filter((m: any) => m.group === g).map((m: any) => m.plural).join(', ') })), []);
  const check = (): boolean => {
    const e: Record<string, string> = {};
    if (step === 0 && !v.company.trim()) e.company = 'Enter your company name';
    if (step === 1) { if (!v.name.trim()) e.name = 'Enter your name'; if (!/^\S+@\S+\.\S+$/.test(v.email)) e.email = 'Enter a valid email address'; if (v.password.length < 10) e.password = 'Use at least 10 characters'; }
    setErr(e); return !Object.keys(e).length;
  };
  const next = async () => {
    if (!check()) return;
    if (step < 2) return setStep(step + 1);
    setBusy(true);
    try { await api.post('/setup', v); document.documentElement.dataset.accent = v.accent; await client.refetchQueries({ queryKey: ['boot'] }); }
    catch (e: any) { setErr(e.fields ?? {}); setMsg(e.message); if (e.fields?.password || e.fields?.email || e.fields?.name) setStep(1); setBusy(false); }
  };
  const names = ['Your company', 'Your account', 'What you need'];
  return (
    <main className="auth"><div className="auth-card w">
      <Brand />
      <ol className="row g16 mb16" style={{ justifyContent: 'center' }} aria-label="Steps">{names.map((n, i) => <li key={n} className={`row g6 ${i === step ? 'strong' : 'faint'}`} aria-current={i === step ? 'step' : undefined}><span className="step-n">{i < step ? <Check size={13} /> : i + 1}</span><span className={i === step ? '' : 'hide-s'}>{n}</span></li>)}</ol>
      <Card className="pad"><form className="col g20" noValidate onSubmit={(e) => { e.preventDefault(); next(); }}>
        {msg && <div className="note-box bad" role="alert">{msg}</div>}
        {step === 0 && <>
          <div><h1>Welcome to Hearth</h1><p className="muted mt4">Everything you enter stays on this computer.</p></div>
          <Field label="Company name" error={err.company}><Input value={v.company} onChange={(company) => set({ company })} autoFocus autoComplete="organization" maxLength={120} /></Field>
          <div className="fields"><Field label="Main currency" hint="This cannot be changed later. You can add other currencies any time."><Select value={v.currency} onChange={(currency) => set({ currency })} options={boot.currencies.map((c: any) => ({ value: c.code, label: `${c.name} (${c.code})` }))} /></Field><Field label="Time zone"><Select value={v.timezone} onChange={(timezone) => set({ timezone })} options={zones()} /></Field></div>
          <Field label="Colour"><div className="row" role="radiogroup" aria-label="Colour">{ACCENTS.map(([k, c]) => <button key={k} type="button" role="radio" aria-checked={v.accent === k} aria-label={k} onClick={() => { set({ accent: k }); document.documentElement.dataset.accent = k; }} style={{ width: 30, height: 30, borderRadius: 9, background: c, display: 'grid', placeItems: 'center', color: '#fff' }}>{v.accent === k && <Check size={16} />}</button>)}</div></Field>
        </>}
        {step === 1 && <>
          <div><h1>Your account</h1><p className="muted mt4">You will be the administrator. You can add colleagues in a minute.</p></div>
          <Field label="Your name" error={err.name}><Input value={v.name} onChange={(name) => set({ name })} autoFocus autoComplete="name" maxLength={120} /></Field>
          <Field label="Email" hint="You sign in with this address." error={err.email}><Input type="email" value={v.email} onChange={(email) => set({ email })} autoComplete="username" /></Field>
          <Field label="Password" hint="At least 10 characters. A few unrelated words work well." error={err.password}><Password value={v.password} onChange={(password) => set({ password })} fresh /></Field>
        </>}
        {step === 2 && <>
          <div><h1>What do you need?</h1><p className="muted mt4">Leads, contacts, companies, deals and activities are always included. You can change this at any time.</p></div>
          <div>{groups.map(({ g, keys, names: n }) => { const on = !keys.every((k: string) => v.hidden.includes(k)); return <div key={g} className="set-row"><div className="grow"><div className="med">{g}</div><p>{n}</p></div><Switch label={g} checked={on} onChange={(x) => set({ hidden: x ? v.hidden.filter((h) => !keys.includes(h)) : [...v.hidden, ...keys] })} /></div>; })}</div>
          <Radio name="Who sees what" value={v.privateRecords ? 'private' : 'shared'} onChange={(x) => set({ privateRecords: x === 'private' })} options={[{ value: 'shared', label: 'Everyone can see all records', help: 'Best for small teams. Only the owner and managers can change them.' }, { value: 'private', label: 'People see only their own records', help: 'Managers also see the records of their team.' }]} />
          <Tick checked={v.sample} onChange={(sample) => set({ sample })}><span className="med">Add sample data to explore</span><span className="muted small" style={{ display: 'block' }}>Pretend customers and deals. Remove them with one click in Settings.</span></Tick>
        </>}
        <div className="row between"><span>{step > 0 && <Button onClick={() => setStep(step - 1)}>Back</Button>}</span><Button type="submit" kind="primary" size="l" busy={busy}>{step < 2 ? 'Continue' : 'Start using Hearth'}</Button></div>
      </form></Card>
    </div></main>
  );
}

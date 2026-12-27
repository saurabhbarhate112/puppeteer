import { Eye, EyeOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { api, ApiError } from '../lib/api.ts';
import { client, reboot, type Boot } from '../lib/app.tsx';
import { Button, Card, Field, Input, useTitle } from '../ui/kit.tsx';
import { Qr } from '../ui/Qr.tsx';

export const Brand = ({ org }: { org?: { company?: string; logo?: boolean } }) => <div className="brand"><img src={org?.logo ? '/logo' : '/icon.svg'} alt="" />{org?.company || 'Hearth CRM'}</div>;
const Frame = ({ boot, title, children, foot, wide }: { boot: Boot; title: string; children: ReactNode; foot?: ReactNode; wide?: boolean }) => <main className="auth"><div className={`auth-card${wide ? ' w' : ''}`}><Brand org={boot.org} /><Card className="pad"><h1 style={{ marginBottom: 14 }}>{title}</h1>{children}</Card>{foot && <div className="center mt12">{foot}</div>}</div></main>;

export function Password({ value, onChange, fresh, ...p }: { value: string; onChange: (v: string) => void; fresh?: boolean; autoFocus?: boolean; name?: string }) {
  const [show, setShow] = useState(false);
  return <div className="affix"><Input {...p} className="after" type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={fresh ? 'new-password' : 'current-password'} maxLength={200} /><button type="button" className="after-btn btn ghost s icon" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>;
}
export default function Auth({ boot }: { boot: Boot & { expired?: boolean } }) {
  const [path] = useLocation(), [view, setView] = useState<'in' | 'forgot' | 'sent'>('in');
  if (boot.step === 'password') return <MustChange boot={boot} />;
  if (boot.step === '2fa') return <Frame boot={boot} title="Set up two-step sign-in" wide foot={<SignOut />}><p className="muted mb16">Your administrator asks everyone to confirm sign-ins with a phone app.</p><TwoStep onDone={reboot} /></Frame>;
  if (path.startsWith('/reset/')) return <Reset boot={boot} token={path.slice(7)} />;
  if (view === 'forgot') return <Forgot boot={boot} back={() => setView('in')} />;
  return <SignIn boot={boot} forgot={() => setView('forgot')} />;
}
export async function signOut() { await api.post('/logout').catch(() => {}); client.clear(); location.assign('/'); }
const SignOut = () => <button className="link" onClick={signOut}>Sign out</button>;

function SignIn({ boot, forgot }: { boot: Boot & { expired?: boolean }; forgot: () => void }) {
  useTitle('Sign in');
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [code, setCode] = useState(''), [step, setStep] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async () => {
    if (!email.trim() || !password) return setErr('Enter your email and password');
    setBusy(true); setErr('');
    try {
      const r = await api.post('/login', { email: email.trim(), password, ...(step ? { code } : {}) });
      if (r?.needCode) { setStep(true); setBusy(false); return; }
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'boot' }); await reboot();
    } catch (e: any) { if ((e as ApiError).data?.needCode) setStep(true); else setErr(e.message); setBusy(false); }
  };
  return (
    <Frame boot={boot} title={step ? 'Enter your code' : 'Sign in'} foot={!step && (boot.canReset ? <button className="link" onClick={forgot}>Forgot your password?</button> : <span className="faint small">Forgot your password? Ask your administrator for a new one.</span>)}>
      <form className="col g16" onSubmit={(e) => { e.preventDefault(); go(); }}>
        {boot.expired && !err && <div className="note-box info">You were signed out. Sign in to carry on where you left off.</div>}
        {err && <div className="note-box bad" role="alert">{err}</div>}
        {step ? <Field label="Six-digit code from your phone app" hint="No phone? Use one of your recovery codes."><Input value={code} onChange={setCode} autoFocus autoComplete="one-time-code" inputMode="text" maxLength={20} /></Field>
          : <><Field label="Email"><Input type="email" name="email" value={email} onChange={setEmail} autoFocus autoComplete="username" /></Field><Field label="Password"><Password name="password" value={password} onChange={setPassword} /></Field></>}
        <Button type="submit" kind="primary" size="l" busy={busy}>{step ? 'Continue' : 'Sign in'}</Button>
        {step && <button type="button" className="link center" onClick={() => { setStep(false); setCode(''); }}>Back</button>}
      </form>
    </Frame>
  );
}
function Forgot({ boot, back }: { boot: Boot; back: () => void }) {
  const [email, setEmail] = useState(''), [sent, setSent] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  return <Frame boot={boot} title="Reset your password" foot={<button className="link" onClick={back}>Back to sign in</button>}>{sent ? <p className="muted">If {email} belongs to an account, a link is on its way. It works for one hour.</p> : <form className="col g16" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api.post('/forgot', { email }); setSent(true); } catch (x: any) { setErr(x.message); } setBusy(false); }}><Field label="Your email" error={err}><Input type="email" value={email} onChange={setEmail} autoFocus autoComplete="username" required /></Field><Button type="submit" kind="primary" size="l" busy={busy}>Email me a link</Button></form>}</Frame>;
}
function Reset({ boot, token }: { boot: Boot; token: string }) {
  const [, go] = useLocation();
  return <Frame boot={boot} title="Choose a new password"><NewPassword save={async (password) => { await api.post('/reset', { token, password }); go('/', { replace: true }); await reboot(); }} /></Frame>;
}
export function NewPassword({ save, label = 'Save password', current }: { save: (p: string, current: string) => Promise<any>; label?: string; current?: boolean }) {
  const [was, setWas] = useState(''), [a, setA] = useState(''), [b, setB] = useState(''), [err, setErr] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  return (
    <form className="col g16" onSubmit={async (e) => {
      e.preventDefault();
      if (a !== b) return setErr({ b: 'The two passwords are not the same' });
      setBusy(true); setErr({});
      try { await save(a, was); setWas(''); setA(''); setB(''); } catch (x: any) { setErr(Object.keys(x.fields ?? {}).length ? x.fields : { password: x.message }); }
      setBusy(false);
    }}>
      {current && <Field label="Current password" error={err.current}><Password value={was} onChange={setWas} /></Field>}
      <Field label="New password" hint="At least 10 characters. A few unrelated words work well." error={err.password}><Password value={a} onChange={setA} fresh /></Field>
      <Field label="Repeat it" error={err.b}><Password value={b} onChange={setB} fresh /></Field>
      <div><Button type="submit" kind="primary" busy={busy} disabled={!a || !b}>{label}</Button></div>
    </form>
  );
}
function MustChange({ boot }: { boot: Boot }) {
  return <Frame boot={boot} title={`Welcome, ${boot.user.name.split(' ')[0]}`} foot={<SignOut />}><p className="muted mb16">Choose your own password to replace the one you were given.</p><NewPassword current label="Save and continue" save={async (password, current) => { await api.post('/me/password', { current, password }); await reboot(); }} /></Frame>;
}
/** Turn on two-step sign-in: scan, confirm, keep the recovery codes. */
export function TwoStep({ onDone }: { onDone: () => void }) {
  const [s, setS] = useState<{ secret: string; uri: string } | null>(null), [code, setCode] = useState(''), [err, setErr] = useState(''), [codes, setCodes] = useState<string[] | null>(null), [busy, setBusy] = useState(false);
  if (codes) return <Codes codes={codes} onDone={onDone} />;
  if (!s) return <Button kind="primary" busy={busy} onClick={async () => { setBusy(true); try { setS(await api.post('/me/2fa/start')); } catch (e: any) { setErr(e.message); } setBusy(false); }}>{err || 'Start'}</Button>;
  return (
    <form className="col g16" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { setCodes((await api.post('/me/2fa/confirm', { code })).codes); } catch (x: any) { setErr(x.message); } setBusy(false); }}>
      <div className="row top wrap g20"><Qr text={s.uri} /><div className="col g12 grow" style={{ minWidth: 220 }}><p>Open an authenticator app on your phone (Google Authenticator, 1Password, Microsoft Authenticator…) and scan this picture.</p><p className="muted small">Cannot scan it? Type this key instead: <code>{s.secret.replace(/(.{4})/g, '$1 ')}</code></p></div></div>
      <Field label="Six-digit code shown in the app" error={err}><Input value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code" maxLength={8} autoFocus style={{ maxWidth: 180 }} /></Field>
      <div><Button type="submit" kind="primary" busy={busy} disabled={code.trim().length < 6}>Turn on</Button></div>
    </form>
  );
}
export const Codes = ({ codes, onDone }: { codes: string[]; onDone: () => void }) => <div className="col g16"><div className="note-box warn">Keep these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They are shown only now.</div><div className="num" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{codes.map((c) => <code key={c} className="center">{c}</code>)}</div><div className="row"><Button onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([codes.join('\n')], { type: 'text/plain' })); a.download = 'recovery-codes.txt'; a.click(); }}>Download</Button><Button kind="primary" onClick={onDone}>I have saved them</Button></div></div>;

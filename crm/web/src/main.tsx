import { QueryClientProvider } from '@tanstack/react-query';
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Router } from 'wouter';
import { whenSignedOut } from './lib/api.ts';
import { AppProvider, client, useBootQuery } from './lib/app.tsx';
import { useAccent } from './lib/theme.ts';
import './styles.css';
import { Asker, Button, Empty, Toasts } from './ui/kit.tsx';

const Shell = lazy(() => import('./shell/Shell.tsx'));
const Auth = lazy(() => import('./shell/Auth.tsx'));
const Setup = lazy(() => import('./shell/Setup.tsx'));

/** One broken screen never takes the whole app down. */
export class Guard extends Component<{ children: ReactNode; reset?: string }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidUpdate(p: { reset?: string }) { if (p.reset !== this.props.reset && this.state.error) this.setState({ error: null }); }
  componentDidCatch(e: Error) {
    // After an update the old file names are gone: load the new version once.
    if (/dynamically imported module|Importing a module|Failed to fetch/i.test(e.message) && !sessionStorage.getItem('hearth-reloaded')) { sessionStorage.setItem('hearth-reloaded', '1'); location.reload(); }
  }
  render() { return this.state.error ? <div className="page"><Empty title="This screen stopped working" action={<Button kind="primary" onClick={() => location.reload()}>Reload</Button>}>{this.state.error.message}</Empty></div> : this.props.children; }
}
function Root() {
  const { data: boot, error, refetch } = useBootQuery();
  useAccent(boot?.org?.accent);
  useEffect(() => { whenSignedOut(() => client.setQueryData(['boot'], (b: any) => (b?.user ? { ...b, user: null, expired: true } : b))); }, []);
  useEffect(() => { if (boot) setTimeout(() => sessionStorage.removeItem('hearth-reloaded'), 5000); }, [boot]);
  if (error && !boot) return <div className="auth"><Empty title="The CRM is not responding" action={<Button kind="primary" onClick={() => refetch()}>Try again</Button>}>{(error as Error).message}</Empty></div>;
  if (!boot) return <div className="boot-wait" role="status" aria-label="Loading" />;
  return <Suspense fallback={<div className="boot-wait" />}>{!boot.installed ? <Setup boot={boot} /> : !boot.user || boot.step ? <Auth boot={boot} /> : <AppProvider boot={boot}><Shell /></AppProvider>}</Suspense>;
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}><Router><Guard><Root /></Guard><Asker /><Toasts /></Router></QueryClientProvider>,
);

import { ExternalLink } from 'lucide-react';
import { useApp } from '../lib/app.tsx';
import { Empty, useTitle } from '../ui/kit.tsx';

/** Another website, inside the app. */
export default function WebTab({ id }: { id: number }) {
  const app = useApp(), t = app.webTabs.find((x) => x.id === id);
  useTitle(t?.name ?? '');
  if (!t) return <div className="page"><Empty title="This tab was removed" /></div>;
  return <div className="page fill" style={{ display: 'flex', flexDirection: 'column', height: 'calc(100dvh - 56px)' }}><div className="page-head"><h1 className="grow">{t.name}</h1><a className="btn s" href={t.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Open in a new tab</a></div><iframe title={t.name} src={t.url} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads" referrerPolicy="no-referrer" className="card" style={{ flex: 1, width: '100%', border: '1px solid var(--line)' }} /><p className="faint small mt8">Empty? Some websites do not allow being shown inside another one. Open it in a new tab instead.</p></div>;
}

import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'wouter';
import { reboot, refresh, touched, useApp, useGet } from '../lib/app.tsx';
import { Decision } from '../records/Steps.tsx';
import { Empty, Loading, PageHead, Tabs, Tag, useTitle } from '../ui/kit.tsx';

const COLOR: Record<string, string> = { pending: 'amber', approved: 'green', rejected: 'red', recalled: 'gray', cancelled: 'gray' }, WORD: Record<string, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected', recalled: 'Withdrawn', cancelled: 'Cancelled' }, DID: Record<string, string> = { approve: 'approved', reject: 'rejected', delegate: 'passed it on', recall: 'withdrew it' };
export default function Approvals() {
  const app = useApp(), [box, setBox] = useState('mine'), { data, error } = useGet<any[]>(`/approvals?box=${box}`, { stale: 0 });
  useTitle('Approvals');
  return (
    <div className="page narrow"><PageHead title="Approvals" />
      <Tabs value={box} onChange={setBox} tabs={[{ value: 'mine', label: 'For you' }, { value: 'sent', label: 'You asked for' }, { value: 'done', label: 'You decided' }]} />
      <div className="card mt16">{!data ? <Loading error={error} rows={3} /> : !data.length ? <Empty icon={<ShieldCheck size={26} />} title={box === 'mine' ? 'Nothing is waiting for you' : 'Nothing here yet'} /> : <div className="rows">{data.map((a) => <div key={a.id} className="wrap" style={{ alignItems: 'flex-start' }}><span className="grow" style={{ minWidth: 220 }}><Link href={`/m/${a.module}/${a.recordId}`} className="med">{a.name}</Link><span className="muted small" style={{ display: 'block' }}>{app.mod(a.module)?.label} · {a.process} · asked by {a.requestedBy} {app.fmt.ago(a.at)}</span>{a.status === 'pending' && box === 'sent' && a.waitingFor.length > 0 && <span className="small">Waiting for {a.waitingFor.join(', ')}</span>}{a.decisions.map((d: any, i: number) => <span key={i} className="small muted" style={{ display: 'block' }}>{app.person(d.by)} {DID[d.decision] ?? d.decision}{d.comment && `: “${d.comment}”`}</span>)}</span>{a.status === 'pending' && box !== 'done' ? <Decision id={a.id} mine={box === 'mine'} canRecall={box === 'sent'} done={() => { refresh('/approvals'); touched(a.module, a.recordId); reboot(); }} /> : <Tag color={COLOR[a.status]}>{WORD[a.status] ?? a.status}</Tag>}</div>)}</div>}</div>
    </div>
  );
}

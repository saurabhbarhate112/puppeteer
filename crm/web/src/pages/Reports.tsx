import { BarChart3, CalendarClock, Copy, FolderOpen, Lock, MoreHorizontal, Plus, Table2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation } from 'wouter';
import { api } from '../lib/api.ts';
import { refresh, useApp, useGet } from '../lib/app.tsx';
import { ModuleIcon } from '../records/FieldInput.tsx';
import { ask, attempt, Button, cx, Dialog, Empty, Loading, Menu, PageHead, SearchBox, Tag, toast, useTitle } from '../ui/kit.tsx';

export default function Reports() {
  const app = useApp(), [, go] = useLocation(), { data, error } = useGet<any[]>('/reports'), [q, setQ] = useState(''), [folder, setFolder] = useState(''), [fresh, setFresh] = useState(false);
  useTitle('Reports');
  const folders = [...new Set((data ?? []).map((r) => r.folder))], list = (data ?? []).filter((r) => (!folder || r.folder === folder) && (!q || `${r.name} ${r.description} ${app.mod(r.module)?.plural}`.toLowerCase().includes(q.toLowerCase())));
  const copy = (r: any) => attempt(async () => { const f = await api.get(`/reports/${r.id}`); const n = await api.post('/reports', { name: `${r.name} (copy)`, description: f.description ?? '', folder: 'My reports', module: f.module, def: f.def, shared: false }); refresh('/reports'); go(`/reports/${n.id}`); });
  return (
    <div className="page mid">
      <PageHead title="Reports" sub="Ready-made answers. Open one, change it, or build your own."><Button kind="primary" icon={<Plus size={16} />} onClick={() => setFresh(true)}>New report</Button></PageHead>
      {!data ? <div className="card"><Loading error={error} /></div> : <div className="sets">
        <nav aria-label="Folders"><button className={cx('btn ghost wide', !folder && 'on')} style={{ justifyContent: 'flex-start' }} onClick={() => setFolder('')}><FolderOpen size={16} />All reports</button>{folders.map((f) => <button key={f} className={cx('btn ghost wide', folder === f && 'on')} style={{ justifyContent: 'flex-start' }} onClick={() => setFolder(f)}><span className="grow clip" style={{ textAlign: 'left' }}>{f}</span><span className="faint small num">{data.filter((r) => r.folder === f).length}</span></button>)}</nav>
        <div className="card list-card"><div className="toolbar"><div style={{ width: 300, maxWidth: '100%' }}><SearchBox small value={q} onChange={setQ} placeholder="Find a report" /></div></div>
          {!list.length ? <Empty icon={<BarChart3 size={26} />} title="No report by that name" /> : <div className="rows">{list.map((r) => <div key={r.id}><span className="faint">{r.type === 'list' ? <Table2 size={17} /> : <BarChart3 size={17} />}</span><span className="grow"><Link href={`/reports/${r.id}`} className="med">{r.name}</Link><span className="muted small" style={{ display: 'block' }}>{r.description || app.mod(r.module)?.plural}</span></span>{!r.shared && <Tag><Lock size={11} />Only you</Tag>}{r.schedules > 0 && <span className="faint" title="Sent by email on a schedule"><CalendarClock size={15} /></span>}<Menu label="Report actions" button={(p) => <Button size="s" kind="ghost" aria-label={`Actions for ${r.name}`} icon={<MoreHorizontal size={16} />} {...p} />} items={[{ label: 'Make a copy', icon: <Copy size={15} />, onClick: () => copy(r) }, r.canEdit && { label: 'Delete', icon: <Trash2 size={15} />, danger: true, onClick: async () => { if (await ask({ title: `Delete “${r.name}”?`, yes: 'Delete', danger: true })) attempt(async () => { await api.del(`/reports/${r.id}`); refresh('/reports'); toast('Report deleted'); }); } }]} /></div>)}</div>}
        </div></div>}
      {fresh && <Dialog title="What is the report about?" wide="l" onClose={() => setFresh(false)}><div className="tiles">{app.modules.filter((m) => m.perms?.read).map((m) => <Link key={m.key} href={`/reports/new-${m.key}`} className="tile"><ModuleIcon module={m.key} size={18} /><span className="med">{m.plural}</span></Link>)}</div></Dialog>}
    </div>
  );
}

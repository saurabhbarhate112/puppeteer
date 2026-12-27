import { useQuery } from '@tanstack/react-query';
import { ChevronDown, X } from 'lucide-react';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { api, download } from '../lib/api.ts';
import { touched, useApp } from '../lib/app.tsx';
import { ask, attempt, Button, Check, Dialog, Field, Menu, Picker, plural, toast } from '../ui/kit.tsx';
import { FieldInput, PersonPicker, RecordPicker, TagPicker } from './FieldInput.tsx';
import { canQuick } from './QuickEdit.tsx';

const NewMailing = lazy(() => import('../pages/Mailings.tsx').then((m) => ({ default: m.NewMailing })));
const Merge = lazy(() => import('../pages/Duplicates.tsx').then((m) => ({ default: m.Merge })));
export type Selection = { ids: number[] } | { query: any };
type Mode = null | 'update' | 'owner' | 'tags_add' | 'tags_remove' | 'enrol' | 'campaign' | 'mail' | 'merge';

/** Actions for the ticked rows, or for everything the current filter matches. */
export function BulkBar({ module, ids, total, query, all, setAll, clear }: { module: string; ids: number[]; total?: number; query: any; all: boolean; setAll: (v: boolean) => void; clear: () => void }) {
  const app = useApp(), m = app.mod(module)!, p = m.perms!, [mode, setMode] = useState<Mode>(null), [, go] = useLocation();
  const n = all ? total ?? 0 : ids.length, select: Selection = all ? { query } : { ids };
  const extras = useQuery({ queryKey: ['bulk-extras', module], queryFn: async () => ({ macros: await api.get<any[]>('/macros').catch(() => []), cadences: await api.get<any[]>('/cadences').catch(() => []) }), staleTime: 60000 }).data;
  const run = async (action: string, x: any = {}) => {
    const r = await api.post(`/records/${module}/bulk`, { action, select, ...x });
    touched(module); setMode(null); clear();
    const what = action === 'delete' ? 'deleted' : 'updated';
    toast(`${plural(r.done, m.label.toLowerCase(), m.plural.toLowerCase())} ${what}${r.failed ? `, ${r.failed} not: ${r.errors?.[0]?.message ?? r.errors?.[0] ?? 'no permission'}` : ''}`, { bad: !r.done && r.failed > 0, action: action === 'delete' && r.done ? { label: 'Recycle bin', run: () => go('/settings/bin') } : undefined });
  };
  const macros = (extras?.macros ?? []).filter((x) => x.module === module && x.kind === 'macro'), cadences = (extras?.cadences ?? []).filter((x) => x.module === module && x.active);
  return (
    <div className="toolbar bulk" role="region" aria-label="Selected records">
      <Button size="s" kind="ghost" aria-label="Clear selection" icon={<X size={15} />} onClick={clear} /><span className="med">{plural(n, 'selected', 'selected')}</span>
      {!all && total !== undefined && total > ids.length && <button className="link small" onClick={() => setAll(true)}>Select all {total.toLocaleString()}</button>}
      <span className="grow" />
      {p.edit && <><Button size="s" onClick={() => setMode('update')}>Change a field</Button><Button size="s" onClick={() => setMode('owner')}>Assign</Button><Button size="s" onClick={() => setMode('tags_add')}>Tag</Button></>}
      {m.features.emails && m.features.person && app.admin('massEmail') && <Button size="s" onClick={() => setMode('mail')}>Email</Button>}
      <Menu label="More actions" button={(b) => <Button size="s" {...b}>More<ChevronDown size={14} /></Button>} items={[
        p.edit && { label: 'Remove a tag', onClick: () => setMode('tags_remove') },
        p.edit && cadences.length > 0 && { label: 'Start a follow-up sequence', onClick: () => setMode('enrol') },
        ['leads', 'contacts'].includes(module) && app.mod('campaigns') && { label: 'Add to a campaign', onClick: () => setMode('campaign') },
        module === 'leads' && p.edit && { label: 'Convert to contacts', onClick: async () => { if (await ask({ title: `Convert ${plural(n, 'lead')}?`, body: 'Each lead becomes a contact and a company. Existing ones with the same email or name are used.', yes: 'Convert' })) await run('convert'); } },
        p.edit && !all && ids.length > 1 && ids.length <= 10 && { label: 'Merge duplicates', onClick: () => setMode('merge') },
        ...macros.map((x) => p.edit && { label: x.name, onClick: () => run('macro', { targetId: x.id }) }),
        p.export && { sep: true }, p.export && { label: 'Export to Excel', onClick: () => download(`/export/${module}`, { query: all ? query : { ids }, format: 'xlsx' }) }, p.export && { label: 'Export to CSV', onClick: () => download(`/export/${module}`, { query: all ? query : { ids }, format: 'csv' }) },
        p.delete && { sep: true }, p.delete && { label: 'Delete', danger: true, onClick: async () => { if (await ask({ title: `Delete ${plural(n, m.label.toLowerCase(), m.plural.toLowerCase())}?`, body: 'You can get them back from the recycle bin for 60 days.', yes: 'Delete', danger: true })) await run('delete'); } },
      ]} />
      {mode === 'update' && <ChangeField module={module} n={n} onClose={() => setMode(null)} run={(values) => run('update', { values })} />}
      {mode === 'owner' && <One title={`Assign ${plural(n, m.label.toLowerCase(), m.plural.toLowerCase())}`} yes="Assign" onClose={() => setMode(null)} run={(v) => run('owner', { ownerId: v.owner, withOpen: v.open })}>{(v, set) => <><Field label="New owner"><PersonPicker value={v.owner} onChange={(owner) => set({ ...v, owner })} /></Field>{m.features.activities && <Check checked={!!v.open} onChange={(open) => set({ ...v, open })}>Also hand over their open tasks, calls and meetings</Check>}</>}</One>}
      {(mode === 'tags_add' || mode === 'tags_remove') && <One title={mode === 'tags_add' ? 'Add tags' : 'Remove tags'} yes={mode === 'tags_add' ? 'Add' : 'Remove'} onClose={() => setMode(null)} run={(v) => run(mode, { tags: v.tags })}>{(v, set) => <Field label="Tags"><TagPicker value={v.tags ?? []} onChange={(tags) => set({ tags })} /></Field>}</One>}
      {mode === 'enrol' && <One title="Start a follow-up sequence" yes="Start" onClose={() => setMode(null)} run={(v) => run('enrol', { targetId: v.id })}>{(v, set) => <Field label="Sequence"><Picker value={v.id} options={cadences.map((c) => ({ value: c.id, label: c.name }))} onChange={(id) => set({ id })} /></Field>}</One>}
      {mode === 'campaign' && <One title="Add to a campaign" yes="Add" onClose={() => setMode(null)} run={(v) => run('campaign', { targetId: v.id })}>{(v, set) => <Field label="Campaign"><RecordPicker module="campaigns" value={v.id} onChange={(id) => set({ id })} /></Field>}</One>}
      <Suspense>{mode === 'mail' && <NewMailing module={module} ids={all ? undefined : ids} filter={all ? query : undefined} onClose={() => setMode(null)} />}{mode === 'merge' && <Merge module={module} ids={ids} onClose={() => setMode(null)} onDone={() => { setMode(null); clear(); touched(module); }} />}</Suspense>
    </div>
  );
}
function One({ title, yes, onClose, run, children }: { title: string; yes: string; onClose: () => void; run: (v: any) => Promise<any>; children: (v: any, set: (v: any) => void) => ReactNode }) {
  const [v, set] = useState<any>({}), [busy, setBusy] = useState(false);
  return <Dialog title={title} wide="s" onClose={onClose} busy={busy} onSubmit={async () => { setBusy(true); await attempt(() => run(v)); setBusy(false); }} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy}>{yes}</Button></>}><div className="col g16">{children(v, set)}</div></Dialog>;
}
function ChangeField({ module, n, onClose, run }: { module: string; n: number; onClose: () => void; run: (v: any) => Promise<any> }) {
  const app = useApp(), m = app.mod(module)!, [key, setKey] = useState<string | null>(null), [v, setV] = useState<any>({}), [busy, setBusy] = useState(false), f = key ? app.field(module, key) : undefined;
  return (
    <Dialog title={`Change ${plural(n, m.label.toLowerCase(), m.plural.toLowerCase())}`} wide="s" onClose={onClose} busy={busy} onSubmit={async () => { if (!f) return; setBusy(true); await attempt(() => run({ [f.key]: f.type === 'boolean' ? !!v[f.key] : f.type === 'related' ? v.related ?? null : v[f.key] ?? null })); setBusy(false); }} foot={<><Button onClick={onClose}>Cancel</Button><Button kind="primary" type="submit" busy={busy} disabled={!f}>Change</Button></>}>
      <div className="col g16"><Field label="Field"><Picker value={key} options={m.fields.filter((x) => canQuick(x) && !x.unique).map((x) => ({ value: x.key, label: x.label }))} onChange={(k) => { setKey(k); setV({}); }} /></Field>{f && <Field label="New value" hint="Leave empty to clear the field."><FieldInput key={f.key} f={f} values={v} onChange={(x) => setV({ [f.type === 'related' ? 'related' : f.key]: x })} /></Field>}</div>
    </Dialog>
  );
}

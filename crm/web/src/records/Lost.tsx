import { useState } from 'react';
import { useApp, type App } from '../lib/app.tsx';
import { store } from '../lib/store.ts';
import { Button, Dialog, Field } from '../ui/kit.tsx';
import { FieldInput } from './FieldInput.tsx';

const asking = store<((v: Record<string, any> | null) => void) | null>(null);
/** Ask why a deal was lost. Resolves to null when the person changes their mind. */
export function lostReason(app: App): Promise<Record<string, any> | null> {
  const f = app.field('deals', 'lost_reason');
  return !f || f.access === 'readonly' ? Promise.resolve({}) : new Promise((done) => asking.set(() => done));
}
export function LostReason() {
  const done = asking.use();
  return done ? <Box done={(v) => { asking.set(null); done(v); }} /> : null;
}
function Box({ done }: { done: (v: Record<string, any> | null) => void }) {
  const app = useApp(), f = app.field('deals', 'lost_reason')!, [v, setV] = useState<any>({ stage: 'Lost' });
  return <Dialog title="Mark as lost" wide="s" onClose={() => done(null)} onSubmit={() => done(v.lost_reason ? { lost_reason: v.lost_reason } : {})} foot={<><Button onClick={() => done(null)}>Cancel</Button><Button kind="danger" type="submit">Mark as lost</Button></>}><Field label="Why was it lost?" hint="Helps you see what to change. You can leave it open."><FieldInput f={f} values={v} onChange={(x) => setV({ ...v, lost_reason: x })} /></Field></Dialog>;
}

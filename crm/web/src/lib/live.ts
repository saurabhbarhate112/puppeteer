import { useEffect } from 'react';
import { api } from './api.ts';
import { client } from './app.tsx';
import { store } from './store.ts';

export const progress = store<{ label: string; done: number; total: number } | null>(null);
export const arrived = store<any | null>(null);
/** Live updates from the server: other people's changes, notifications and long jobs. */
export function useLive(userId: number) {
  useEffect(() => {
    const es = new EventSource('/api/stream');
    const waiting = new Map<string, Set<number> | null>();
    let timer: any;
    const flush = () => {
      timer = null;
      for (const [m, ids] of waiting) {
        for (const k of ['list', 'count', 'totals', 'board']) client.invalidateQueries({ queryKey: [k, m] });
        client.invalidateQueries({ predicate: (q) => (q.queryKey[0] === 'rec' && q.queryKey[1] === m && (!ids || ids.has(q.queryKey[2] as number))) || (q.queryKey[0] === 'timeline' && (!ids || ids.has(q.queryKey[1] as number))) });
      }
      for (const k of ['related', 'home', 'calendar', 'widget']) client.invalidateQueries({ queryKey: [k] });
      if ([...waiting.keys()].some((m) => ['tasks', 'meetings', 'calls'].includes(m))) client.invalidateQueries({ queryKey: ['timeline'] });
      waiting.clear();
    };
    es.addEventListener('record', (e) => {
      const d = JSON.parse(e.data), was = waiting.get(d.module);
      waiting.set(d.module, !d.ids.length || was === null ? null : new Set([...(was ?? []), ...d.ids]));
      timer ??= setTimeout(flush, d.by === userId ? 900 : 350);
    });
    es.addEventListener('notification', (e) => { arrived.set(JSON.parse(e.data)); client.setQueryData<any>(['boot'], (b: any) => (b?.user ? { ...b, unread: b.unread + 1 } : b)); client.invalidateQueries({ queryKey: ['notifications'] }); });
    es.addEventListener('progress', (e) => { const d = JSON.parse(e.data); progress.set(d.done >= d.total ? null : d); });
    es.addEventListener('meta', () => client.invalidateQueries({ queryKey: ['boot'] }));
    const count = () => { if (document.visibilityState === 'visible' && es.readyState === EventSource.CLOSED) api.peek('/boot').then((b) => client.setQueryData(['boot'], b)).catch(() => {}); };
    document.addEventListener('visibilitychange', count);
    return () => { es.close(); clearTimeout(timer); document.removeEventListener('visibilitychange', count); };
  }, [userId]);
}

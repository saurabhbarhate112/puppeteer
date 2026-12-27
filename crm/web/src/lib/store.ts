import { useSyncExternalStore } from 'react';

/** A tiny shared value with subscriptions. */
export interface Store<T> { get: () => T; set: (v: T | ((was: T) => T)) => void; use: () => T }
export function store<T>(initial: T): Store<T> {
  let v = initial;
  const subs = new Set<() => void>();
  const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
  return {
    get: () => v,
    set: (n) => { const next = typeof n === 'function' ? (n as any)(v) : n; if (next === v) return; v = next; for (const f of subs) f(); },
    use: () => useSyncExternalStore(sub, () => v),
  };
}
/** The same, remembered in this browser. */
export function saved<T>(key: string, initial: T): Store<T> {
  let start = initial;
  try { const s = localStorage.getItem('hearth-' + key); if (s) start = JSON.parse(s); } catch { /* storage is off */ }
  const s = store<T>(start);
  return { ...s, set: (n) => { s.set(n); try { localStorage.setItem('hearth-' + key, JSON.stringify(s.get())); } catch { /* storage is off */ } } };
}

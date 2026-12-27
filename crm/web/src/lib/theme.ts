import { useEffect } from 'react';
import { store } from './store.ts';

export type Theme = 'system' | 'light' | 'dark';
const read = (): Theme => { try { return (localStorage.getItem('hearth-theme') as Theme) || 'system'; } catch { return 'system'; } };
export const theme = store<Theme>(read());
const media = matchMedia('(prefers-color-scheme: dark)');
const apply = () => { document.documentElement.dataset.theme = theme.get() === 'dark' || (theme.get() === 'system' && media.matches) ? 'dark' : 'light'; };
media.addEventListener('change', apply);
export function setTheme(t: Theme) { theme.set(t); try { localStorage.setItem('hearth-theme', t); } catch { /* storage is off */ } apply(); }
const TINT: Record<string, string> = { navy: '#1a2151', pine: '#1f6b52', blue: '#2458b8', plum: '#7a3b86', brick: '#b0452c', slate: '#3b4754', ochre: '#94660f' };
export const ACCENTS = Object.entries(TINT);
export function useAccent(accent?: string) {
  useEffect(() => {
    if (!accent) return;
    document.documentElement.dataset.accent = accent;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', TINT[accent] ?? TINT.navy);
    try { localStorage.setItem('hearth-accent', accent); } catch { /* storage is off */ }
  }, [accent]);
}

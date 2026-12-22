// cues.js — word-level timing exported by the narration step. Every animation keys off these.
import { readFileSync } from 'node:fs';
const N = JSON.parse(readFileSync(new URL('../assets/narration.json', import.meta.url)));
const by = Object.fromEntries(N.lines.map(l => [l.id, l]));
export const TOTAL = N.total;
/** global time at which `word` starts in line `id` (n-th occurrence); q(id) = line start */
export function q(id, word, n = 0) { const l = by[id]; if (!l) throw new Error('no line ' + id); if (!word) return l.start; const m = l.words.filter(w => w.w.toLowerCase() === word.toLowerCase()); if (!m[n]) throw new Error(`no word "${word}" in ${id}`); return m[n].t0; }
export const qe = id => by[id].end;

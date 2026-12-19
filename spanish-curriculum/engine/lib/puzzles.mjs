import { rng, shuffle } from './util.mjs';

/* ---------------- crossword ---------------- */
export function crossword(entries, seed, maxSize = 13) {
  // entries: [{w:'MADRE', clue:html}]
  entries = entries.filter(e => e.w.length >= 2 && e.w.length <= maxSize);
  let best = null;
  for (let att = 0; att < 80; att++) {
    const r = rng(seed + ':' + att);
    const order = att === 0 ? entries.slice().sort((a, b) => b.w.length - a.w.length)
      : shuffle(entries, seed + att).sort((a, b) => (b.w.length - a.w.length) + (r() - 0.5) * 6);
    const cells = new Map(); // "r,c" -> {ch, dirs:Set}
    const placed = [];
    const get = (y, x) => cells.get(y + ',' + x);
    const fits = (w, y, x, d) => {
      const dy = d === 'D' ? 1 : 0, dx = d === 'A' ? 1 : 0;
      if (get(y - dy, x - dx) || get(y + dy * w.length, x + dx * w.length)) return -1;
      let inter = 0;
      for (let k = 0; k < w.length; k++) {
        const cy = y + dy * k, cx = x + dx * k, c = get(cy, cx);
        if (c) { if (c.ch !== w[k] || c.dirs.has(d)) return -1; inter++; }
        else {
          if (d === 'A' && (get(cy - 1, cx) || get(cy + 1, cx))) return -1;
          if (d === 'D' && (get(cy, cx - 1) || get(cy, cx + 1))) return -1;
        }
      }
      return inter;
    };
    const put = (e, y, x, d) => {
      const dy = d === 'D' ? 1 : 0, dx = d === 'A' ? 1 : 0;
      for (let k = 0; k < e.w.length; k++) {
        const key = (y + dy * k) + ',' + (x + dx * k);
        const c = cells.get(key) || { ch: e.w[k], dirs: new Set() };
        c.dirs.add(d); cells.set(key, c);
      }
      placed.push({ ...e, y, x, d });
    };
    const bounds = () => {
      let y0 = 1e9, y1 = -1e9, x0 = 1e9, x1 = -1e9;
      for (const k of cells.keys()) { const [y, x] = k.split(',').map(Number); y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
      return { y0, y1, x0, x1, h: y1 - y0 + 1, w: x1 - x0 + 1 };
    };
    put(order[0], 0, 0, r() < 0.5 ? 'A' : 'D');
    for (const e of order.slice(1)) {
      const cand = [];
      for (const [k, c] of cells) {
        const [cy, cx] = k.split(',').map(Number);
        for (let i = 0; i < e.w.length; i++) {
          if (e.w[i] !== c.ch) continue;
          for (const d of ['A', 'D']) {
            const y = d === 'D' ? cy - i : cy, x = d === 'A' ? cx - i : cx;
            const s = fits(e.w, y, x, d);
            if (s > 0) {
              // keep inside max size
              const b = bounds();
              const ny0 = Math.min(b.y0, y), nx0 = Math.min(b.x0, x);
              const ny1 = Math.max(b.y1, y + (d === 'D' ? e.w.length - 1 : 0)), nx1 = Math.max(b.x1, x + (d === 'A' ? e.w.length - 1 : 0));
              if (ny1 - ny0 + 1 > maxSize || nx1 - nx0 + 1 > maxSize) continue;
              cand.push({ y, x, d, s: s * 10 + r() * 3 - (ny1 - ny0 + nx1 - nx0) * 0.2 });
            }
          }
        }
      }
      if (cand.length) { cand.sort((a, b) => b.s - a.s); const c = cand[0]; put(e, c.y, c.x, c.d); }
    }
    const b = bounds();
    const score = placed.length * 1000 - b.h * b.w - Math.abs(b.h - b.w) * 8;
    if (!best || score > best.score) best = { score, placed, cells, b };
  }
  const { placed, cells, b } = best;
  const grid = Array.from({ length: b.h }, () => Array(b.w).fill(null));
  for (const [k, c] of cells) { const [y, x] = k.split(',').map(Number); grid[y - b.y0][x - b.x0] = c.ch; }
  const starts = new Map();
  placed.forEach(p => { p.y -= b.y0; p.x -= b.x0; const k = p.y + ',' + p.x; if (!starts.has(k)) starts.set(k, null); });
  const keys = [...starts.keys()].sort((a, b2) => { const [ay, ax] = a.split(',').map(Number), [by, bx] = b2.split(',').map(Number); return ay - by || ax - bx; });
  keys.forEach((k, i) => starts.set(k, i + 1));
  placed.forEach(p => { p.n = starts.get(p.y + ',' + p.x); });
  const across = placed.filter(p => p.d === 'A').sort((a, c) => a.n - c.n);
  const down = placed.filter(p => p.d === 'D').sort((a, c) => a.n - c.n);
  return { grid, starts, across, down, h: b.h, w: b.w, missing: entries.length - placed.length };
}

/* ---------------- word search ---------------- */
const FREQ = 'EEEEEAAAAAOOOOSSSRRRNNNIIIDDLLLCCTTUUMMPPBGVYQHFZJÑ';
export function wordsearch(words, size, dirs, seed) {
  let best = null;
  for (let att = 0; att < 30; att++) {
    const r = rng(seed + ':ws:' + att);
    const g = Array.from({ length: size }, () => Array(size).fill(null));
    const placements = [];
    for (const w of words.slice().sort((a, b) => b.length - a.length)) {
      if (w.length > size) continue;
      let ok = false;
      for (let t = 0; t < 400 && !ok; t++) {
        const [dy, dx] = dirs[Math.floor(r() * dirs.length)];
        const y = Math.floor(r() * size), x = Math.floor(r() * size);
        const ey = y + dy * (w.length - 1), ex = x + dx * (w.length - 1);
        if (ey < 0 || ey >= size || ex < 0 || ex >= size) continue;
        let fit = true;
        for (let k = 0; k < w.length; k++) { const c = g[y + dy * k][x + dx * k]; if (c && c !== w[k]) { fit = false; break; } }
        if (!fit) continue;
        for (let k = 0; k < w.length; k++) g[y + dy * k][x + dx * k] = w[k];
        placements.push({ w, y, x, dy, dx }); ok = true;
      }
    }
    if (!best || placements.length > best.placements.length) {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!g[y][x]) g[y][x] = FREQ[Math.floor(r() * FREQ.length)];
      best = { g, placements };
      if (placements.length === words.length) break;
    }
  }
  return best;
}

/* ---------------- cipher ---------------- */
const SYMS = ['Δ', 'Σ', 'Φ', 'Ψ', 'Ω', 'λ', 'π', 'θ', 'β', 'δ', 'ξ', 'μ', '†', '‡', '§', '¶', '∞', '◆', '●', '▲', '■', '★', '○', '△', '□', '◇', '☆'];
const ABC = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
export function cipher(seed) {
  const s = shuffle(SYMS, seed + ':ci');
  const map = {}; [...ABC].forEach((l, i) => { map[l] = s[i]; });
  return { map, ABC };
}

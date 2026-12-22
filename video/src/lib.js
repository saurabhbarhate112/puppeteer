// ---------------------------------------------------------------------------
// lib.js — maths, easing, noise, colour and drawing primitives
// ---------------------------------------------------------------------------
import { createCanvas, Path2D } from '@napi-rs/canvas';
export { createCanvas, Path2D };
export const W = 1920, H = 1080, TAU = Math.PI * 2, PI = Math.PI;

// --- maths -----------------------------------------------------------------
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const map = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c);
export const sin = Math.sin, cos = Math.cos, abs = Math.abs, min = Math.min, max = Math.max;
/** normalised progress of t in [a,b], clamped */
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const hyp = Math.hypot;

export function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const P = new Uint8Array(512); { const r = rng(7), p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const g1 = (h, x) => ((h & 15) / 7.5 - 1) * x;
const g2 = (h, x, y) => { const a = (h & 15) * TAU / 16; return cos(a) * x + sin(a) * y; };
/** 1D gradient noise ≈ [-1,1] */
export function noise(x, seed = 0) { x += seed * 17.31; const i = Math.floor(x), f = x - i, u = fade(f);
  return 2.2 * lerp(g1(P[i & 255], f), g1(P[(i + 1) & 255], f - 1), u); }
export function noise2(x, y) { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = fade(f), v = fade(g);
  const A = P[i & 255] + (j & 255), B = P[(i + 1) & 255] + (j & 255);
  return 1.4 * lerp(lerp(g2(P[A & 511], f, g), g2(P[B & 511], f - 1, g), u), lerp(g2(P[(A + 1) & 511], f, g - 1), g2(P[(B + 1) & 511], f - 1, g - 1), u), v); }
export const fbm = (x, seed = 0, o = 4) => { let s = 0, a = 1, n = 0; for (let i = 0; i < o; i++) { s += a * noise(x, seed + i * 3); n += a; a *= .5; x *= 2.03; } return s / n; };

// --- easing ----------------------------------------------------------------
export const E = {
  lin: t => t,
  in: t => t * t * t, out: t => 1 - (1 - t) ** 3,
  io: t => (t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  ioq: t => (t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  ios: t => .5 - .5 * cos(PI * t),
  in5: t => t ** 5, out5: t => 1 - (1 - t) ** 5,
  io5: t => (t < .5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2),
  outExpo: t => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)), inExpo: t => (t <= 0 ? 0 : 2 ** (10 * t - 10)),
  back: t => { if (t <= 0) return 0; const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
  inBack: t => { const c = 1.70158; return (c + 1) * t ** 3 - c * t ** 2; },
  elastic: t => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-9 * t) * sin((t * 9 - .75) * (TAU / 3)) + 1),
  bounce: t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + .75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + .9375; return n * (t -= 2.625 / d) * t + .984375; },
};
/** eased progress between two times */
export const ez = (t, a, b, e = E.io) => e(seg(t, a, b));
/** tween from v0 to v1 between times a,b */
export const tw = (t, a, b, v0, v1, e = E.io) => lerp(v0, v1, e(seg(t, a, b)));
/** in/hold/out envelope */
export const env = (t, a, b, c, d, e = E.ioq) => e(seg(t, a, b)) * (1 - e(seg(t, c, d)));
/** keyframes: [[t,v],[t,v,ease?],…] */
export function keys(t, ks) {
  if (t <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) { const [a, v] = ks[i - 1], [b, w, e] = ks[i]; return lerp(v, w, (e || E.io)((t - a) / (b - a))); }
  return ks[ks.length - 1][1];
}
/** damped spring impulse response: starts 0, settles 0, peak ≈ 1. Great for follow-through */
export const wob = (t, f = 3, d = 4) => (t <= 0 ? 0 : Math.exp(-d * t) * sin(t * f * TAU));
/** damped spring step 0 → 1 with overshoot */
export const spring = (t, f = 2.2, d = 5) => (t <= 0 ? 0 : 1 - Math.exp(-d * t) * cos(t * f * TAU));
/** blink amount (1=open, 0=closed), natural & deterministic */
export function blink(t, seed = 0) {
  const per = 2.9, k = Math.floor((t + seed * 1.37) / per);
  let o = 1;
  for (const j of [k - 1, k]) { const r = rng(j * 31 + Math.floor(seed * 977) + 5), t0 = j * per - seed * 1.37 + r() * 1.9 + .2;
    const dbl = r() < .22; for (const s of dbl ? [t0, t0 + .26] : [t0]) { const d = t - s; if (d > 0 && d < .19) o = min(o, d < .07 ? 1 - d / .07 : (d - .07) / .12); } }
  return o;
}

// --- colour ----------------------------------------------------------------
const cc = new Map();
export function rgb(c) { if (Array.isArray(c)) return c; let v = cc.get(c); if (v) return v;
  let h = c.slice(1); if (h.length === 3) h = [...h].map(x => x + x).join('');
  v = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); if (h.length === 8) v.push(parseInt(h.slice(6), 16) / 255); cc.set(c, v); return v; }
export const rgba = (c, a = 1) => { const v = rgb(c); return `rgba(${v[0] | 0},${v[1] | 0},${v[2] | 0},${clamp(a * (v[3] ?? 1)).toFixed(4)})`; };
export const mix = (a, b, t) => { a = rgb(a); b = rgb(b); t = clamp(t); return '#' + [0, 1, 2].map(i => Math.round(lerp(a[i], b[i], t)).toString(16).padStart(2, '0')).join(''); };
export const lighten = (c, t) => mix(c, '#ffffff', t), darken = (c, t) => mix(c, '#0b0620', t);
export const ramp = (cs, t) => { t = clamp(t) * (cs.length - 1); const i = min(cs.length - 2, Math.floor(t)); return mix(cs[i], cs[i + 1], t - i); };

// --- fills -----------------------------------------------------------------
const stops = (g, cs) => { cs.forEach((c, i) => Array.isArray(c) ? g.addColorStop(c[0], c[1]) : g.addColorStop(i / (cs.length - 1), c)); return g; };
export const lg = (x, x0, y0, x1, y1, ...cs) => stops(x.createLinearGradient(x0, y0, x1, y1), cs);
export const rg = (x, cx, cy, r0, r1, ...cs) => stops(x.createRadialGradient(cx, cy, r0, cx, cy, r1), cs);
export const bg = (x, ...cs) => { x.fillStyle = lg(x, 0, 0, 0, H, ...cs); x.fillRect(-W, -H, W * 3, H * 3 + 2); };

// --- path builders ---------------------------------------------------------
export const P2 = f => { const p = new Path2D(); f(p); return p; };
export const circ = (cx, cy, r) => P2(p => p.arc(cx, cy, max(0, r), 0, TAU));
export const ell = (cx, cy, rx, ry, a = 0) => P2(p => p.ellipse(cx, cy, max(0, rx), max(0, ry), a, 0, TAU));
export const rrect = (x, y, w, h, r) => P2(p => p.roundRect(x, y, w, h, r));
/** closed Catmull-Rom through points */
export function smooth(pts, closed = true, k = 1 / 6, p = new Path2D()) {
  const n = pts.length, g = i => closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)];
  p.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < (closed ? n : n - 1); i++) { const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2);
    p.bezierCurveTo(b[0] + (c[0] - a[0]) * k, b[1] + (c[1] - a[1]) * k, c[0] - (d[0] - b[0]) * k, c[1] - (d[1] - b[1]) * k, c[0], c[1]); }
  if (closed) p.closePath(); return p;
}
export const poly = pts => P2(p => { pts.forEach((q, i) => i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1])); p.closePath(); });
/** polygon with rounded corners */
export function rpoly(pts, r) { return P2(p => { const n = pts.length; for (let i = 0; i < n; i++) { const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], rr = b[2] ?? r;
  const u = hyp(a[0] - b[0], a[1] - b[1]), v = hyp(c[0] - b[0], c[1] - b[1]), q = min(rr, u / 2, v / 2);
  const s = [b[0] + (a[0] - b[0]) / u * q, b[1] + (a[1] - b[1]) / u * q], e = [b[0] + (c[0] - b[0]) / v * q, b[1] + (c[1] - b[1]) / v * q];
  i ? p.lineTo(...s) : p.moveTo(...s); p.quadraticCurveTo(b[0], b[1], ...e); } p.closePath(); }); }
/** organic wobbling blob */
export function blob(cx, cy, r, t = 0, amp = .08, n = 10, seed = 0, sx = 1, sy = 1) {
  const pts = []; for (let i = 0; i < n; i++) { const a = i / n * TAU, q = r * (1 + amp * noise(i * 1.7 + t, seed) + amp * .5 * sin(a * 2 + t * 1.3 + seed)); pts.push([cx + cos(a) * q * sx, cy + sin(a) * q * sy]); }
  return smooth(pts);
}
/** hill silhouette from noise. returns {p, y(x)} */
export function hills(x0, x1, base, amp, freq, seed, bottom = H + 400, step = 28, oct = 3) {
  const y = x => base - amp * (fbm(x * freq, seed, oct) * .5 + .5);
  const p = new Path2D(); p.moveTo(x0, bottom); for (let x = x0; x <= x1 + step; x += step) p.lineTo(x, y(x)); p.lineTo(x1 + step, bottom); p.closePath();
  return { p, y };
}

// --- drawing helpers -------------------------------------------------------
export const fill = (x, p, f) => { x.fillStyle = f; x.fill(p); };
export const stroke = (x, p, s, w, cap = 'round') => { x.strokeStyle = s; x.lineWidth = w; x.lineCap = cap; x.lineJoin = 'round'; x.stroke(p); };
export function at(x, tx, ty, r, sx, sy, f) { x.save(); x.translate(tx, ty); if (r) x.rotate(r); if (sx !== 1 || sy !== 1) x.scale(sx, sy); f(x); x.restore(); }
export function clip(x, p, f) { x.save(); x.clip(p); f(x); x.restore(); }
export function alpha(x, a, f) { if (a <= 0) return; if (a >= 1) return f(x); const o = x.globalAlpha; x.globalAlpha = o * a; f(x); x.globalAlpha = o; }
export function comp(x, mode, f) { const o = x.globalCompositeOperation; x.globalCompositeOperation = mode; f(x); x.globalCompositeOperation = o; }
/** flat-vector volume: base fill, soft shadow crescent opposite the light, highlight crescent toward it */
export function vol(x, p, base, o = {}) {
  const { dx = -.6, dy = -.8, d = 14, sh = .28, hi = .16, shc, hic, inner } = o;
  x.save(); x.clip(p);
  x.fillStyle = shc || darken(base, sh); x.fill(p);
  x.save(); x.translate(dx * d, dy * d); x.fillStyle = base; x.fill(p); x.restore();
  if (hi) { x.save(); const h = new Path2D(p); const q = new Path2D(); q.addPath(p); x.beginPath();
    // highlight = shape minus shape shifted away from light
    const m = new Path2D(p); const s = new Path2D(); s.addPath(p, { a: 1, b: 0, c: 0, d: 1, e: -dx * d * .55, f: -dy * d * .55 });
    m.op(s, 0 /* difference */); x.fillStyle = hic || lighten(base, hi); x.fill(m); x.restore(); }
  if (inner) inner(x);
  x.restore();
}
/** soft light */
export function glow(x, cx, cy, r, c, a = 1, mode = 'screen') { if (a <= 0 || r <= 0) return;
  comp(x, mode, () => { x.fillStyle = rg(x, cx, cy, 0, r, [0, rgba(c, a)], [.18, rgba(c, a * .62)], [.42, rgba(c, a * .24)], [.7, rgba(c, a * .06)], [1, rgba(c, 0)]); x.fillRect(cx - r, cy - r, r * 2, r * 2); }); }
/** stepped halo — the film's signature light: stacked translucent discs */
export function halo(x, cx, cy, r, c, a = .16, n = 4, t = 0) { comp(x, 'screen', () => { for (let i = n; i > 0; i--) { x.fillStyle = rgba(c, a * (1 - (i - 1) / n * .55)); x.beginPath(); x.arc(cx, cy, max(0, r * (i / n) ** 1.25 * (1 + .03 * sin(t * 2.1 + i * 1.3))), 0, TAU); x.fill(); } }); }
/** tapered limb along quadratic a→b→c with round caps; returns its path */
export function limb(x, a, b, c, w0, w1, col, o) { const n = 12, L = [], R = []; let d0, d1; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t;
    const px = u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], py = u * u * a[1] + 2 * u * t * b[1] + t * t * c[1];
    let dx = 2 * u * (b[0] - a[0]) + 2 * t * (c[0] - b[0]), dy = 2 * u * (b[1] - a[1]) + 2 * t * (c[1] - b[1]); const l = hyp(dx, dy) || 1; dx /= l; dy /= l; const w = lerp(w0, w1, t) / 2;
    if (!i) d0 = [dx, dy]; if (i === n) d1 = [dx, dy]; L.push([px - dy * w, py + dx * w]); R.push([px + dy * w, py - dx * w]); }
  const cap = (p, d, w, s) => [-.6, 0, .6].map(k => { const g = Math.atan2(d[1], d[0]) + (s > 0 ? -k : PI - k) ; return [p[0] + cos(g) * w / 2, p[1] + sin(g) * w / 2]; });
  const p = smooth([...L, ...cap(c, d1, w1, 1), ...R.reverse(), ...cap(a, d0, w0, -1)]);
  if (col) { if (o) vol(x, p, col, o); else fill(x, p, col); } return p; }
/** 2-bone IK → elbow position */
export function ik(a, c, l1, l2, dir = 1) { let dx = c[0] - a[0], dy = c[1] - a[1]; const d = clamp(hyp(dx, dy), abs(l1 - l2) + .1, l1 + l2 - .1); const ang = Math.atan2(dy, dx); const q = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)); return [a[0] + cos(ang + q * dir) * l1, a[1] + sin(ang + q * dir) * l1]; }

// --- particles -------------------------------------------------------------
/** deterministic drifting motes. o:{n,seed,x,y,w,h,vx,vy,r:[a,b],c,a,sway,tw} — wraps inside the box */
export function motes(x, t, o) { const { n = 60, seed = 1, x: X = 0, y: Y = 0, w = W, h = H, vx = 8, vy = -14, r = [1, 3], c = '#ffffff', a = .6, sway = 14, tw: k = 1, mode = 'screen' } = o; const q = rng(seed * 131 + 7);
  comp(x, mode, () => { for (let i = 0; i < n; i++) { const a0 = q(), b0 = q(), s = q(), z = q(), f = q(); const d = .4 + z * .9;
    const px = X + (((a0 * w + vx * t * d + sway * sin(t * (.4 + s) + s * 40)) % w) + w) % w, py = Y + (((b0 * h + vy * t * d + sway * .6 * cos(t * (.5 + f) + f * 30)) % h) + h) % h;
    const fl = .55 + .45 * sin(t * (1 + 2.2 * f) * k + f * 50); x.fillStyle = rgba(Array.isArray(c) && typeof c[0] === 'string' ? c[i % c.length] : c, a * fl * (.4 + .6 * z)); x.beginPath(); x.arc(px, py, lerp(r[0], r[1], z * z), 0, TAU); x.fill(); } }); }
export function stars(x, t, o = {}) { const { n = 260, seed = 3, w = W, h = H, x: X = 0, y: Y = 0, a = 1, r = 1.7 } = o; const q = rng(seed); for (let i = 0; i < n; i++) { const px = X + q() * w, py = Y + q() * h, z = q(), f = q(), c = q(); const k = (.45 + .55 * (.5 + .5 * sin(t * (.8 + f * 2.4) + f * 60)));
    x.fillStyle = rgba(c < .2 ? '#ffd9a8' : c < .4 ? '#a9d4ff' : '#ffffff', a * k * (.25 + .75 * z)); const s = r * (.45 + z * z * 1.1); x.beginPath(); x.arc(px, py, s, 0, TAU); x.fill();
    if (z > .965) { x.save(); x.translate(px, py); x.fillStyle = rgba('#ffffff', a * k * .8); const L = s * 6; x.beginPath(); x.moveTo(0, -L); x.quadraticCurveTo(0, 0, L, 0); x.quadraticCurveTo(0, 0, 0, L); x.quadraticCurveTo(0, 0, -L, 0); x.quadraticCurveTo(0, 0, 0, -L); x.fill(); x.restore(); } } }

// --- camera ----------------------------------------------------------------
/** 2.5D camera. layer(depth, fn): depth 0 = infinitely far, 1 = subject plane, >1 = foreground */
export function camera(x, { cx = W / 2, cy = H / 2, z = 1, r = 0, shake = 0, t = 0 }) {
  const sx = shake * noise(t * 13, 1) * 1.4, sy = shake * noise(t * 13, 2) * 1.4, sr = shake * .0006 * noise(t * 11, 3);
  return { cx, cy, z, layer(d, f) { x.save(); x.translate(W / 2, H / 2); x.rotate(r + sr); const s = 1 + (z - 1) * d; x.scale(s, s); x.translate(-(cx - W / 2) * d - W / 2 + sx * d, -(cy - H / 2) * d - H / 2 + sy * d); f(x); x.restore(); } };
}
// --- static layer cache ----------------------------------------------------
const cache = new Map();
/** draws fn once into an offscreen canvas (w×h, optional scale) and reuses the bitmap */
export function cached(key, w, h, f, s = 1) { let c = cache.get(key); if (!c) { c = createCanvas(Math.ceil(w * s), Math.ceil(h * s)); const g = c.getContext('2d'); g.scale(s, s); f(g); cache.set(key, c); if (cache.size > 60) cache.delete(cache.keys().next().value); } return c; }

/** Powers-of-ten camera: exponential zoom from (s0,p0) to (s1,p1) that never swims. k in [0,1] */
export function zoomCam(x, k, s0, p0, s1, p1, f, roll = 0) { const s = s0 * (s1 / s0) ** k, u = abs(s1 - s0) < 1e-9 ? k : (1 / s - 1 / s0) / (1 / s1 - 1 / s0); const c = [lerp(p0[0], p1[0], u), lerp(p0[1], p1[1], u)]; x.save(); x.translate(W / 2, H / 2); x.rotate(roll); x.scale(s, s); x.translate(-c[0], -c[1]); f(x, s, c); x.restore(); return { s, c }; }
/** cheap flame for crowds */
export function mini(x, cx, cy, s, t, seed = 0, gl = 1) { const f = 1 + .12 * noise(t * 5, seed), w = noise(t * 3, seed + 3) * s * .25; if (gl) { x.fillStyle = rgba('#FFB04A', .16 * gl); x.beginPath(); x.arc(cx, cy - s * .5, s * 2.6 * f, 0, TAU); x.fill(); } x.fillStyle = '#FF8A2B'; x.beginPath(); x.moveTo(cx + w, cy - s * 1.9 * f); x.bezierCurveTo(cx + s * .75, cy - s * .7, cx + s * .7, cy + s * .35, cx, cy + s * .35); x.bezierCurveTo(cx - s * .7, cy + s * .35, cx - s * .75, cy - s * .7, cx + w, cy - s * 1.9 * f); x.fill(); x.fillStyle = '#FFE9A8'; x.beginPath(); x.ellipse(cx, cy - s * .15, s * .32, s * .52, 0, 0, TAU); x.fill(); }

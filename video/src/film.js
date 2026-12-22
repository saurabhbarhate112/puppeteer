// film.js — edit decision list, transitions and finishing (bloom, grade, vignette, grain)
import { createCanvas, W, H, TAU, clamp, lerp, sin, cos, seg, E, rng, noise, rgba, rg, lg, P2, smooth, circ, glow, fill } from './lib.js';
import { flame } from './chars.js';
import { TOTAL } from './cues.js';
import { SHOTS } from './shots/index.js';
export const FPS = 60, FRAMES = TOTAL * FPS;
const mk = (w = W, h = H) => { const c = createCanvas(w, h); return [c, c.getContext('2d')]; };
const [ca, xa] = mk(), [cb, xb] = mk(), [cs, xs] = mk(480, 270), [cs2, xs2] = mk(480, 270);
const grains = [0, 1, 2, 3, 4].map(k => { const [c, x] = mk(512, 512), d = x.createImageData(512, 512), r = rng(k + 400); for (let i = 0; i < d.data.length; i += 4) { const v = 128 + (r() + r() + r() - 1.5) * 74; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } x.putImageData(d, 0, 0); return c; });

const reset = x => { x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'; x.filter = 'none'; };
const drawShot = (x, i, T) => { reset(x); const s = SHOTS[i], a = i ? SHOTS[i - 1].end : 0; x.fillStyle = '#07041A'; x.fillRect(0, 0, W, H); x.save(); s.draw(x, T, T - a, s.end - a); x.restore(); reset(x); };

// each transition: (x, A, B, k, T) — k runs 0→1 across the overlap
const TR = {
  fade: (x, A, B, k) => { x.drawImage(A, 0, 0); x.globalAlpha = E.ios(k); x.drawImage(B, 0, 0); },
  dip: (x, A, B, k, T, o) => { x.drawImage(k < .5 ? A : B, 0, 0); x.fillStyle = rgba(o.c || '#07041A', E.ios(k < .5 ? k * 2 : 2 - k * 2)); x.fillRect(0, 0, W, H); },
  flash: (x, A, B, k, T, o) => { x.drawImage(k < .35 ? A : B, 0, 0); x.fillStyle = rgba(o.c || '#FFF6DC', k < .35 ? E.in(k / .35) : 1 - E.out((k - .35) / .65)); x.fillRect(0, 0, W, H); },
  // circular reveal with a burning rim
  iris: (x, A, B, k, T, o) => { const [cx, cy] = o.p || [W / 2, H / 2], e = E.io(k), R = e * Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.08; x.drawImage(A, 0, 0); if (R < 1) return; const ring = P2(p => { for (let i = 0; i <= 90; i++) { const a = i / 90 * TAU, q = R * (1 + .025 * sin(a * 9 + T * 6) + .02 * sin(a * 5 - T * 4)); i ? p.lineTo(cx + cos(a) * q, cy + sin(a) * q) : p.moveTo(cx + cos(a) * q, cy + sin(a) * q); } p.closePath(); }); x.save(); x.clip(ring); x.drawImage(B, 0, 0); x.restore(); const w = 46 * sin(Math.PI * clamp(k * 1.02)); x.globalCompositeOperation = 'screen'; for (const [m, c, a] of [[2.6, '#FF6A2A', .3], [1.3, '#FFA63A', .6], [.45, '#FFF0C0', .95]]) { x.strokeStyle = rgba(o.c || c, a); x.lineWidth = w * m; x.stroke(ring); } x.globalCompositeOperation = 'source-over'; },
  // layered liquid curtain, three tones, leading edge ripples
  wipe: (x, A, B, k, T, o) => { const cs = o.cs || ['#FF7A2F', '#FFB638', '#FFE7A8'], dir = o.dir || 1; x.drawImage(A, 0, 0); const edge = (e, amp, s) => P2(p => { const X = lerp(-260, W + 260, e), n = 14; const px = i => dir > 0 ? X + amp * sin(i * .75 + T * 5 + s) + amp * .5 * sin(i * 1.7 - T * 3) : W - (X + amp * sin(i * .75 + T * 5 + s) + amp * .5 * sin(i * 1.7 - T * 3)); const pts = []; for (let i = -1; i <= n; i++) pts.push([px(i), i / (n - 1) * H]); p.moveTo(dir > 0 ? -400 : W + 400, -100); p.lineTo(pts[0][0], -100); for (let i = 1; i < pts.length; i++) p.quadraticCurveTo(pts[i - 1][0], pts[i - 1][1], (pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2); p.lineTo(dir > 0 ? -400 : W + 400, H + 200); p.closePath(); }); cs.forEach((c, i) => { x.fillStyle = c; x.fill(edge(E.io(clamp(k * 1.36 - i * .11)), 60, i * 1.6)); }); x.save(); x.clip(edge(E.io(clamp(k * 1.36 - .36)), 60, 5)); x.drawImage(B, 0, 0); x.restore(); },
  // whip pan with sampled motion blur
  whip: (x, A, B, k, T, o) => { const e = E.io5(k), v = Math.max(0, sin(Math.PI * k)) ** 2, n = 1 + Math.round(v * 11), d = o.dir || 1, vert = o.vert; for (let i = 0; i < n; i++) { const e2 = e + (n > 1 ? (i / (n - 1) - .5) * v * .16 : 0), off = -d * e2 * (vert ? H : W) * 1.0; x.globalAlpha = 1 / (i + 1); if (vert) { x.drawImage(A, 0, off); x.drawImage(B, 0, off + d * H); } else { x.drawImage(A, off, 0); x.drawImage(B, off + d * W, 0); } } x.globalAlpha = 1; },
  // fly-through zoom with radial blur
  zoom: (x, A, B, k, T, o) => { const [cx, cy] = o.p || [W / 2, H / 2], out = o.out, e = E.io(k), v = sin(Math.PI * k) ** 2, n = 1 + Math.round(v * 8); const put = (I, s, a) => { for (let i = 0; i < n; i++) { const q = s * (1 + (n > 1 ? i / (n - 1) * v * .24 : 0)); x.globalAlpha = a / (i + 1); x.setTransform(q, 0, 0, q, cx - cx * q, cy - cy * q); x.drawImage(I, 0, 0); } x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; }; const A1 = out ? 1 / (1 + e * 1.6) : 1 + e * e * 3.2, B1 = out ? 1 + (1 - e) * 1.8 : lerp(.62, 1, e); const b = E.ios(seg(k, .32, .68)); if (b < 1) put(A, Math.max(A1, out ? 1 : 0), 1); if (b > 0) put(B, Math.max(B1, 1) , b); },
};

function finish(x, T, look = {}) {
  const { bloom = .5, vig = .5, grain = .075 } = look;
  xs.globalCompositeOperation = 'copy'; xs.imageSmoothingQuality = 'medium'; xs.drawImage(x.canvas, 0, 0, 480, 270); xs.globalCompositeOperation = 'multiply'; xs.drawImage(cs, 0, 0); xs2.globalCompositeOperation = 'copy'; xs2.filter = 'blur(11px)'; xs2.drawImage(cs, 0, 0); xs2.filter = 'none';
  x.globalCompositeOperation = 'screen'; x.globalAlpha = bloom; x.drawImage(cs2, 0, 0, W, H); x.globalAlpha = 1;
  x.globalCompositeOperation = 'multiply'; x.fillStyle = rg(x, W / 2, H * .48, H * .5, W * .64, '#ffffff', rgba([lerp(255, 96, vig), lerp(255, 78, vig), lerp(255, 142, vig)], 1)); x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'overlay'; x.globalAlpha = grain; const f = Math.floor(T * 30), r = rng(f + 1), g = grains[f % 5], ox = -(r() * 512) | 0, oy = -(r() * 512) | 0; for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) x.drawImage(g, ox + i * 512, oy + j * 512); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
}
/** draw film time T (seconds) into x */
export function frame(x, T) {
  let i = SHOTS.findIndex(s => T < s.end); if (i < 0) i = SHOTS.length - 1; reset(x);
  for (const j of [i - 1, i]) { const s = SHOTS[j]; if (!s?.tr || j >= SHOTS.length - 1) continue; const [type, d, o = {}] = s.tr, a = s.end - d * (o.pre ?? .5), b = a + d; if (T >= a && T < b) { drawShot(xa, j, T); drawShot(xb, j + 1, T); TR[type](x, ca, cb, (T - a) / d, T, o); reset(x); finish(x, T, T < s.end ? s.look : SHOTS[j + 1].look); return; } }
  drawShot(x, i, T); finish(x, T, SHOTS[i].look);
  const fo = seg(T, TOTAL - .9, TOTAL - .12); if (fo > 0) { x.fillStyle = rgba('#000000', E.ioq(fo)); x.fillRect(0, 0, W, H); } const fi = 1 - seg(T, 0, .22); if (fi > 0) { x.fillStyle = rgba('#000000', fi); x.fillRect(0, 0, W, H); }
}

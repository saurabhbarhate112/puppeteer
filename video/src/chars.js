// ---------------------------------------------------------------------------
// chars.js — original character rigs. Everything is drawn procedurally.
// Convention: origin at the feet/base, y up is negative, `t` = global seconds.
// ---------------------------------------------------------------------------
import { Path2D, W, H, TAU, PI, clamp, lerp, sin, cos, abs, min, max, seg, hyp, rng, noise, E, blink, wob, rgba, mix, lighten, darken, lg, rg, circ, ell, rrect, smooth, poly, rpoly, blob, P2, fill, stroke, at, clip, alpha, comp, vol, glow, halo, limb, ik, noise2 } from './lib.js';

// --- the spark: the film's protagonist --------------------------------------
export const SPARK = { out: '#FF7A2F', mid: '#FFB638', core: '#FFF2C2', halo: '#FF9A3C' };
export function flamePath(s, t, seed = 0, k = 1, wind = 0) {
  const n = 9, L = [], R = [], h = s * 2.15 * k * (1 + .07 * noise(t * 3.1, seed + 9)), w = s * .82 * k;
  for (let i = 0; i <= n; i++) { const u = (i / n) ** 1.35, c = s * (.34 * noise(t * 2.3 - u * 1.5, seed) * u ** 1.6 + wind * u ** 1.5);
    const q = w * Math.pow(max(0, sin(PI * Math.pow(u, .54))), .74) * (1 + .09 * noise(t * 4 - u * 3, seed + 4)) * (i === n ? 0 : 1);
    L.push([c - q, -h * u + s * .42 * k]); R.push([c + q, -h * u + s * .42 * k]); }
  return smooth([...L, ...R.slice(1, -1).reverse()], true, .17);
}
/** o:{light, glowA, seed, wind, sparks} */
export function flame(x, cx, cy, s, t, o = {}) {
  const { light = 1, seed = 0, wind = 0, sparks = 1, haloA = .15, haloR = 5.2 } = o; if (s <= .05) return;
  const fl = 1 + .06 * noise(t * 5.3, seed + 2);
  if (light) { glow(x, cx, cy - s * .4, s * 13 * fl * light, SPARK.halo, .5 * min(1, light)); if (haloA) halo(x, cx, cy - s * .35, s * haloR * fl, SPARK.halo, haloA, 3, t + seed); }
  at(x, cx, cy, 0, 1, 1, () => {
    fill(x, flamePath(s, t, seed, 1, wind), lg(x, 0, s * .4, 0, -s * 1.7, '#FF5A2A', SPARK.out, '#FF9A35'));
    x.save(); x.translate(0, s * .1); fill(x, flamePath(s, t + .13, seed + 1, .7, wind * .8), lg(x, 0, s * .3, 0, -s * 1.2, '#FFA62E', '#FFD04A'));
    x.translate(0, s * .1); fill(x, flamePath(s, t + .3, seed + 2, .42, wind * .6), SPARK.core); x.restore(); });
  if (sparks) { const r = rng(seed + 77); comp(x, 'screen', () => { for (let i = 0; i < 7; i++) { const p = r() * 2, sp = .5 + r() * .5, q = ((t * sp + p) % 1.6) / 1.6, a = r() * TAU; const px = cx + s * (.4 * cos(a) + noise(t * .9 + i, seed + i) * q * 1.5) + wind * s * q * 2, py = cy - s * (.5 + q * 4.4);
    x.fillStyle = rgba('#FFC35A', (1 - q) * .9 * min(1, q * 6)); x.beginPath(); x.arc(px, py, s * .075 * (1 - q * .6), 0, TAU); x.fill(); } }); }
}
/** ember seen through a chest */
export function ember(x, cx, cy, s, t, a = 1, seed = 0) { alpha(x, a, () => { const b = 1 + .1 * sin(t * 2.6 + seed); glow(x, cx, cy, s * 7 * b, SPARK.halo, .75); halo(x, cx, cy, s * 2.3 * b, '#FFB04A', .3, 3, t + seed); flame(x, cx, cy + s * .25, s * .82, t, { light: 0, seed, sparks: 0 }); }); }

// --- eyes --------------------------------------------------------------------
export function dotEye(x, ex, ey, rx, ry, open, look = [0, 0], col = '#2A1638') {
  if (open < .16) { x.save(); x.translate(ex, ey + ry * .15); stroke(x, P2(p => { p.moveTo(-rx * 1.15, 0); p.quadraticCurveTo(0, ry * .32, rx * 1.15, 0); }), col, rx * .55); x.restore(); return; }
  fill(x, ell(ex, ey, rx, ry * open), col); clip(x, ell(ex, ey, rx, ry * open), () => { fill(x, circ(ex - rx * .22 + look[0] * rx * .3, ey - ry * .38 + look[1] * ry * .15, rx * .42), '#fff'); fill(x, circ(ex + rx * .35 + look[0] * rx * .2, ey + ry * .42, rx * .2), 'rgba(255,255,255,.55)'); });
}
export function bigEye(x, ex, ey, r, open, look = [0, 0], o = {}) {
  const { iris = '#6B3FA0', lid = '#8a5a44', white = '#FFF8EC', pup = .5, ring = 0 } = o; if (ring) fill(x, circ(ex, ey, r * (1 + ring)), o.ringc || darken(lid, .25));
  const c = circ(ex, ey, r); fill(x, c, white); clip(x, c, () => { x.fillStyle = 'rgba(60,20,90,.16)'; x.fill(ell(ex, ey - r * 1.05, r * 1.3, r * .9)); const px = ex + look[0] * r * .42, py = ey + look[1] * r * .42; fill(x, circ(px, py, r * .68), iris); fill(x, circ(px, py, r * pup), '#1D0F2B'); fill(x, circ(px - r * .2, py - r * .26, r * .2), '#fff'); fill(x, circ(px + r * .24, py + r * .24, r * .09), 'rgba(255,255,255,.7)');
    if (open < 1) { const L = r * 2.1 * (1 - open); fill(x, P2(p => { p.moveTo(ex - r * 1.2, ey - r * 1.2); p.lineTo(ex + r * 1.2, ey - r * 1.2); p.lineTo(ex + r * 1.2, ey - r + L); p.quadraticCurveTo(ex, ey - r + L + r * .3, ex - r * 1.2, ey - r + L); }), lid); } });
}
export function mouthShape(x, mx, my, w, kind, col = '#5B2238', o = {}) {
  const s = o.lw || w * .22; const curve = (k, ww = w) => stroke(x, P2(p => { p.moveTo(mx - ww, my); p.quadraticCurveTo(mx, my + k, mx + ww, my); }), col, s);
  if (kind === 'smile') curve(w * .85); else if (kind === 'flat') curve(0, w * .7); else if (kind === 'sad') { my += w * .4; curve(-w * .8); } else if (kind === 'smirk') stroke(x, P2(p => { p.moveTo(mx - w * .7, my + w * .1); p.quadraticCurveTo(mx + w * .2, my + w * .45, mx + w, my - w * .35); }), col, s);
  else if (kind === 'wavy') stroke(x, P2(p => { p.moveTo(mx - w, my); p.quadraticCurveTo(mx - w * .5, my - w * .5, mx, my); p.quadraticCurveTo(mx + w * .5, my + w * .5, mx + w, my); }), col, s);
  else if (kind === 'o') { fill(x, ell(mx, my + w * .2, w * .45, w * .6), col); fill(x, ell(mx, my + w * .5, w * .25, w * .2), '#FF7C7C'); }
  else if (kind === 'grin' || kind === 'open') { const d = kind === 'grin' ? w * 1.05 : w * 1.5; const p = P2(p => { p.moveTo(mx - w, my - w * .1); p.quadraticCurveTo(mx, my + w * .12, mx + w, my - w * .1); p.bezierCurveTo(mx + w * .95, my + d * .85, mx - w * .95, my + d * .85, mx - w, my - w * .1); }); fill(x, p, col); clip(x, p, () => { fill(x, ell(mx, my + d * .85, w * .7, d * .42), '#FF7C7C'); fill(x, rrect(mx - w * .8, my - w * .4, w * 1.6, w * .52, w * .1), '#fff'); }); }
}

// --- people --------------------------------------------------------------------
export const YOU = { skin: '#E8A074', hair: '#40214F', top: '#1BA39C', pants: '#3A3470', shoe: '#FFD166', scarf: '#FF5D6C', style: 'you' };
/** walk/run cycle → pose fragment. ph in cycles */
export function gait(ph, o = {}) { const { stride = 62, lift = 34, swing = 58, bob = 9 } = o; const a = ph * TAU;
  const foot = p => { const c = cos(p), s = sin(p); return [c * stride, s > 0 ? -s * lift : 0]; };
  return { footL: foot(a), footR: foot(a + PI), handL: [-20 - cos(a) * swing, -118 - abs(cos(a)) * 14], handR: [20 + cos(a) * swing, -118 - abs(cos(a)) * 14], hop: abs(sin(a)) * bob, lean: o.lean ?? .06, walk: true }; }
function hairBack(x, st, c, t) {
  if (st === 'long') vol(x, smooth([[-84, -20], [-90, 60], [-70, 118 + 3 * sin(t * 1.7)], [0, 122], [70, 118 + 3 * sin(t * 1.7 + .4)], [90, 60], [84, -20], [0, -80]]), darken(c, .2), { sh: .2 });
  if (st === 'bun') { vol(x, circ(6, -98, 34), c, { d: 9 }); }
  if (st === 'wild') vol(x, smooth([[-92, 10], [-104, -40], [-70, -92], [0, -110], [72, -92], [104, -38], [94, 22], [98, 70 + 2 * sin(t * 2)], [50, 92], [-50, 92], [-98, 68 + 2 * sin(t * 2 + 1)]]), darken(c, .16), { sh: .2 });
}
function hairFront(x, st, c, t, tx) {
  const o = { d: 9, sh: .25, hi: .14 }; const w = 2.5 * sin(t * 1.9);
  if (st === 'you') { vol(x, smooth([[-82, 6], [-86, -38], [-58, -80], [-8, -92], [46, -84], [82, -46], [83, 4], [70, -14], [58 + tx, -46], [32 + tx, -37], [4 + tx, -53], [-28 + tx, -37], [-54 + tx, -48], [-70, -14]]), c, o); // cowlick
    vol(x, P2(p => { p.moveTo(-20, -84); p.bezierCurveTo(-16, -112, 14 + w, -122, 34 + w * 1.6, -112); p.bezierCurveTo(16 + w, -108, 12, -98, 16, -82); }), c, { ...o, d: 4 }); }
  if (st === 'long' || st === 'bun') vol(x, smooth([[-83, 14], [-86, -36], [-54, -80], [0, -90], [54, -80], [86, -36], [83, 14], [70, -20], [26 + tx, -52], [-22 + tx, -38], [-66, -14]]), c, o);
  if (st === 'wild') vol(x, smooth([[-86, 10], [-94, -40], [-60, -88], [-10, -98], [50, -92], [92, -44], [86, 10], [66, -22], [44 + tx, -30], [22 + tx, -18], [0 + tx, -34], [-24 + tx, -20], [-48 + tx, -34], [-68, -14]]), c, o);
  if (st === 'baby') vol(x, P2(p => { p.moveTo(-14, -76); p.bezierCurveTo(-10, -104, 26 + w, -108, 24 + w, -88); p.bezierCurveTo(16, -96, 6, -92, 12, -76); }), c, { d: 3 });
  if (st === 'bald') { vol(x, smooth([[-86, 22], [-90, -14], [-74, -30], [-68, 0]]), c, { d: 5 }); vol(x, smooth([[86, 22], [90, -14], [74, -30], [68, 0]]), c, { d: 5 }); }
}
export function head(x, o) {
  const { t, seed = 0, skin, hair, style, look = [0, 0], mouth = 'smile', brow = 0, browTilt = 0, eyes = 1, beard, hat, blush = .5, wide = 0 } = o;
  const tx = look[0] * 13, ty = look[1] * 8, op = eyes * blink(t, seed);
  hairBack(x, style, hair, t);
  for (const s of [-1, 1]) vol(x, ell(s * 80 - tx * .5, 14 + ty * .3, 15, 19), skin, { d: 5 }); // ears
  const face = smooth([[-80, 0], [-72, -52], [-36, -80], [0, -85], [36, -80], [72, -52], [80, 0], [74, 44], [42, 74], [0, 80], [-42, 74], [-74, 44]]);
  vol(x, face, skin, { d: 15, sh: .17, shc: mix(skin, '#A33C6A', .32), hi: .13 });
  clip(x, face, () => { for (const s of [-1, 1]) { x.fillStyle = rgba('#FF5B6E', .3 * blush); x.fill(ell(tx + s * 48, 32 + ty, 17, 11)); } });
  // features ride on a virtual sphere: x-scale compresses as the head turns
  for (const s of [-1, 1]) { const ex = tx * 1.25 + s * (33 - abs(tx) * .15 * (Math.sign(tx) === s ? 1 : 0)), ey = 6 + ty; dotEye(x, ex, ey, 10.5 + wide * 2, 16.5 + wide * 4, op, look);
    x.save(); x.translate(ex, ey - 28 - brow * 8); x.rotate(s * (.1 - browTilt * .38)); stroke(x, P2(p => { p.moveTo(-13, 2); p.quadraticCurveTo(0, -5, 13, 2); }), darken(hair, .05), 7.5); x.restore(); }
  fill(x, ell(tx * 1.55, 25 + ty, 8, 5.5), mix(skin, '#B8435F', .36));
  mouthShape(x, tx * 1.3, 45 + ty, 14, mouth);
  if (beard) { vol(x, smooth([[-78, 8], [-74, 52], [-44, 92], [0, 106], [44, 92], [74, 52], [78, 8], [60, 34], [30 + tx, 34 + ty], [tx, 38 + ty], [-30 + tx, 34 + ty], [-60, 34]]), hair, { d: 10 }); mouthShape(x, tx * 1.3, 54 + ty, 11, mouth); }
  hairFront(x, style, hair, t, tx * .5);
  if (hat) hat(x, tx, ty);
}
export const partyHat = (c1 = '#FF5D6C', c2 = '#FFD166') => (x, tx) => at(x, 14 + tx * .3, -78, .16, 1, 1, () => { const p = rpoly([[-40, 8], [0, -98, 6], [40, 8]], 10); vol(x, p, c1, { d: 10, inner: () => { for (let i = 0; i < 4; i++) stroke(x, P2(q => { q.moveTo(-60, 10 - i * 30); q.lineTo(60, -22 - i * 30); }), c2, 9); } }); vol(x, blob(0, -96, 17, 0, .16, 9, 3), '#FFF1D0', { d: 5 }); });
/** full figure */
export function person(x, o) {
  const p = { ...YOU, t: 0, seed: 0, look: [0, 0], lean: 0, hop: 0, sq: 0, tilt: 0, ember: 1, headS: 1, legL: 88, ...o };
  const { t, top, pants, skin, shoe, scarf } = p; const br = sin(t * 2.1 + p.seed) * .5 + .5, hipY = -p.legL - (p.sit ? 0 : 0) + (p.hipDy || 0);
  const fl = p.footL || [-30, 0], fr = p.footR || [30, 0], sq = p.sq; x.save(); x.translate(0, -p.hop); x.scale(1 + sq * .5, 1 - sq);
  const legs = (f, s, back) => { const h = [s * 27, hipY + 4]; const k = ik(h, [f[0], f[1] - 16 + p.hop * (p.walk ? 1 : 0)], p.legL * (p.walk ? .5 : .405), p.legL * (p.walk ? .5 : .405), p.kneeDir ? p.kneeDir * -1 : (p.walk ? -1 : -s)); const F = [f[0], f[1] + p.hop * (p.walk ? 1 : 0)]; limb(x, h, k, [F[0], F[1] - 18], 45, 32, back ? darken(pants, .18) : pants, { d: 7, sh: .2, hi: .1 });
    const d = p.walk ? 1 : s * .35 + (p.look[0] * .3); at(x, F[0], F[1], p.footRot?.[s > 0 ? 1 : 0] || 0, 1, 1, () => { vol(x, smooth([[-20, -3], [-20, -22], [-4, -32], [14 + d * 8, -23], [28 + d * 8, -9], [26 + d * 8, 0], [0, 1]]), back ? darken(shoe, .18) : shoe, { d: 6 }); }); };
  legs(fl, -1, p.walk); legs(fr, 1, false);
  x.save(); x.translate(0, hipY); x.rotate(p.lean); x.scale(1, 1 + br * .012);
  const shY = -112 - br * 2, HL = p.handL || [-62, -8], HR = p.handR || [62, -8];
  const toL = (h) => { const c = cos(-p.lean), s = sin(-p.lean), X = h[0], Y = h[1] - hipY; return p.handL && p.absHands !== false ? [X * c - Y * s, X * s + Y * c] : h; };
  const arm = (h, s, back) => { const S = [s * 49, shY + 12], ed = p.elbow?.[s > 0 ? 1 : 0], up = ed == null ? clamp((S[1] + 40 - h[1]) / 60) : ed, e0 = ik(S, h, 60, 58, -s), e1 = ik(S, h, 60, 58, s), e = [lerp(e0[0], e1[0], up), lerp(e0[1], e1[1], up)]; limb(x, S, e, h, 33, 25, back ? darken(top, .2) : top, { d: 6, sh: .22, hi: .1 });
    const g = Math.atan2(h[1] - e[1], h[0] - e[0]); at(x, h[0] + cos(g) * 8, h[1] + sin(g) * 8, g, 1, 1, () => { fill(x, limb(null, [2, 0], [8, -s * 12], [13, -s * 15], 11, 9), back ? darken(skin, .12) : skin); vol(x, ell(4, 0, 18, 15.5), back ? darken(skin, .12) : skin, { d: 5, sh: .16, shc: mix(skin, '#A33C6A', .3) }); }); };
  const hl = p.handL ? toL(HL) : HL, hr = p.handR ? toL(HR) : HR; const front = p.armsFront ?? !p.walk;
  if (!front || p.backL) arm(hl, -1, true);
  if (p.hood !== false) vol(x, smooth([[-56, -118], [-48, -142], [0, -150], [48, -142], [56, -118], [0, -96]]), darken(top, .22), {});
  const torso = smooth([[-55, -4], [-60, -40], [-57, -92], [-40, -124], [0, -132], [40, -124], [57, -92], [60, -40], [55, -4], [30, 7], [-30, 7]]);
  vol(x, torso, top, { d: 16, sh: .24, hi: .12, inner: () => { if (p.coat) p.coat(x, t); else { fill(x, rrect(-70, -10, 140, 30, 4), darken(top, .16)); stroke(x, P2(q => { q.moveTo(-30, -18); q.lineTo(-22, -48); q.lineTo(22, -48); q.lineTo(30, -18); }), darken(top, .16), 5); } } });
  if (p.ember) ember(x, p.emberX || 0, -76, 15 * (p.emberS || 1), t, p.ember, p.seed);
  if (!front && !p.backL) { } if (front && !p.backL) arm(hl, -1); 
  if (scarf) { const a = p.wind || 0, w0 = noise(t * 1.4, p.seed) * 10 + a * 46, w1 = noise(t * 1.4 - .5, p.seed + 1) * 16 + a * 96;
    limb(x, [-26, -118], [-34 + w0 * .6, -92 - abs(a) * 10], [-30 + w1, -60 - abs(a) * 34], 24, 19, darken(scarf, .14), { d: 6 }); vol(x, smooth([[-52, -122], [-44, -138], [0, -142], [44, -138], [52, -122], [40, -106], [0, -100], [-40, -106]]), scarf, { d: 8 }); }
  at(x, 0, -124, p.tilt - p.lean * .5, p.headS, p.headS, () => { x.translate((p.look[0]) * 4, -72 - br * 1.5); head(x, p); });
  arm(hr, 1); if (p.over) p.over(x, { hl, hr });
  x.restore(); x.restore();
}
export const fur = (c1, c2) => (x) => { for (let i = 0; i < 26; i++) { const r = rng(i + 3), a = r() * 140 - 70, b = -r() * 130; stroke(x, P2(p => { p.moveTo(a, b); p.lineTo(a - 4, b + 13); }), i % 2 ? c1 : c2, 5); } fill(x, smooth([[-80, 0], [-50, -14], [-30, -2], [-8, -15], [14, -2], [36, -14], [56, -1], [80, -12], [80, 40], [-80, 40]]), c2); };

// --- candle folk ---------------------------------------------------------------
/** o:{h,w,c,lit(0-1),look,mouth,lean,eyes,melt} origin = base; returns wick tip in parent space */
export function candle(x, o) {
  const { t, seed = 0, h = 220, w = 92, c = '#F7E7CF', lit = 1, look = [0, 0], mouth = 'smile', lean = 0, eyes = 1, melt = 0, brow = 0, face = 1, fs = 26, light = 1, arms, wind = 0 } = o;
  const hh = h * (1 - melt * .55) * (1 + .008 * sin(t * 2.3 + seed)), ww = w * (1 + melt * .35) / 2; const bend = u => lean * u * u * hh; // bends like rubber
  const P = (a, b) => { const u = -b / hh, k = 2 * lean * u; return [a + bend(u) , b + a * k * .45]; };
  const r = rng(seed + 11), L = [], R = [], n = 7; for (let i = 0; i <= n; i++) { const u = i / n, b = -hh * u; L.push(P(-ww * (1 + .02 * sin(u * 9 + seed)), b)); R.push(P(ww * (1 + .02 * sin(u * 8 + seed + 2)), b)); }
  // wax pool
  vol(x, smooth([[-ww * (1.35 + melt * .7), 2], [-ww * 1.2, -13 - melt * 9], [0, -17 - melt * 14], [ww * 1.2, -12 - melt * 9], [ww * (1.4 + melt * .6), 2], [0, 7]]), darken(c, .06), { d: 5 });
  const tl = L[n], tr = R[n]; const body = new Path2D(); body.moveTo(...L[0]); for (let i = 1; i <= n; i++) body.lineTo(...L[i]); body.quadraticCurveTo((tl[0] + tr[0]) / 2, (tl[1] + tr[1]) / 2 - 16, tr[0], tr[1]); for (let i = n; i >= 0; i--) body.lineTo(...R[i]); body.closePath();
  vol(x, body, c, { d: ww * .42, sh: .2, shc: mix(c, '#8C4A8F', .34), hi: .3, inner: () => { if (lit > 0) { const [ax, ay] = P(0, -hh); x.fillStyle = rg(x, ax, ay, 0, hh * .75, [0, rgba('#FFC45E', .85 * lit)], [.5, rgba('#FF9A4A', .32 * lit)], [1, rgba('#FF9A4A', 0)]); x.fillRect(ax - hh, ay - 40, hh * 2, hh + 80); } } });
  for (let i = 0; i < 4; i++) { const a = lerp(-ww * .85, ww * .85, (i + .4 * r()) / 3.4), len = (.1 + r() * .22) * hh * (1 + melt * .8); const p0 = P(a, -hh + 1), p1 = P(a, -hh + len); limb(x, p0, [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2], p1, 13, 18, lighten(c, .22), { d: 4, shc: mix(c, '#8C4A8F', .2) }); }
  const [wx, wy] = P(0, -hh - 8), tip = [wx + lean * 20, wy - 26]; stroke(x, P2(p => { p.moveTo(wx, wy + 8); p.quadraticCurveTo(wx, wy - 14, tip[0], tip[1]); }), '#4B2A48', 6);
  if (face) { const [fx, fy] = P(0, -hh * .56); x.save(); x.translate(fx + look[0] * ww * .22, fy + look[1] * 8); x.rotate(lean * .7); const op = eyes * blink(t, seed); for (const s of [-1, 1]) { dotEye(x, s * ww * .42, 0, 8.4 * fs / 26, 13 * fs / 26, op, look, '#4A2140'); x.fillStyle = 'rgba(255,90,110,.28)'; x.fill(ell(s * ww * .68, fs * .8, fs * .36, fs * .24)); if (brow) stroke(x, P2(p => { p.moveTo(s * ww * .42 - 9, -fs * .95 - brow * 5 - s * 2.6); p.lineTo(s * ww * .42 + 9, -fs * .95 - brow * 5 + s * 2.6); }), '#4A2140', 5); } mouthShape(x, 0, fs * .95, fs * .4, mouth, '#6B2745'); x.restore(); }
  if (arms) for (const [s, hx, hy] of arms) { const a = P(s * ww * .92, -hh * .42), e = [(a[0] + hx) / 2 + s * 10, (a[1] + hy) / 2 + 16]; limb(x, a, e, [hx, hy], 11, 9, darken(c, .1)); vol(x, circ(hx, hy, 10), c, { d: 3 }); }
  if (lit > 0) flame(x, tip[0], tip[1] - 6, 30 * lit * (o.fs2 || 1), t, { seed, light, wind });
  return tip;
}
export function smoke(x, cx, cy, t, age, o = {}) { const { c = '#B9A8D8', s = 1, a = .5 } = o; if (age <= 0) return; for (let i = 0; i < 9; i++) { const q = age * .55 - i * .11; if (q <= 0 || q > 1) continue; x.fillStyle = rgba(c, a * (1 - q) * min(1, q * 8)); x.beginPath(); x.arc(cx + s * 26 * noise(q * 3 + i * .1, 3 + i % 3) * q * 2, cy - s * 190 * q, s * (5 + 24 * q), 0, TAU); x.fill(); } }

// --- the Reaper (baffled middle management) -----------------------------------
export function reaper(x, o) { const { t, look = [0, 0], mouth = 'flat', brow = 0, handL = [-60, -150], handR = [70, -150], bob = 1, tilt = 0, page = 0 } = o; const c = '#3B2A63', y = bob * 10 * sin(t * 1.8);
  x.fillStyle = 'rgba(20,8,48,.35)'; x.fill(ell(0, 6, 120 - y, 15)); x.save(); x.translate(0, -26 + y);
  // ragged floating robe
  const hem = []; for (let i = 0; i <= 8; i++) { const u = i / 8; hem.push([lerp(118, -118, u) + 6 * noise(t * 1.1 + i, 2), (i % 2 ? -26 : 8) + 7 * sin(t * 2.4 + i * 1.1)]); }
  vol(x, smooth([[-72, -200], [-92, -120], ...hem.reverse(), [92, -120], [72, -200], [0, -236]], true, .15), c, { d: 24, sh: .34, hi: .12 });
  const arm = (h, s) => { const S = [s * 62, -186], e = ik(S, h, 62, 60, s); limb(x, S, e, h, 40, 50, mix(c, '#5a43a0', .35), { d: 8, sh: .3 }); const g = Math.atan2(h[1] - e[1], h[0] - e[0]); at(x, h[0], h[1], g, 1, 1, () => { fill(x, ell(6, 0, 10, 22), darken(c, .4)); for (const k of [-1, 0, 1]) stroke(x, P2(p => { p.moveTo(8, k * 8); p.lineTo(26, k * 7.5); }), '#F3EBDD', 7.5); }); };
  arm(handL, -1);
  at(x, 0, -212, tilt, 1, 1, () => { vol(x, smooth([[-96, 30], [-100, -44], [-64, -108], [2, -138], [66, -106], [100, -42], [94, 32], [50, 62], [-50, 62]]), c, { d: 18, sh: .3, hi: .14 }); vol(x, smooth([[0, -132], [30, -156 + 3 * sin(t * 2)], [64, -148 + 5 * sin(t * 2 - .5)], [48, -124], [40, -108]]), c, { d: 5 });
    fill(x, smooth([[-74, 22], [-76, -34], [-48, -80], [0, -96], [48, -80], [76, -34], [72, 22], [40, 48], [-40, 48]]), '#1A0F38');
    const tx = look[0] * 9, ty = look[1] * 7; at(x, tx, ty - 6, 0, 1, 1, () => { vol(x, smooth([[-56, -8], [-52, -50], [0, -72], [52, -50], [56, -8], [40, 18], [32, 40], [0, 46], [-32, 40], [-40, 18]]), '#F3EBDD', { d: 10, shc: '#CBB5D6', hi: .5 });
      for (const s of [-1, 1]) { const ex = s * 25 + tx * .3; fill(x, ell(ex, -12, 16, 20), '#2A1646'); fill(x, circ(ex + look[0] * 5, -11 + look[1] * 6, 5.5 * max(.1, blink(t, 4))), '#8DF3E4'); stroke(x, P2(p => { p.moveTo(ex - 14, -42 - brow * 9 - s * brow * 5); p.lineTo(ex + 14, -42 - brow * 9 + s * brow * 5); }), '#CBB5D6', 7); }
      fill(x, rpoly([[-5, 14], [0, 4], [5, 14]], 2), '#2A1646'); if (mouth === 'o') fill(x, ell(tx * .3, 30, 7, 8), '#2A1646'); else { const k = mouth === 'sad' ? -8 : mouth === 'smile' ? 8 : 0; stroke(x, P2(p => { p.moveTo(-18, 29); p.quadraticCurveTo(0, 29 + k, 18, 29); }), '#2A1646', 4); for (const q of [-9, 0, 9]) stroke(x, P2(p => { p.moveTo(q, 25 + k * .4); p.lineTo(q, 33 + k * .4); }), '#2A1646', 2.6); } }); });
  if (o.hold) o.hold(x, handL, handR); arm(handR, 1); if (o.holdFront) o.holdFront(x, handL, handR); x.restore(); }

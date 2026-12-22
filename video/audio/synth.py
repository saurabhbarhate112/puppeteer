"""synth.py — tiny audio toolkit: MIDI->SoundFont stems, numpy synths, sound-effect generators, reverb."""
import os, re, struct, subprocess, hashlib
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, sosfiltfilt, fftconvolve, resample_poly
SR = 48000; TOTAL = 120.0; N = int(SR * (TOTAL + 4)); TAU = 2 * np.pi
SF2 = os.environ.get("SOUNDFONT", "/usr/share/sounds/sf2/FluidR3_GM.sf2")
R = np.random.default_rng(7)
db = lambda x: 10 ** (x / 20)
_pc = dict(C=0, D=2, E=4, F=5, G=7, A=9, B=11)
def n(s):
    m = re.match(r"([A-G])([#b]?)(-?\d)", s); return _pc[m[1]] + {"#": 1, "b": -1, "": 0}[m[2]] + 12 * (int(m[3]) + 1)
def ns(s): return [n(k) for k in s.split()]
hz = lambda p: 440 * 2 ** ((p - 69) / 12)

# ---- filters / envelopes ---------------------------------------------------------------------------------------
def flt(x, kind, f, order=2):
    return sosfilt(butter(order, f, kind, fs=SR, output="sos"), x, axis=0)
lp = lambda x, f, o=2: flt(x, "low", f, o)
hp = lambda x, f, o=2: flt(x, "high", f, o)
bp = lambda x, a, b, o=2: flt(x, "band", [a, b], o)
tt = lambda d: np.arange(int(d * SR)) / SR
def wob(r, L, step):  # slow random modulation
    k = np.arange(0, L + step, step); return np.interp(np.arange(L), k, r.standard_normal(len(k)))
noise = lambda d: R.standard_normal(int(d * SR))
def ar(d, a, r):  # attack / release envelope with cosine edges
    k = np.ones(int(d * SR)); A, B = max(1, int(a * SR)), max(1, int(r * SR)); A = min(A, len(k)); B = min(B, len(k))
    k[:A] *= .5 - .5 * np.cos(np.linspace(0, np.pi, A)); k[-B:] *= .5 + .5 * np.cos(np.linspace(0, np.pi, B)); return k
def curve(pts, L=N):
    t = np.arange(L) / SR; return np.interp(t, [p[0] for p in pts], [p[1] for p in pts])
def sweep_noise(d, f0, f1, q=.5, shape=None):
    """band of noise whose centre glides f0 -> f1 (overlap-add of filtered grains)"""
    L = int(d * SR); out = np.zeros(L + 4096); g = 2048; w = np.hanning(g)
    for i in range(0, L, g // 2):
        u = i / L; f = f0 * (f1 / f0) ** (shape(u) if shape else u); a, b = max(25, f * (1 - q)), min(SR * .46, f * (1 + q))
        out[i:i + g] += sosfiltfilt(butter(1, [a, b], "band", fs=SR, output="sos"), R.standard_normal(g)) * w
    return out[:L] / (np.std(out[:L]) + 1e-9) * .25

# ---- MIDI stems ------------------------------------------------------------------------------------------------
def _vlq(v):
    b = [v & 127]; v >>= 7
    while v: b.append((v & 127) | 128); v >>= 7
    return bytes(reversed(b))
def write_midi(path, notes, prog, cc=None, drum=False):
    tk = 10000 * 2; ch = 9 if drum else 0; ev = [(0, 0, bytes([0xC0 | ch, prog]))]  # 120 bpm, 10000 ticks per beat
    for t, d, p, v in notes:
        ev.append((int(t * tk), 2, bytes([0x90 | ch, int(p), int(np.clip(v, 1, 127))]))); ev.append((int((t + d) * tk), 1, bytes([0x80 | ch, int(p), 0])))
    if cc:
        for t in np.arange(0, TOTAL + 2, .03):
            ev.append((int(t * tk), 0, bytes([0xB0 | ch, 11, int(np.clip(np.interp(t, *zip(*cc)), 0, 1) * 127)])))
    ev.sort(key=lambda e: (e[0], e[1])); body = b""; last = 0
    for t, _, b in ev: body += _vlq(max(0, t - last)) + b; last = max(last, t)
    body += _vlq(int(tk * 3)) + b"\xff\x2f\x00"
    open(path, "wb").write(b"MThd" + struct.pack(">IHHH", 6, 0, 1, 10000) + b"MTrk" + struct.pack(">I", len(body)) + body)
def render_midi(path):
    out = path[:-4] + ".wav"
    subprocess.run(["fluidsynth", "-ni", "-q", "-g", "0.6", "-r", str(SR), "-R", "0", "-C", "0", "-T", "wav", "-O", "s24", "-F", out, SF2, path], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    a, _ = sf.read(out, always_2d=True); b = np.zeros((N, 2)); L = min(N, len(a)); b[:L] = a[:L]; return b

# ---- reverb ----------------------------------------------------------------------------------------------------
def make_ir(rt, pre=.02, bright=6500, seed=1):
    r = np.random.default_rng(seed); L = int((rt * 1.3 + pre) * SR); t = np.arange(L) / SR; ir = np.zeros((L, 2)); P = int(pre * SR)
    for c in range(2):
        x = r.standard_normal(L); lo = lp(x, 500) * 10 ** (-3 * t / (rt * 1.15)); mi = bp(x, 500, 3000) * 10 ** (-3 * t / rt); hi = lp(hp(x, 3000), bright) * 10 ** (-3 * t / (rt * .5))
        y = (lo * .8 + mi + hi * .8) * np.minimum(1, t / .012); ir[P:, c] = y[:L - P]
        for k in range(9): ir[P + int(r.uniform(.004, .07) * SR), c] += r.choice([-1, 1]) * .9 * .82 ** k
    ir = hp(ir, 140); return ir / np.sqrt((ir ** 2).sum(0).mean())
def conv(x, ir): return np.stack([fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in range(2)], 1)

# ---- pitched synths --------------------------------------------------------------------------------------------
def pluck(p, d=1.2, bright=2.2, ratio=2.0, dec=5):
    t = tt(d); f = hz(p); m = bright * np.exp(-t * dec * 2.2); return np.sin(TAU * f * t + m * np.sin(TAU * f * ratio * t)) * np.exp(-t * dec) * np.minimum(1, t / .003) * ar(d, .001, .05)
def bell(p, d=2.6, inh=1.0):
    t = tt(d); f = hz(p); y = sum(a * np.sin(TAU * f * r * t + ph) * np.exp(-t * k) for r, a, k, ph in [(1, 1, 2.0, 0), (2.001, .5, 3.1, 1), (2.99 * inh, .22, 5, 2), (4.2, .16, 8, .4), (5.43, .07, 13, 1.1)] if f * r < 20000)
    return y * np.minimum(1, t / .002) * ar(d, .001, .1) * .5
def saw(f, t, ph=0): return 2 * ((f * t + ph) % 1) - 1
def supersaw(p, d, cut=1800, a=.4, r=.8, voices=5, det=.09):
    t = tt(d); L = sum(saw(hz(p + det * (i - voices // 2) / (voices // 2) * (1 + .13 * i)), t, R.random()) for i in range(voices)); K = sum(saw(hz(p - det * (i - voices // 2) / (voices // 2) * (1 + .17 * i)), t, R.random()) for i in range(voices))
    s = np.stack([L, K], 1) / voices; return lp(s, cut, 3) * ar(d, a, r)[:, None]
def glass(p, d, a=.6, r=1.2):
    t = tt(d); f = hz(p); vib = 1 + .0018 * np.sin(TAU * 4.6 * t + R.random() * 6); ph = np.cumsum(f * vib) / SR; e = ar(d, a, r)
    return np.stack([np.sin(TAU * ph + .5 * np.sin(TAU * ph * 2)) + .3 * np.sin(TAU * ph * 1.003 * 2), np.sin(TAU * ph * 1.0015 + .5 * np.sin(TAU * ph * 2)) + .3 * np.sin(TAU * ph * .997 * 2)], 1) * e[:, None] * .5

# ---- sound effects ---------------------------------------------------------------------------------------------
def whoosh(d, f0=300, f1=2400, peak=.6, q=.6):
    x = sweep_noise(d, f0, f1, q); t = np.linspace(0, 1, len(x)); e = np.where(t < peak, (t / peak) ** 2.2, np.clip((1 - t) / (1 - peak), 0, 1) ** 1.6); return x * e
def pop(f=520, d=.13, up=1.9): t = tt(d); ph = np.cumsum(f * (1 + (up - 1) * (1 - np.exp(-t * 45)))) / SR; return np.sin(TAU * ph) * np.exp(-t * 34) * np.minimum(1, t / .0015)
def bloop(f0, f1, d=.22): t = tt(d); u = t / d; ph = np.cumsum(f0 * (f1 / f0) ** u) / SR; return (np.sin(TAU * ph) + .25 * np.sin(2 * TAU * ph)) * np.sin(np.pi * np.clip(u, 0, 1)) ** .7
def ignite(d=.75):
    t = tt(d); w = lp(noise(d), 900) * np.exp(-((t - .09) / .11) ** 2) * 1.5 + bp(noise(d), 500, 4200) * np.exp(-t * 7) * .45 * np.minimum(1, t / .03); snap = hp(noise(d), 3000) * np.exp(-t * 90) * .35
    return w + snap + .5 * np.sin(TAU * np.cumsum(70 + 60 * np.exp(-t * 9)) / SR) * np.exp(-t * 7) * np.minimum(1, t / .02)
def crackle(d, rate=9, seed=3):
    r = np.random.default_rng(seed); L = int(d * SR); y = lp(r.standard_normal(L), 380) * .16 * (1 + .5 * wob(r, L, 4800))
    for _ in range(int(d * rate)):
        i = int(r.random() * (L - 1200)); g = np.exp(-np.arange(1100) / r.uniform(25, 170)) * r.standard_normal(1100) * r.uniform(.1, .8) ** 2; y[i:i + 1100] += g
    return hp(y, 60)
def sparkle(d, k=18, lo=86, hi=108, scale=(0, 2, 4, 7, 9), seed=1, rise=0):
    r = np.random.default_rng(seed); y = np.zeros((int((d + 1.2) * SR), 2)); pool = [p for p in range(lo, hi) if (p - 2) % 12 in scale]
    for i in range(k):
        u = i / max(1, k - 1); p = pool[int(np.clip((u if rise else r.random()) * len(pool) + r.normal() * 1.2, 0, len(pool) - 1))]; s = bell(p, .9) * r.uniform(.15, .6); j = int((u * d + r.uniform(0, .03)) * SR); pn = r.uniform(.15, .85); L = min(len(s), len(y) - j); y[j:j + L, 0] += s[:L] * (1 - pn); y[j:j + L, 1] += s[:L] * pn
    return y * .6
def boom(d=3.2, f=38):
    t = tt(d); s = np.sin(TAU * np.cumsum(f + 90 * np.exp(-t * 16)) / SR) * np.exp(-t * 1.5); nz = lp(noise(d), 260) * np.exp(-t * 2.2) * 1.5; cr = bp(noise(d), 300, 5000) * np.exp(-t * 9) * .7
    return np.tanh((s * 1.3 + nz + cr) * 1.5) * np.minimum(1, t / .002) * ar(d, .001, .6)
def rumble(d, f=90, seed=2): r = np.random.default_rng(seed); x = lp(r.standard_normal(int(d * SR)), f, 3); x /= np.std(x); m = 1 + .4 * wob(r, len(x), 3000); return x * m * .25
def thud(d=.45, f=70): t = tt(d); return (np.sin(TAU * np.cumsum(f + 120 * np.exp(-t * 60)) / SR) * np.exp(-t * 13) + lp(noise(d), 1400) * np.exp(-t * 60) * .7) * np.minimum(1, t / .001)
def tick(f=2600, d=.04): t = tt(d); return (np.sin(TAU * f * t) * .6 + noise(d) * .3) * np.exp(-t * 170)
def wind(d, seed=5, lo=250, hi=900):
    r = np.random.default_rng(seed); L = int(d * SR); x = r.standard_normal(L); k = np.arange(0, L + 24000, 24000); m = np.clip(np.interp(np.arange(L), k, r.random(len(k))), 0, 1)
    return (bp(x, lo, hi) * (1 - m) + bp(x, lo * 1.7, hi * 1.8) * m) * (.35 + .65 * m)
def splash(d=1.3): t = tt(d); return (bp(noise(d), 500, 7000) * np.exp(-t * 4.6) * np.minimum(1, t / .015) + lp(noise(d), 500) * np.exp(-t * 7) * .9 + sum(.12 * np.sin(TAU * np.cumsum(f * (1 + .9 * np.clip(t - o, 0, .2) / .2)) / SR) * np.exp(-np.clip(t - o, 0, 9) * 26) * (t > o) for f, o in [(500, .18), (760, .27), (420, .36), (900, .5), (640, .66)]))
def bubbles(d, k=14, seed=4, f=(350, 1100)):
    r = np.random.default_rng(seed); y = np.zeros(int((d + .3) * SR))
    for _ in range(k): s = bloop((a := r.uniform(*f)), a * r.uniform(1.5, 2.4), r.uniform(.05, .14)) * r.uniform(.1, .5); i = int(r.random() * d * SR); y[i:i + len(s)] += s
    return y
def squelch(d=.32, f=240, seed=1): r = np.random.default_rng(seed); t = tt(d); return (bp(r.standard_normal(len(t)), 180, 1500) * (.5 + .5 * np.sin(TAU * 31 * t)) * np.exp(-t * 9) + .6 * np.sin(TAU * np.cumsum(f * np.exp(-t * 4)) / SR) * np.exp(-t * 11)) * np.minimum(1, t / .012)
def gulp(): a = bloop(210, 95, .16); b = bloop(110, 340, .15); y = np.zeros(int(.5 * SR)); y[:len(a)] += a; i = int(.13 * SR); y[i:i + len(b)] += b * .9; return y
def voicebox(d, f, form, breath=.1):
    """glottal saw through formants — barks, squeaks, trumpets"""
    t = tt(d); u = np.linspace(0, 1, len(t)); ph = np.cumsum(np.interp(u, np.linspace(0, 1, len(f)), f)) / SR; s = 2 * (ph % 1) - 1 + breath * noise(d); return sum(g * bp(s, c * .82, c * 1.2) for c, g in form)
def bark(): t = tt(.16); return voicebox(.16, [340, 520, 430, 240], [(620, 1), (1300, .8), (2600, .4)], .5) * np.sin(np.pi * np.clip(t / .16, 0, 1)) ** .6
def squeak(f=1500, d=.13): t = tt(d); return voicebox(d, [f, f * 1.45, f * 1.15], [(1900, 1), (3300, .7)], .05) * np.sin(np.pi * t / d) ** .8
def trumpet_far(d=1.3): t = tt(d); return lp(voicebox(d, [250, 420, 520, 505, 470, 300], [(700, 1), (1500, .7), (2500, .3)], .25), 1800) * ar(d, .12, .5) * (1 + .3 * np.sin(TAU * 17 * t))
def roar(d=1.1): t = tt(d); return lp(voicebox(d, [120, 170, 150, 95, 70], [(320, 1), (800, .8), (1700, .4)], .9), 2200) * ar(d, .08, .5) * (1 + .5 * np.sin(TAU * 27 * t))
def alarm(k=4, gap=.42):
    y = np.zeros(int((k * gap + .3) * SR)); t = tt(.26)
    s = np.sign(np.sin(TAU * 22 * t)) * .5 + .5; b = (np.sin(TAU * 1980 * t) + .5 * np.sin(TAU * 2990 * t) + .3 * np.sin(TAU * 4960 * t)) * s * ar(.26, .004, .03)
    for i in range(k): j = int(i * gap * SR); y[j:j + len(b)] += b
    return y * .5
def paper(d=.35, seed=1): r = np.random.default_rng(seed); t = tt(d); m = np.abs(wob(r, len(t), 576)); return hp(r.standard_normal(len(t)), 1800) * m * np.sin(np.pi * t / d) * .4
def crickets(d): t = tt(d); return np.sin(TAU * 4350 * t) * (np.sin(TAU * 34 * t) > 0) * ((t % .62) < .26) * ar(d, .05, .2) * .3
def stretch(d=.9): t = tt(d); u = t / d; f = 160 + 420 * u ** 1.6 + 14 * np.sin(TAU * 13 * t); return bp(saw(np.cumsum(f) / SR / np.maximum(t, 1e-6), t), 300, 2600) * (.4 + .6 * (np.sin(TAU * np.cumsum(20 + 40 * u) / SR) > 0)) * ar(d, .1, .12) * .5
def zap(d=.6): t = tt(d); u = t / d; return (np.sin(TAU * np.cumsum(180 * 7 ** u) / SR + 1.6 * np.sin(TAU * 90 * t)) * .6) * ar(d, .05, .2)
def riser(d, f0=200, f1=5200): x = sweep_noise(d, f0, f1, .45); return x * np.linspace(0, 1, len(x)) ** 2.4
def heartbeat(): y = np.zeros(int(.6 * SR)); a = thud(.3, 46); y[:len(a)] += a; i = int(.2 * SR); y[i:i + len(a)] += a * .6; return lp(y, 170)
def kick(): t = tt(.38); return np.tanh(1.5 * np.sin(TAU * np.cumsum(46 + 150 * np.exp(-t * 38)) / SR) * np.exp(-t * 9)) * ar(.38, .001, .05) + hp(noise(.38), 2500) * np.exp(-t * 260) * .2
def snare(): t = tt(.3); return bp(noise(.3), 900, 8500) * np.exp(-t * 17) * .7 + np.sin(TAU * 196 * t) * np.exp(-t * 26) * .5
def shaker(d=.09): t = tt(d); return hp(noise(d), 5500) * np.sin(np.pi * np.clip(t / d, 0, 1)) ** 1.5 * .3
def cym(d=3.0, a=.001): t = tt(d); x = hp(noise(d), 3800); return x * np.exp(-t * 1.6) * np.minimum(1, t / a) * .3 * ar(d, .001, .5)

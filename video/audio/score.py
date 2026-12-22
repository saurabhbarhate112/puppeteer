"""score.py — composes the original score, places every sound effect, treats the voice and mixes to assets/mix.wav.
The score is written in absolute film time: grid() maps beats onto the picture so every cut is a downbeat."""
import json, os, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from synth import *
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); NAR = json.load(open(f"{root}/assets/narration.json")); LINE = {l["id"]: l for l in NAR["lines"]}
def q(i, w=None, k=0): l = LINE[i]; return l["start"] if w is None else [a["t0"] for a in l["words"] if a["w"].lower() == w.lower()][k]

# ---- instruments: name -> (program, gain dB, pan, reverb send) --------------------------------------------------
INST = dict(piano=(0, 1, -.08, .42), celesta=(8, 1, .22, .5), glock=(9, -9, .3, .5), box=(10, -1, .15, .5), vibes=(11, -2, .12, .35), marimba=(12, 1, -.2, .3), bells=(14, -6, 0, .7), bass=(32, 1, 0, .1), pizz=(45, 1, .1, .35), harp=(46, 3, -.25, .5),
    timp=(47, 1, .1, .5), strings=(48, -2, 0, .5), slow=(49, -1, 0, .6), cello=(42, 0, .18, .55), violin=(40, -4, -.2, .6), choir=(52, -1, 0, .7), horn=(60, 1, -.22, .6), brass=(61, -5, .12, .5), tbone=(57, -4, .2, .5), tuba=(58, -2, .1, .4), muted=(59, -5, .2, .35),
    bassoon=(70, 1, .16, .4), clar=(71, -1, -.15, .4), flute=(73, 0, -.18, .55), epiano=(4, -1, -.1, .25), nylon=(24, 1, -.15, .35), taiko=(116, 2, 0, .45), oboe=(68, -4, .1, .5))
NOTES = {k: [] for k in INST}; CC = {}; hum = np.random.default_rng(3)
def add(i, t, d, p, v=80, j=.006):
    for x in (ns(p) if isinstance(p, str) else [p]): NOTES[i].append((max(0, t + hum.normal() * j), d, x, v + hum.normal() * 3))
def grid(*segs):
    bs, ts, b = [0], [segs[0][0]], 0
    for a, z, k in segs: b += k; bs.append(b); ts.append(z)
    return lambda x: ts[-1] + (x - bs[-1]) * (ts[-1] - ts[-2]) / (bs[-1] - bs[-2]) if x > bs[-1] else float(np.interp(x, bs, ts))
def line(i, g, notes, v=80, leg=1.02, b0=0, tr=0):
    for b, d, p in notes: add(i, g(b0 + b), (g(b0 + b + d) - g(b0 + b)) * leg, [x + tr for x in ns(p)][0] if len(p) < 4 else p, v)
def swell(i, *pts): CC.setdefault(i, []).extend(pts)
MUS = np.zeros((N, 2)); MUSW = np.zeros((N, 2)); FX = np.zeros((N, 2)); FXW = np.zeros((N, 2))
def put(dry, wet, y, t, g=1., pan=0., send=.3):
    i = int(t * SR); y = np.asarray(y); L = min(len(y), N - i); y = y[:L] * g
    if y.ndim == 1: y = np.stack([y * np.cos((pan + 1) * np.pi / 4), y * np.sin((pan + 1) * np.pi / 4)], 1) * 1.2
    dry[i:i + L] += y; wet[i:i + L] += y * send
syn = lambda y, t, g=1., pan=0., send=.4: put(MUS, MUSW, y, t, g, pan, send)
fx = lambda y, t, g=1., pan=0., send=.22: put(FX, FXW, y, t, g, pan, send)
def pad(t0, t1, p, g=.12, cut=1600, a=.5, r=.9): [syn(supersaw(x, t1 - t0 + r * .6, cut, a, r), t0, g, 0, .5) for x in ns(p)]
def air(t0, t1, p, g=.07, a=.8, r=1.2): [syn(glass(x, t1 - t0 + r * .6, a, r), t0, g, 0, .6) for x in ns(p)]
def sub(t0, t1, p, g=.26):
    d = t1 - t0; t = tt(d); f = hz(n(p)); syn((np.sin(TAU * f * t) + .18 * np.sin(TAU * 2 * f * t)) * ar(d, .05, .2), t0, g, 0, 0)
def arp(g, b0, b1, step, chords, amp=.1, seed=0, bright=1.6, dec=6):
    """chords: [(beat, 'notes')]; walks each voicing up and down, alternating pan"""
    b = b0; i = 0
    while b < b1 - 1e-6:
        c = ns([p for s, p in chords if s <= b + 1e-6][-1]); L = len(c); k = [*range(L), *range(L - 2, 0, -1)]; p = c[k[i % len(k)]]; u = (b - b0) / (b1 - b0); a = amp(u) if callable(amp) else amp
        syn(pluck(p, .8, bright, 2, dec), g(b), a * (1.15 if i % 4 == 0 else .85), .5 * (-1) ** i, .4); b += step; i += 1

# ==== MUSIC =====================================================================================================
swell('strings', (0, 0)); swell('slow', (0, 0)); swell('choir', (0, 0))
# 1 birthday waltz (0.3 – 4.0): one bar per breath, D major. The first three notes are the flame theme: A D E | F#
g = grid((.30, 4.0, 12))
for bar, (b, c) in enumerate([('D3', 'F#4 A4'), ('G2', 'G4 B4'), ('A2', 'G4 C#5'), ('D3', 'F#4 D5')]):
    add('pizz', g(bar * 3), .3, b, 84); add('bassoon', g(bar * 3), .2, b, 58)
    for k in (1, 2): add('pizz', g(bar * 3 + k), .2, c, 58)
line('celesta', g, [(0, .9, 'A4'), (1, .9, 'D5'), (2, .9, 'E5'), (3, 2, 'F#5'), (5, .9, 'E5'), (6, .9, 'D5'), (7, .5, 'E5'), (7.5, .5, 'F#5'), (8, .9, 'G5'), (9, 1.4, 'A5'), (10.5, .5, 'F#5'), (11, 1, 'D5')], 84); line('flute', g, [(3, 2, 'F#5'), (5, 1, 'E5'), (9, 1.4, 'A5')], 52)
# 2 the Reaper (4.0 – 7.55): same theme, sneaking in minor on bassoon; stops dead on "Not once"
g = grid((4.0, 5.72, 5)); line('bassoon', g, [(0, .5, 'D3'), (1, .5, 'F3'), (2, .5, 'E3'), (2.5, .5, 'D3'), (3, .5, 'C#3'), (4, .5, 'A2')], 86); line('pizz', g, [(0, .3, 'D2'), (1, .3, 'A2'), (2, .3, 'D2'), (3, .3, 'A1'), (4, .3, 'A1')], 80); line('clar', g, [(0.5, .3, 'A3'), (1.5, .3, 'A3'), (2.5, .3, 'Bb3'), (3.5, .3, 'G3')], 50)
add('timp', 6.10, .6, 'D2', 92); add('tuba', 6.10, .35, 'D2', 88); add('pizz', 6.86, .2, 'A4', 66); add('pizz', 7.06, .2, 'G#4', 66); add('pizz', 7.26, .2, 'D4', 62)
# 3 rewind (7.55 – 12.05)
add('harp', 7.8, 1, 'D4 F4 B4', 50); add('slow', 7.6, 1.7, 'D3 A3 E4', 60); swell('slow', (7.5, .2), (8.3, .55), (9.2, .35), (9.6, 0))
g = grid((9.2, 11.42, 16)); [add('marimba', g(i), .15, p, 50 + i * 2) for i, p in enumerate(ns('D6 B5 A5 F#5 E5 D5 B4 A4 F#4 E4 D4 B3 A3 F#3 E3 D3'))]
[syn(pluck(x, 1.6, 1, 3, 2.6), 11.45, .10, 0, .7) for x in ns('D4 A4 E5 F#5')]
# 4 nested mothers (12.05 – 20.75): harp + strings, each generation lifts the chord
g = grid((12.05, 20.75, 12)); CH = [(0, 'D3 A3 D4 F#4 A4 E5'), (4, 'G2 D3 B3 D4 F#4 A4'), (8, 'B2 F#3 B3 D4 F#4 A4'), (10, 'A2 E3 A3 D4 E4 B4')]
for i in range(24): c = ns([p for s, p in CH if s <= i / 2][-1]); add('harp', g(i / 2), 1.4, c[[0, 2, 3, 4, 5, 4, 3, 2][i % 8]], 62 + (i % 4 == 0) * 10)
for (b0, c), b1 in zip(CH, [4, 8, 10, 12]): add('slow', g(b0), g(b1) - g(b0), ' '.join(c.split()[1:5]), 72)
swell('slow', (11.8, .1), (13.5, .5), (16.4, .66), (18.8, .78), (20.6, .6), (21, .2)); line('box', g, [(3, 1, 'A5'), (4, 1, 'D6'), (5, 1, 'E6'), (6, 2, 'F#6'), (8, 1.5, 'E6'), (9.5, 1, 'D6'), (10.5, 1.5, 'B5')], 60)
# 5 chain of cells (20.75 – 27.35): every "another" adds a layer
g = grid((20.75, 27.35, 16)); CH = [(0, 'B3 D4 F#4 B4 D5 F#5'), (4, 'G3 D4 G4 B4 D5 G5'), (8, 'D4 F#4 A4 D5 F#5 A5'), (12, 'A3 E4 A4 C#5 E5 A5')]
arp(g, 0, 16, .25, CH, lambda u: .035 + .075 * u); [sub(g(b), g(b + 4) - .03, p, .2) for b, p in zip((0, 4, 8, 12), ('B1', 'G1', 'D2', 'A1'))]
for (b, c) in CH: add('strings', g(b), g(b + 4) - g(b), ' '.join(c.split()[:4]), 80); add('choir', g(b), g(b + 4) - g(b), ' '.join(c.split()[1:4]), 74) if b >= 8 else 0
swell('strings', (20.9, .05), (22, .3), (26.2, .8), (27.2, .9), (27.45, 0)); swell('choir', (23.5, .1), (26.8, .75), (27.4, 0)); [add('timp', g(12 + i / 4), .2, 'A2', 34 + i * 4) for i in range(16)]
[(add('glock', t, 1, p, 74), add('vibes', t, 1, p2, 70)) for t, p, p2 in [(21.9, 'B5', 'B4'), (23.35, 'D6', 'D5'), (24.2, 'F#6', 'F#5'), (24.75, 'A6', 'A5')]]
# 6 the candles (27.35 – 34.6): the theme, plainly. Minor for one breath when the candle dies.
g = grid((27.45, 34.6, 12)); T1 = [(0, 1, 'A4'), (1, 1, 'D5'), (2, 1, 'E5'), (3, 2, 'F#5'), (5, 1, 'E5'), (6, .9, 'D5')]
line('piano', g, T1 + [(7.2, 1.1, 'Bb4'), (8.4, .7, 'A4'), (9.1, .7, 'D5'), (9.8, .6, 'E5'), (10.4, 1.7, 'F#5')], 78, 1.1); line('cello', g, [(3, 2, 'A3'), (5, 2, 'B3'), (7.1, 1.3, 'Bb3'), (8.4, 2, 'A3'), (10.4, 1.6, 'D4')], 66)
for b, d, c in [(0, 3, 'D2 A2 F#3'), (3, 2.2, 'B1 F#2 D3'), (5.2, 1.7, 'G1 D2 B2'), (7.1, 1.4, 'G1 D2 Bb2'), (8.5, 2, 'D2 A2 F#3'), (10.4, 1.6, 'A1 E2 C#3')]:
    for k, p in enumerate(ns(c)): add('piano', g(b + k * .34), g(b + d) - g(b + k * .34), p, 56)
    add('slow', g(b), g(b + d) - g(b), ' '.join(c.split()[1:]), 66)
swell('slow', (27.3, .15), (29, .42), (31.7, .5), (32.4, .3), (33.6, .62), (34.6, .5))
# 7 falling through time (34.6 – 41.98): ostinato, then horns over the ice
g = grid((34.6, 37.35, 6), (37.35, 41.98, 10), (41.98, 45.62, 8))
def ost(b0, b1, ps, v=(60, 84), step=.5):
    b = b0; i = 0; P = ns(ps)
    while b < b1 - 1e-6: u = (b - b0) / (b1 - b0); add('strings', g(b), (g(b + step) - g(b)) * .62, P[i % len(P)], v[0] + (v[1] - v[0]) * u + (i % 4 == 0) * 14); add('cello', g(b), (g(b + step) - g(b)) * .5, P[i % len(P)] - 12, 72 + (i % 4 == 0) * 14); b += step; i += 1
ost(0, 6, 'B3 F#4 B4 F#4', (50, 92), .25); swell('strings', (34.55, .3), (37.3, .8), (45.5, .95), (45.6, 0)); sub(34.7, 37.3, 'B1', .22); [add('taiko', g(b), .5, 'D3', 70 + b * 6) for b in range(6)]
ost(6, 10, 'B3 F#4 D5 F#4'); ost(10, 13, 'G3 D4 B4 D4'); ost(13, 16, 'E3 B3 G4 B3')
line('horn', g, [(6, 1, 'F#3'), (7, 1, 'B3'), (8, 1, 'C#4'), (9, 2, 'D4'), (11, 1, 'C#4'), (12, 1, 'B3'), (13, 1.5, 'G4'), (14.5, 1.5, 'E4')], 88); add('choir', g(6), g(10) - g(6), 'B3 F#4 B4', 80); add('choir', g(10), g(13) - g(10), 'B3 D4 G4', 80); add('choir', g(13), g(16) - g(13), 'B3 E4 G4', 80); swell('choir', (37.2, .2), (38.5, .62), (41.8, .7), (42.2, .0))
[sub(g(a), g(b) - .04, p, .2) for a, b, p in ((6, 10, 'B1'), (10, 13, 'G1'), (13, 16, 'E1'))]; [add('taiko', g(b), .5, 'D3', 78) for b in (6, 7.5, 8, 10, 11.5, 12, 13, 14.5, 15, 15.5)]
# 8 the Cretaceous, briefly glorious (41.98 – 45.62) → impact
ost(16, 20, 'D4 A4 D5 A4', (80, 90)); ost(20, 22, 'E4 B4 E5 G#4', (84, 100), .25); ost(22, 24, 'Bb3 D4 F4 D5', (96, 120), .25)
line('horn', g, [(16, .5, 'A3'), (16.5, .5, 'D4'), (17, .5, 'E4'), (17.5, 1.5, 'F#4'), (19, 1, 'A4'), (20, 2, 'G#4'), (22, 2, 'A#4')], 96); line('brass', g, [(18, 2, 'D3 A3 F#4'), (20, 2, 'E3 B3 E4'), (22, 1, 'Bb2 F3 D4'), (23, .95, 'C3 G3 E4')], 88); [add('taiko', g(b), .5, 'D3', 84) for b in (16, 17.5, 18, 19.5, 20, 21, 22, 22.5, 23, 23.25, 23.5, 23.75)]; [add('timp', g(20) + i * .07, .1, 'D2' if i % 2 else 'A2', 40 + i * 1.7) for i in range(25)]
[sub(g(a), g(b) - .03, p, .22) for a, b, p in ((16, 20, 'D2'), (20, 22, 'E2'), (22, 24, 'Bb1'))]; [add(i, 45.62, 1.4, p, 118) for i, p in (('brass', 'D2 D3 A3'), ('tuba', 'D1'), ('timp', 'D2'), ('taiko', 'D3 A2'), ('tbone', 'D2 A2'))]; air(46.4, 48.1, 'A5 Bb5', .018, 1.0, .5)
# 9 the furry nobody (47.75 – 54.45): tiptoe
g = grid((47.93, 52.3, 8)); line('pizz', g, [(b, .3, p) for b, p in zip(np.arange(0, 8), 'D3 A3 F3 A3 C3 G3 A2 C#3'.split())], 74); line('clar', g, [(.5, .4, 'D4'), (1, .4, 'F4'), (1.5, .9, 'A4'), (2.5, .4, 'G#4'), (3, .9, 'A4'), (4.5, .4, 'G4'), (5, .4, 'E4'), (5.5, .8, 'C4'), (6.5, .4, 'E4'), (7, .8, 'C#4')], 70, .8); line('marimba', g, [(b + .5, .2, p) for b, p in zip(np.arange(0, 8), 'F4 D4 A4 D4 E4 C4 G4 E4'.split())], 56)
[(add('pizz', t, .3, p, 92), add('marimba', t, .3, p, 72)) for t, p in ((52.42, 'D4 A4'), (53.0, 'F#4 D5'))]; add('glock', 53.47, 1, 'A6', 72); add('celesta', 53.47, 1, 'D6 A6', 60); [add('harp', 53.82 + i * .055, 1.2, p, 50 + i * 2) for i, p in enumerate(ns('A3 B3 D4 E4 F#4 A4 B4 D5 E5 F#5 A5'))]
# 10 onto the mud (54.45 – 59.55): sunlit water, two heaves and a flop
g = grid((54.45, 57.6, 6), (57.6, 59.55, 4)); CH = [(0, 'G3 B3 D4 G4 B4 D5'), (3, 'D3 A3 D4 F#4 A4 D5'), (6, 'C3 G3 C4 E4 G4 C5'), (8, 'A2 E3 A3 C#4 E4 A4')]
for i in range(20): c = ns([p for s, p in CH if s <= i / 2][-1]); add('harp', g(i / 2), .9, c[[0, 2, 4, 5, 3, 1][i % 6]], 64)
for (b, c), e in zip(CH, (3, 6, 8, 10)): add('strings', g(b), g(e) - g(b), ' '.join(c.split()[1:5]), 74); sub(g(b), g(e) - .04, c.split()[0][:-1] + str(int(c.split()[0][-1]) - 1), .16)
swell('strings', (53.9, .1), (55, .5), (57.4, .72), (59.2, .8), (59.55, 0)); line('flute', g, [(0, 1, 'D5'), (1, .5, 'G5'), (1.5, .5, 'A5'), (2, 1.6, 'B5'), (3.6, .6, 'A5'), (4.2, 1.6, 'F#5')], 74); [(add('tbone', t, .3, p, 92), add('timp', t, .4, p, 80), add('pizz', t, .3, p2, 86)) for t, p, p2 in ((57.6, 'C3', 'G4'), (58.2, 'D3', 'A4'), (58.72, 'A2', 'C#5'))]
# 11 Monday (59.55 – 63.4): elevator bossa
g = grid((59.55, 63.4, 8)); BO = [(0, 'C3', 'E4 G4 B4 D5'), (2, 'A2', 'C#4 G4 Bb4 E5'), (4, 'D3', 'F4 A4 C5 E5'), (6, 'G2', 'F4 A4 B4 E5')]
for b, r, c in BO: add('bass', g(b), .4, r, 84); add('bass', g(b + .75), .2, n(r) + 7, 66); add('bass', g(b + 1), .4, n(r) + 7, 78); [add('epiano', g(b + o), .2, c, 58) for o in (0, .75, 1.5)]; [add('nylon', g(b + o), .16, c, 48) for o in (.5, 1.25)]
line('vibes', g, [(1.5, .5, 'G5'), (2, .5, 'E5'), (2.5, .9, 'C#5'), (4, .5, 'F5'), (4.5, .5, 'E5'), (5, 1, 'D5'), (6.5, .5, 'B4'), (7, .8, 'E5')], 66); [syn(shaker(), g(i / 4), .15 * (1 + (i % 4 == 2)), .4, .1) for i in range(32)]; [syn(tick(1250, .05), g(b), .16, -.35, .2) for b in (0, .75, 1.5, 2.5, 3.25, 4, 4.75, 5.5, 6.5, 7.25)]
# 12 the swallow (63.4 – 68.6)
g = grid((63.4, 68.6, 10)); line('marimba', g, [(b / 2, .3, p) for b, p in enumerate('E4 B4 G4 B4 F4 C5 A4 C5'.split())], 66); line('bassoon', g, [(0, .7, 'E3'), (1, .7, 'G3'), (2, .7, 'F3'), (3, .5, 'C3'), (3.5, .7, 'B2')], 78); line('pizz', g, [(0, .3, 'E2'), (1, .3, 'B2'), (2, .3, 'F2'), (3, .3, 'C3'), (4, .3, 'B1')], 74)
add('tuba', 65.86, .3, 'E2', 80); line('clar', grid((66.45, 67.5, 4)), [(0, .8, 'B3'), (1, .8, 'C4'), (2, .8, 'C#4'), (3, .9, 'D4')], 66); add('strings', 67.5, 1.2, 'G3 D4 G4 B4 D5', 84); add('choir', 67.5, 1.2, 'G4 B4 D5', 80); [add('harp', 67.42 + i * .04, 1.4, p, 72) for i, p in enumerate(ns('G3 B3 D4 G4 B4 D5 G5 B5 D6'))]; sub(67.5, 68.55, 'G1', .22)
swell('strings', (67.3, .4), (67.6, .8), (71.0, .8), (71.45, 0)); swell('choir', (67.3, .4), (67.7, .7), (70.9, .6), (71.5, 0))
# 13 powers every move (68.6 – 71.42)
g = grid((68.6, 71.42, 6)); arp(g, 0, 6, .25, [(0, 'D4 F#4 A4 D5 F#5'), (2, 'E4 A4 C#5 E5 A5'), (4, 'G4 B4 D5 G5 B5')], .1); add('strings', g(0), g(2) - g(0), 'D4 F#4 A4', 84); add('strings', g(2), g(4) - g(2), 'C#4 E4 A4', 84); add('strings', g(4), g(6) - g(4), 'B3 D4 G4', 88); add('choir', g(0), g(6) - g(0), 'D4 A4', 60)
[sub(g(a), g(a + 2) - .03, p, .24) for a, p in ((0, 'D2'), (2, 'A1'), (4, 'G1'))]; [syn(kick(), g(b), .42, 0, .05) for b in (0, 1, 2, 3, 4, 5)]; [syn(shaker(), g(i / 4), .16, .3, .1) for i in range(24)]; [syn(snare(), g(b), .10, 0, .3) for b in (1, 3, 5)]
# 14 in the dark (71.42 – 75.8) → the first spark
sub(71.42, 75.55, 'D1', .3); sub(71.42, 75.5, 'A1', .12); syn(supersaw(n('D2'), 4.4, 260, 1.2, 1.0), 71.4, .3, 0, .5); air(71.7, 75.5, 'A4 E5', .02, 1.6, .6); [add('piano', t, 2.4, p, v) for t, p, v in ((71.9, 'D2', 52), (72.95, 'A3', 40), (74.0, 'E4', 42), (75.0, 'F4', 40))]
B = 75.81; [add('choir', B, 2.3, 'D4 A4 D5 F#5', 92), add('slow', B - .1, 2.4, 'D3 A3 D4 F#4 A4 D5', 90), add('strings', B, 2.3, 'A4 D5 F#5', 70), add('bells', B, 3, 'D5', 84), add('celesta', B, 2, 'D6 A6', 80), add('timp', B, 1.5, 'D2', 74)]; [add('harp', B - .02 + i * .035, 2, p, 76) for i, p in enumerate(ns('D3 A3 D4 F#4 A4 D5 F#5 A5 D6 F#6 A6'))]; sub(B, 78.1, 'D2', .26); pad(B, 77.9, 'D3 A3 F#4', .10, 2400, .2, .5)
swell('slow', (75.6, .3), (76.3, .9), (77.6, .8), (78.2, .5)); swell('choir', (75.7, .35), (76.4, .85), (77.7, .8), (78.4, 0)); swell('strings', (75.7, .3), (76.4, .7), (78.0, .9), (78.9, .8))
# 15 tree of life, five extinctions, silence (77.95 – 83.95)
g = grid((77.95, 78.98, 4)); arp(g, 0, 4, .25, [(0, 'D4 F#4 A4 D5 F#5 A5')], .1); add('strings', 77.95, 1.0, 'D4 F#4 A4 D5', 86)
for i, (c, b) in enumerate([('B2 F#3 D4', 'B1'), ('G2 D3 B3', 'G1'), ('E2 B2 G3', 'E1'), ('C2 G2 E3', 'C2'), ('F#1 C#2 A2', 'F#1')]):
    t = 78.98 + i * .3; add('brass', t, .26, c, 104); add('tuba', t, .26, b, 104); add('taiko', t, .5, 'D3', 108); add('timp', t, .3, b[:-1] + '2', 100); syn(boom(1.2, 42), t, .3, 0, .4)
add('piano', 80.55, 2, 'B2 F#3', 50); line('cello', grid((80.6, 83.95, 6)), [(0, 1.5, 'F#4'), (1.5, .5, 'E4'), (2, 1.5, 'D4'), (3.5, .5, 'C#4'), (4, 2.1, 'B3')], 84, 1.05); add('slow', 80.6, 1.7, 'B2 F#3 D4', 60); add('slow', 82.3, 1.75, 'G2 D3 B3', 58); swell('slow', (80.5, .15), (82, .42), (83.4, .38), (84.1, 0)); add('piano', 82.3, 1.8, 'G2 D3', 46); add('piano', 83.35, .8, 'A2 E3', 42)
# 16 the relay (83.95 – 88.15): each hand-over climbs one step
PASS = [84.62, 85.16, 85.7, 86.24, 86.8, 87.4]; g = grid((84.08, 84.62, 1), *[(a, b, 1) for a, b in zip(PASS, PASS[1:])], (87.4, 88.15, 1.4)); st = [(0, 'D4 F#4 A4 D5', 'D2'), (1, 'E4 G4 B4 E5', 'E2'), (2, 'F#4 A4 D5 F#5', 'F#1'), (3, 'G4 B4 D5 G5', 'G1'), (4, 'A4 C#5 E5 A5', 'A1'), (5, 'B4 D5 F#5 B5', 'B1'), (6, 'C#5 E5 A5 C#6', 'A1')]
arp(g, 0, 7.4, .25, [(b, c) for b, c, _ in st], lambda u: .07 + .05 * u, bright=2.2); swell('strings', (84, .45), (86, .75), (88.1, .95), (92.0, 1), (92.35, 0)); swell('choir', (84, 0), (87, .3), (88.1, .8), (92.0, .9), (92.4, 0))
for i, (b, c, r) in enumerate(st):
    e = g(st[i + 1][0]) if i < 6 else 88.15; [add('strings', g(b + k / 4), .1, ns(c)[[0, 2, 1, 2][k]] - 12, 84 + (k == 0) * 16) for k in range(4) if g(b + k / 4) < 88.1]; add('horn', g(b), e - g(b), ns(c)[0], 90); add('brass', g(b), .18, ' '.join(c.split()[:3]), 70 + i * 4); sub(g(b), e - .02, r, .24); syn(kick(), g(b), .55, 0, .06); syn(snare(), g(b + .5), .16 + .02 * i, 0, .3); add('glock', g(b), .6, ns(c)[3] + 12, 70); [syn(shaker(), g(b + k / 4), .2, .3, .1) for k in range(4)]; add('taiko', g(b), .4, 'D3', 86)
[syn(snare(), 87.4 + .75 * (1 - (1 - k / 11)) , .05 + .022 * k, 0, .3) for k in range(11)]
# 17 not one broken link (88.15 – 92.15): full theme, everyone
g = grid((88.15, 92.15, 8)); mel = [(0, .5, 'D5'), (.5, .5, 'E5'), (1, 1.5, 'F#5'), (2.5, .5, 'A5'), (3, 1, 'B5'), (4, 1.5, 'A5'), (5.5, .5, 'F#5'), (6, 1, 'E5'), (7, 1, 'C#5')]; line('strings', g, mel, 104); line('horn', g, mel, 98, tr=-12); line('violin', g, mel, 96); CH = [(0, 'G3 B3 D4 G4 B4 D5', 'G1'), (2, 'A3 C#4 E4 A4 C#5 E5', 'A1'), (4, 'B3 D4 F#4 B4 D5 F#5', 'B1'), (6, 'A3 C#4 E4 A4 C#5 E5', 'A1')]
arp(g, 0, 8, .25, [(b, c) for b, c, _ in CH], .1, bright=2.2)
for b, c, r in CH: add('choir', g(b), g(b + 2) - g(b), ' '.join(c.split()[2:5]), 96); add('brass', g(b), g(b + 2) - g(b), ' '.join(c.split()[:3]), 78); sub(g(b), g(b + 2) - .03, r, .27); pad(g(b), g(b + 2), ' '.join(c.split()[:3]), .06, 2600, .05, .3); [add('timp', g(b + k), .4, n(r) + 12, 88) for k in (0, 1.5)]
[syn(kick(), g(b), .55, 0, .06) for b in range(8)]; [syn(snare(), g(b), .24, 0, .35) for b in (1, 3, 5, 7)]; [syn(shaker(), g(i / 4), .22, .3, .1) for i in range(32)]; syn(cym(3.4), 88.15, .5, .1, .4)
# 18 the neighbours (92.15 – 98.98): small, sunny, each with its own colour
g = grid((92.15, 94.42, 4), (94.42, 95.92, 3), (95.92, 97.06, 2), (97.06, 98.98, 4)); CH = [(0, 'D3 A3 D4 F#4 A4'), (4, 'G2 D3 B3 D4 G4'), (7, 'E3 B3 E4 G4 B4'), (9, 'A2 E3 C#4 E4 G4')]
for i in range(26): c = ns([p for s, p in CH if s <= i / 2][-1]); add('nylon', g(i / 2), .6, c[[0, 2, 3, 4, 3, 2][i % 6]], 72 + (i % 2 == 0) * 8)
line('box', g, [(0, 1, 'A5'), (1, 1, 'D6'), (2, 1, 'E6'), (3, 1.2, 'F#6')], 60); line('flute', g, [(4, .5, 'B4'), (4.5, .5, 'D5'), (5, 1.8, 'G5')], 70); line('clar', g, [(7, .4, 'B4'), (7.5, .4, 'E5'), (8, .4, 'G5'), (8.5, .4, 'E5')], 74, .7); line('nylon', g, [(9 + k / 4, .24, p) for k, p in enumerate('C#5 E5 C#5 E5 C#5 E5 C#5 E5'.split())], 58); line('bass', g, [(0, 1.8, 'D2'), (2, 1.8, 'D2'), (4, 1.3, 'G2'), (5.5, 1.3, 'D2'), (7, .8, 'E2'), (8, .8, 'B2'), (9, 1.8, 'A2'), (11, 1.8, 'E2')], 76); [syn(shaker(), g(i / 2), .13, .35, .1) for i in range(26)]; [syn(tick(900, .05), g(b), .10, -.3, .2) for b in (1, 3, 5, 6, 8, 10, 12)]
# 19 same fire (98.98 – 101.95): hands down the keyboard of candles
add('slow', 98.98, 1.5, 'B2 F#3 A3 D4', 74); add('slow', 100.45, 1.7, 'G2 D3 B3 D4 A4', 80); add('choir', 99.9, 2.2, 'D4 F#4 A4', 78); swell('slow', (98.8, .3), (100.6, .8), (101.6, .7), (102.1, .4)); swell('choir', (99.6, 0), (100.9, .62), (101.6, .5), (102.2, 0)); [add('piano', t, 1.6, p, 58) for t, p in ((98.98, 'B2 F#3'), (100.45, 'G2 D3'))]; [(add('celesta', t, 1, p, 72), add('glock', t, 1, p, 48)) for t, p in ((99.29, 'A5'), (99.54, 'D6'), (99.75, 'E6'))]; add('celesta', 100.2, 1.6, 'F#6', 78)
# 20 on the hill (101.95 – 108.95): piano alone, then the sky fills in
g = grid((101.95, 108.95, 12)); line('piano', g, T1 + [(7, 1, 'A4'), (8, 1, 'D5'), (9, .9, 'E5'), (10, 2, 'A5')], 74, 1.15); LH = [(0, 'G2 D3 B3'), (3, 'D2 A2 F#3'), (5.5, 'B1 F#2 D3'), (7.5, 'G1 D2 B2'), (9.5, 'A1 E2 D3')]
for k, (b, c) in enumerate(LH):
    e = [*[x[0] for x in LH[1:]], 12][k]; [add('piano', g(b + j * .33), g(e) - g(b + j * .33), p, 54) for j, p in enumerate(ns(c))]; add('slow', g(b), g(e) - g(b), [p + 12 for p in ns(c)][0], 60); [add('slow', g(b), g(e) - g(b), p + 12, 62) for p in ns(c)[1:]]
swell('slow', (102, .1), (104.6, .34), (107.6, .84), (108.9, .5), (109.3, .2)); [(syn(bell(n(p), 2.6), 104.68 + i * .4, .10, -.7 + i * .23, .7), add('celesta', 104.68 + i * .4, 1.4, n(p), 58)) for i, p in enumerate('D5 E5 F#5 A5 B5 D6 F#6'.split())]; add('cello', g(8), g(12) - g(8), 'F#4', 60); air(105, 108.9, 'D5 A5', .022, 2, .8)
# 21 in your hands (108.95 – 112.62): almost nothing
add('slow', 109.0, 3.5, 'D3 A3 E4', 56); swell('slow', (109.4, .28), (111.3, .34), (112.4, .6)); [add('box', t, 1.4, p, v) for t, p, v in ((109.0, 'D5', 66), (109.65, 'A5', 50), (110.4, 'D6', 52), (111.0, 'E6', 50), (111.55, 'D6', 44), (111.95, 'E6', 48))]; add('piano', 111.4, 1.6, 'A2 E3 A3', 48)
# 22 what will you light with it (112.62 – 120)
B = 112.62; g = grid((B, 117.42, 8)); add('celesta', B, 2, 'F#6 A6', 86); add('bells', B, 3, 'D5', 70); [add('harp', B + i * .035, 2, p, 70) for i, p in enumerate(ns('D3 A3 D4 F#4 A4 D5 F#5 A5 D6'))]
FM = [(0, 1, 'F#5'), (1, .5, 'A4'), (1.5, .5, 'D5'), (2, .5, 'E5'), (2.5, 1.5, 'F#5'), (4, .5, 'A5'), (4.5, 1, 'B5'), (5.5, .5, 'A5'), (6, 1, 'F#5'), (7, .5, 'E5'), (7.5, .5, 'F#5')]; line('strings', g, FM, 100); line('violin', g, FM, 92); line('horn', g, FM[2:], 96, tr=-12); CH = [(0, 'D3 A3 D4 F#4 A4 D5', 'D2'), (2, 'B2 F#3 B3 D4 F#4 B4', 'B1'), (4, 'G2 D3 B3 D4 G4 B4', 'G1'), (6, 'A2 E3 A3 C#4 E4 A4', 'A1')]
arp(g, 0, 8, .25, [(b, ' '.join(c.split()[1:])) for b, c, _ in CH], lambda u: .04 + .08 * u, bright=2)
for b, c, r in CH: add('slow', g(b), g(b + 2) - g(b), ' '.join(c.split()[1:5]), 92); add('choir', g(b), g(b + 2) - g(b), ' '.join(c.split()[2:5]), 92); sub(g(b), g(b + 2) - .03, r, .16 + .015 * b); add('timp', g(b), .5, n(r) + 12, 58 + b * 5) if b else 0; add('brass', g(b), g(b + 2) - g(b), ' '.join(c.split()[:3]), 60 + b * 4) if b >= 4 else 0
[syn(kick(), g(b), .2 + .05 * b, 0, .06) for b in range(2, 8)]; [syn(snare(), g(b), .06 + .02 * b, 0, .35) for b in (3, 5, 7)]; [syn(shaker(), g(i / 4), .05 + .005 * i, .3, .1) for i in range(8, 32)]; [add('timp', 116.55 + i * .06, .1, 'A2', 50 + i * 3.6) for i in range(14)]
Z = 117.42; [add(i, Z, d, p, v) for i, d, p, v in (('strings', 1.9, 'D4 A4 D5 F#5 A5', 104), ('violin', 1.9, 'D6', 90), ('slow', 2.1, 'D3 A3 D4 F#4', 96), ('choir', 2.0, 'D4 F#4 A4 D5', 98), ('horn', 1.7, 'A3 D4 F#4', 100), ('brass', 1.5, 'D3 A3 D4', 84), ('tuba', 1.6, 'D2', 90), ('timp', 1.5, 'D2', 104), ('bells', 2.4, 'D5', 86), ('taiko', .8, 'D3', 96), ('piano', 2.6, 'D2 A2 D3', 90))]; syn(cym(3.6), Z, .5, .1, .5); sub(Z, 119.7, 'D2', .28); pad(Z, 119.2, 'D3 A3 F#4 A4', .06, 2600, .05, .9); syn(riser(1.1, 900, 7000), Z - 1.1, .16, 0, .4)
[add('celesta', t, 1.6, p, v) for t, p, v in ((118.45, 'A5', 78), (118.8, 'D6', 74), (119.2, 'E6', 66))]
swell('strings', (112.6, .3), (114.5, .62), (117.4, 1), (118.4, .8), (119.5, 0)); swell('slow', (112.7, .5), (117.4, .95), (118.4, .75), (119.7, 0)); swell('choir', (112.6, .2), (115, .6), (117.4, .98), (118.4, .8), (119.6, 0)); swell('horn', (0, 1), (117.4, 1), (118.2, .8), (119.2, 0)); swell('brass', (0, 1), (117.4, 1), (118, .7), (119, 0)); swell('violin', (0, 1), (117.5, 1), (119.4, 0))

# ==== SOUND EFFECTS =============================================================================================
fx(ignite(), .14, .5, -.1); fx(crackle(3.6, 8, 1), .3, .12); [fx(ignite(.4), 1.2 + i * .115, .13, -.8 + i * .11, .3) for i in range(15)]; fx(whoosh(1.4, 250, 1500, .5), .72, .16, 0); [fx(pop(420 + 90 * i, .12), 2.45 + i * .09, .24, -.4 + .12 * i) for i in range(8)]
fx(whoosh(.5, 900, 200, .4), 3.82, .26, .2); fx(wind(3.4, 2), 4.1, .10); fx(thud(.5, 62), 6.10, .85); fx(paper(.2, 3), 6.13, .22); fx(crickets(.92), 6.62, .13, .6, .4); fx(tick(1800), 7.9, .1, -.3)
# tape rewind: noisy chirps that accelerate, over the reversed waltz (added after the stems render)
for i in range(30): u = i / 29; t = 9.19 + 2.45 * u ** .82; fx(bloop(2600 - 1500 * u, 900 + 300 * np.sin(i * 7), .07), t, .055, .7 * np.sin(i * 2.4), .1)
fx(whoosh(2.7, 2600, 240, .82), 9.1, .3); [fx(pop(f, .14, .55), t, .5, p) for t, f, p in ((9.81, 700, .1), (10.37, 860, -.1), (10.89, 1040, .1))]; fx(bloop(300, 900, .3), 11.4, .28); [fx(heartbeat(), t, .5, 0, .1) for t in (12.35, 13.2, 14.05, 14.9, 15.8, 16.7)]; fx(whoosh(2.3, 180, 900, .55), 13.95, .15); fx(whoosh(1.7, 180, 1000, .55), 17.85, .2); fx(sparkle(.9, 10, seed=8), 12.1, .10); fx(bubbles(6.5, 34, 6, (240, 620)), 20.9, .10, 0, .3)
[(fx(squelch(.36, 260 + 60 * i, i), t - .1, .34, (-.2, .2, -.1)[i]), fx(pop(480 + 120 * i, .16), t + .06, .4, (-.2, .2, -.1)[i])) for i, t in enumerate((21.9, 23.35, 24.2))]; fx(whoosh(2.6, 200, 2200, .7), 24.4, .26); [fx(pop(520 + 34 * i, .07), 24.75 + 2.3 * (i / 23) ** .7, .10, .8 * np.sin(i * 1.3)) for i in range(24)]
fx(crackle(7.2, 9, 5), 27.4, .15); [(fx(whoosh(.32, 500, 1500, .6), t - .16, .16, p), fx(ignite(.5), t, g2, p)) for t, p, g2 in ((28.4, -.35, .28), (28.9, 0, .28), (29.62, .3, .4))]; fx(bp(noise(.9), 1800, 7000) * np.exp(-tt(.9) * 5), 31.76, .10, -.3, .4); fx(whoosh(.5, 700, 260, .2), 31.72, .12, -.3); [(fx(whoosh(.28, 500, 1800, .6), 32.3 + .32 * i, .14, -.5 + i * .16), fx(ignite(.32), 32.44 + .32 * i, .15, -.5 + i * .16)) for i in range(7)]
fx(whoosh(2.9, 140, 1900, .55, .7), 34.5, .6); fx(rumble(3.0, 110), 34.5, .55); [fx(whoosh(.26, 1800, 500, .5), 35.0 + i * .3, .15, .8 * (-1) ** i, .3) for i in range(8)]; fx(wind(5.2, 9, 300, 1100), 37.0, .34, -.2, .3); fx(wind(5.2, 12, 700, 2200), 37.0, .12, .5, .3); fx(trumpet_far(1.5), 38.3, .13, .5, .9); fx(trumpet_far(1.2), 40.4, .09, -.4, .9); [fx(thud(.5, 44), 37.7 + i * .62, .28, .3, .3) for i in range(7)]; fx(crackle(4.4, 10, 8), 37.5, .13)
fx(whoosh(.7, 1500, 300, .4), 41.7, .24); [fx(squeak(1300 + 240 * np.sin(i * 5), .1), 42.0 + i * .29, .05, .7 * np.sin(i * 3), .8) for i in range(8)]; fx(roar(1.2), 42.35, .22, .1, .5); fx(roar(.7), 44.9, .15, .1, .5); fx(rumble(1.7, 160), 44.0, .5); fx(riser(1.62, 140, 3800), 44.0, .85); fx(boom(4.2, 34), 45.62, 1.35, 0, .45); fx(bp(noise(1.6), 200, 9000) * np.exp(-tt(1.6) * 3.4), 45.62, .55, 0, .5); fx(rumble(3.4, 120, 9) * np.exp(-tt(3.4) * .7), 45.7, 1.0, 0, .3); fx(whoosh(1.4, 1600, 160, .12), 45.75, .4)
fx(rumble(4.7, 70, 4) * np.linspace(1, .25, int(4.7 * SR)), 47.7, .5); [fx(tick(700 + 500 * R.random(), .05), 48.1 + i * .33 + R.random() * .15, .12, R.uniform(-.7, .7)) for i in range(12)]; [fx(squeak(1700, .09), t, .12, .1) for t in (49.15, 49.33, 51.2)]; [fx(noise(.05) * np.hanning(int(.05 * SR)), 50.1 + i * .11, .05, .1) for i in range(6)]
[(fx(bloop(260, 760, .14), t, .42, p), fx(pop(620, .1), t + .08, .3, p)) for t, p in ((52.38, -.1), (52.96, .15))]; fx(squeak(1500, .12), 53.45, .12, 0); fx(whoosh(.8, 400, 1800, .6), 54.0, .3); fx(lp(noise(5.6), 700) * (.6 + .4 * np.sin(TAU * .3 * tt(5.6))) * ar(5.6, .5, .5), 54.2, .055); fx(bubbles(2.8, 22, 3), 54.4, .16); fx(splash(1.5), 57.0, .5); [(fx(squelch(.42, 150 + 20 * i, 5 + i), t, .55), fx(thud(.3, 90), t + .1, .3)) for i, t in enumerate((57.6, 58.2, 58.72))]; fx(whoosh(.35, 500, 1600), 59.38, .24)
fx(alarm(4, .42), 59.7, .15, -.3, .15); fx(paper(.5, 2), 60.6, .34, .3); fx(thud(.3, 120), 60.95, .32, .3); [fx(tick(2600 + 300 * (i % 3), .03), 61.4 + i * .085 + .03 * (i % 2), .10, -.3, .1) for i in range(20)]; fx(bloop(330, 170, .4), 62.6, .10); fx(whoosh(.5, 300, 1200), 63.2, .2); fx(bubbles(5, 26, 11, (180, 520)), 63.5, .13, 0, .3); fx(gulp(), 65.82, .85); fx(squelch(.4, 170, 9), 65.7, .4); fx(bloop(200, 120, .3), 66.5, .1); fx(zap(.55), 67.0, .16, 0, .4); fx(ignite(.8), 67.48, .35); fx(sparkle(1.1, 18, seed=5, rise=1), 67.45, .22); fx(pop(300, .2, 2.4), 68.94, .4); fx(whoosh(.45, 300, 1400), 68.45, .24); [fx(zap(.25), 69.3 + .47 * i, .05, .4 * (-1) ** i, .3) for i in range(4)]
fx(whoosh(.9, 900, 90, .3), 71.2, .4); fx(rumble(4.6, 60, 7), 71.3, .75); fx(bubbles(4.0, 20, 9, (110, 300)), 71.6, .22, 0, .6); [fx(heartbeat(), t, .5, 0, .2) for t in (73.4, 74.35, 75.05)]; fx(riser(.55, 300, 4000), 75.27, .22); fx(ignite(1.3), 75.8, .85, 0, .6); fx(boom(2.4, 48), 75.81, .4, 0, .6); fx(sparkle(1.6, 30, seed=9), 75.85, .3); fx(crackle(2.2, 12, 12), 75.9, .2); fx(whoosh(1.3, 300, 2600, .6), 77.7, .22); fx(sparkle(1.0, 20, seed=12, rise=1), 77.95, .16)
[(fx(boom(1.8, 40 - i), 78.98 + i * .3, .62, (-.3, .3, -.2, .2, 0)[i], .5), fx(bp(noise(.5), 1200, 8000) * np.exp(-tt(.5) * 9), 78.98 + i * .3, .24, (-.3, .3, -.2, .2, 0)[i], .5)) for i in range(5)]; fx(wind(3.3, 21, 400, 1400), 80.9, .17, 0, .5); fx(crackle(3.2, 7, 14), 81, .13); fx(whoosh(.6, 300, 2200, .7), 83.6, .3)
[(fx(whoosh(.34, 500, 2400, .6), t - .2, .3, -.4), fx(ignite(.42), t - .02, .4), fx(pop(500 + 90 * i, .12), t, .26)) for i, t in enumerate(PASS)]; [fx(thud(.12, 130), 84.0 + i * .135, .10, .1, .1) for i in range(31)]; fx(whoosh(.9, 300, 3200, .7), 87.5, .36); fx(whoosh(3.6, 220, 700, .5), 88.3, .16); [fx(bell(n('D6') + (0, 2, 4, 7, 9, 12)[i % 6], .5), 89.4 + i * .1, .05, .8 * np.sin(i), .5) for i in range(22)]
[fx(whoosh(.36, 600, 2600, .5), t - .2, .3, (-1) ** i * .3) for i, t in enumerate((92.15, 94.42, 95.92, 97.06))]; fx(sparkle(1.0, 12, seed=22), 92.95, .14); fx(wind(1.8, 31, 900, 3200), 94.4, .07, .2); [fx(squeak(2700 + 500 * (i % 2), .07), 94.9 + i * .13, .06, -.4, .4) for i in range(4)]; fx(bark(), 96.18, .30, .1); fx(bark(), 96.42, .25, .1); fx(tick(1500, .05), 96.24, .1); fx(stretch(1.0), 97.05, .12, .2); fx(pop(700, .1), 98.05, .28, .2); fx(whoosh(.6, 260, 900, .5), 98.75, .16)
[fx(ignite(.5), t, .34, p) for t, p in ((99.29, 0), (99.54, .3), (99.62, -.3))]; [fx(ignite(.34), 100.2 + i * .05, .16, .85 * np.sin(i * 2.1), .4) for i in range(16)]; fx(crackle(2.8, 14, 15), 99.4, .15); fx(crickets(6.4), 102.1, .022, .5, .4); fx(wind(7, 40, 200, 700), 102, .075); [fx(whoosh(.7, 4200, 1500, .25), t, .07, p, .8) for t, p in ((102.9, -.5), (106.2, .5))]; fx(sparkle(2.8, 22, seed=30, rise=1), 104.7, .10)
fx(ignite(.9), 108.97, .5); fx(crackle(3.6, 9, 17), 109.0, .2); fx(whoosh(.6, 300, 800, .7), 112.05, .1); fx(ignite(1.1), 112.6, .75, .2, .5); fx(sparkle(1.4, 22, seed=33), 112.65, .22); fx(crackle(2.6, 12, 19), 112.7, .2); [fx(ignite(.32), 113.0 + 2.6 * (i / 44) ** .72, .16 * (1 - i / 60), .9 * np.sin(i * 1.9), .5) for i in range(45)]; fx(whoosh(3.6, 160, 1700, .72), 113.6, .3); fx(sparkle(3.6, 60, 90, 112, seed=35), 114.4, .14); fx(ignite(1.4), 116.4, .42, 0, .8)

# ==== RENDER + MIX ==============================================================================================
tmp = tempfile.mkdtemp(); jobs = {k: v for k, v in NOTES.items() if v}
def stem(k): p = f"{tmp}/{k}.mid"; write_midi(p, jobs[k], INST[k][0], sorted(CC[k]) if k in CC else None); return k, render_midi(p)
with ThreadPoolExecutor(int(os.environ.get("JOBS", 4))) as ex: stems = dict(ex.map(stem, jobs))
for k, a in stems.items():
    _, gd, pan, send = INST[k]; a = hp(a, 40 if k in ('tuba', 'timp', 'taiko', 'bass', 'piano') else 90) * db(gd); m = a.mean(1, keepdims=True); a = m + (a - m) * .9; a = a * np.array([[np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)]]) * 1.41; MUS += a; MUSW += a * send
# the rewind: play the waltz backwards, faster and faster
src = MUS[int(.3 * SR):int(7.4 * SR)][::-1]; d = 2.45; u = np.linspace(0, 1, int(d * SR)); pos = (len(src) - 2) * (u * .45 + u ** 2 * .55); i = pos.astype(int); f = (pos - i)[:, None]; rw = bp(src[i] * (1 - f) + src[i + 1] * f, 300, 4200) * ar(d, .12, .12)[:, None]; put(MUS, MUSW, rw, 9.12, 1.5, 0, .15)
hall, room = make_ir(2.7, .028, 5200, 1), make_ir(1.1, .010, 7000, 2); music = MUS + conv(MUSW, hall) * db(-11.5); effects = FX + conv(FXW, hall) * db(-8)

# voice: clean, warm, close
v, sr = sf.read(f"{root}/assets/narration.wav"); v = resample_poly(v, SR, sr); V = np.zeros(N); V[:min(N, len(v))] = v[:N]; V = hp(V, 75, 3); V = V - .22 * bp(V, 260, 480, 1) + .16 * lp(V, 190, 1) + .2 * bp(V, 2600, 5200, 1)
env = lambda x, a, r: _env(np.abs(x), a, r)
def _env(x, a, r, hop=48):
    y = np.maximum.reduceat(x, np.arange(0, len(x), hop)); ka, kr = np.exp(-hop / SR / a), np.exp(-hop / SR / r); o = np.zeros(len(y)); s = 0.
    for i, z in enumerate(y): s = z + (s - z) * (ka if z > s else kr); o[i] = s
    return np.interp(np.arange(len(x)), np.arange(len(y)) * hop, o)
e = env(V, .004, .09); lev = 20 * np.log10(e + 1e-6); ref = np.percentile(lev[lev > -45], 70); gr = -np.clip(lev - (ref - 9), 0, None) * (1 - 1 / 2.6); V = V * db(gr); s = bp(V, 5500, 10500, 2); V = V - s * np.clip(1 - .035 / (env(s, .001, .03) + 1e-6), 0, .65)
act = np.abs(V) > .01; V = V / np.sqrt((V[act] ** 2).mean()) * db(-18.5); vs = np.stack([V, V], 1); vs = vs + conv(vs * .5, room) * db(-19)
# duck music and effects under the voice
sp = np.zeros(N)
for l in NAR["lines"]: sp[int((l["start"] - .10) * SR):int((l["end"] + .10) * SR)] = 1
k = np.hanning(int(.34 * SR)); sp = fftconvolve(sp, k / k.sum(), "same"); auto = curve([(0, .8), (12, .8), (12.3, 1), (20.6, 1), (20.9, .8), (27.3, .8), (27.5, 1.05), (34.5, 1), (45.6, 1.05), (47.7, 1), (54.5, .95), (59.5, .72), (63.4, .85), (71.4, .72), (75.2, .72), (75.8, 1.05), (80.6, 1.05), (84, .8), (88.1, .82), (91.4, .82), (91.6, 1.05), (92.1, .95), (99, .95), (102, 1.15), (108.9, 1.15), (112.6, .95), (113.4, 1.1), (117.4, 1.2), (120, 1.2)])
lvl = env(lp(music.mean(1), 6000), .02, .4); norm = np.clip((db(-17) / (lvl + 1e-4)) ** .62, .55, 3.0)  # gentle levelling so quiet cues stay audible
music *= (norm * auto * db(-6.2 * sp) * db(.8))[:, None]; mid = music.mean(1); music -= (bp(mid, 1200, 4200, 1) * .32 * sp)[:, None]; effects *= (db(-5.0 * sp - 2.5) * curve([(0, 1), (42.2, 1), (44, .7), (45.5, .72), (46.1, .72), (46.3, 1.05), (79.9, 1), (80.6, .42), (81.6, 1)]))[:, None]
fade = curve([(0, 0), (.04, 1), (119.0, 1), (119.95, 0)]); L = int(TOTAL * SR); mix = ((music + effects) * fade[:, None] + vs)[:L]; mix = hp(mix, 26); mix = np.tanh(mix * .95) / .95
os.makedirs(f"{root}/out", exist_ok=True); raw = f"{root}/out/premix.wav"; sf.write(raw, mix, SR, subtype="FLOAT"); [sf.write(f"{root}/out/stem_{k}.wav", (a[:L] * .5), SR) for k, a in dict(music=music, fx=effects, voice=vs).items()] if '--stems' in sys.argv else 0
# loudness: linear gain to −15 LUFS, then an oversampled limiter at −1.2 dBTP
def ff(*a): return subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-y", *a], capture_output=True, text=True).stderr
def lufs(p): t = ff("-i", p, "-af", "ebur128=peak=true", "-f", "null", "-").split("Summary:")[1]; return float(re.search(r"I:\s+(-?[\d.]+)", t)[1]), float(re.search(r"Peak:\s+(-?[\d.]+)", t)[1])
I, _ = lufs(raw); out = f"{root}/assets/mix.wav"; g = -15.0 - I
for _ in range(2): ff("-i", raw, "-af", f"volume={g:.2f}dB,aresample=192000,alimiter=limit={db(-1.4):.4f}:attack=4:release=60:level=false,aresample=48000", "-c:a", "pcm_s16le", out); I2, P = lufs(out); g += -15.0 - I2
print(f"mix {I2:.1f} LUFS, true peak {P:.1f} dBTP, {len(mix) / SR:.1f}s"); os.remove(raw)

"""Kokoro-82M narration + exact word timings.
usage: narrate.py [voice] [out_prefix]"""
import json, sys, os, re
os.environ.setdefault("ONEDNN_MAX_CPU_ISA", "AVX2")  # AMX conv path is pathologically slow on some VMs
import numpy as np, soundfile as sf
from kokoro import KPipeline
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.dirname(here)
spec = json.load(open(f"{root}/script/narration.json"))
voice = sys.argv[1] if len(sys.argv) > 1 else spec["voice"]
prefix = sys.argv[2] if len(sys.argv) > 2 else f"{root}/assets/narration"
SR = 24000
pipe = KPipeline(lang_code='b' if voice[0] == 'b' else 'a', repo_id='hexgrad/Kokoro-82M')

def trim(a, thr=0.006, pad=0.035):
    e = np.abs(a); k = np.where(e > thr)[0]
    s = max(0, k[0]-int(pad*SR)); f = min(len(a), k[-1]+int(pad*2.2*SR))
    return a[s:f], s/SR

t = spec["leadIn"]; out = np.zeros(int(SR*(spec["total"]+5))); lines = []
words_total = 0
for L in spec["lines"]:
    res = list(pipe(L["text"], voice=voice, speed=L["speed"], split_pattern=None))
    assert len(res) == 1
    a = res[0].audio.numpy(); a, off = trim(a)
    n = min(len(a), 240); a[:n] *= np.linspace(0, 1, n); a[-480:] *= np.linspace(1, 0, 480)
    i = int(t*SR); out[i:i+len(a)] += a
    ws = [{"w": k.text, "t0": round(t+k.start_ts-off, 3), "t1": round(t+k.end_ts-off, 3)}
          for k in res[0].tokens if re.search(r"\w", k.text) and k.start_ts is not None]
    d = len(a)/SR
    lines.append({"id": L["id"], "text": L["text"], "start": round(t, 3), "end": round(t+d, 3), "words": ws})
    words_total += len(re.findall(r"[\w'’-]+", L["text"]))
    t += d + L["gap"]
print(voice, "words", words_total, "speech end", round(t, 2))
sf.write(prefix+".wav", out[:int(SR*spec["total"])], SR)
json.dump({"voice": voice, "total": spec["total"], "speechEnd": round(t, 3), "lines": lines}, open(prefix+".json", "w"), indent=1)

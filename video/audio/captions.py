"""captions.py — writes script/captions.srt and script/NARRATION.md from the measured word timings."""
import json, os, re
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); d = json.load(open(f"{root}/assets/narration.json")); L = d["lines"]
tc = lambda t: f"{int(t // 3600):02}:{int(t // 60) % 60:02}:{int(t) % 60:02},{int(round(t % 1 * 1000)) % 1000:03}"
with open(f"{root}/script/captions.srt", "w") as f:
    for i, l in enumerate(L): f.write(f"{i + 1}\n{tc(l['start'])} --> {tc(min(l['end'] + .25, L[i + 1]['start'] - .02 if i + 1 < len(L) else 999))}\n{l['text']}\n\n")
words = sum(len(re.findall(r"[\w'’-]+", l["text"])) for l in L)
with open(f"{root}/script/NARRATION.md", "w") as f:
    f.write(f"# You Are Four Billion Years Old: narration\n\n{words} words, one voice, close and unhurried. Times are measured from the recorded take.\n\n| In | Out | Line |\n|---|---|---|\n")
    for l in L: f.write(f"| {l['start']:.2f} | {l['end']:.2f} | {l['text']} |\n")
print(words, "words")

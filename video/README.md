# You Are Four Billion Years Old

A two-minute animated film generated entirely from code: pictures, voice, music and sound effects.
No stock art, no video model, no editing software.

| | |
|---|---|
| Film | `out/four-billion-years.mp4` (1920×1080, 60 fps, 120 s, H.264 + AAC) |
| Narration script | [`script/NARRATION.md`](script/NARRATION.md), captions in [`script/captions.srt`](script/captions.srt) |
| Storyboard | [`STORYBOARD.md`](STORYBOARD.md), 30 shots with timestamps |

## Rebuild it

Needs Node 22+, Python 3.12 or newer, ffmpeg 6+ (libx264), FluidSynth and the FluidR3 GM soundfont.

```bash
sudo apt-get install -y ffmpeg fluidsynth fluid-soundfont-gm
python3 -m venv .venv && . .venv/bin/activate && pip install -r requirements.txt
./build.sh                 # score → frames → MP4, about 10–15 min on 4 cores, no GPU
```

The recorded narration is included. To synthesise it again, use Python 3.12 exactly (Kokoro does not support 3.13): `sudo apt-get install -y espeak-ng`, `pip install -r requirements-voice.txt`, then `./build.sh --voice`. Same script and voice give the same timing. If you change either, word-keyed animation follows by itself, but shot cuts (`src/shots/`) and the score (`audio/score.py`) use fixed film times and need retiming.

Useful while editing:

```bash
node src/still.js sheet.png 45.6 75.8 112.7 --cols 3 --w 640     # contact sheet of chosen moments
node src/still.js sheet.png --range 83 92 0.25 --cols 8 --w 240  # dense sheet of a passage
node src/render.js --from 83 --to 92                             # re-render only those seconds
RESUME=1 ./build.sh                                              # keep finished chunks
python3 audio/score.py --stems                                   # also write music / fx / voice stems
```

Environment knobs: `JOBS`, `CRF`, `PRESET`, `PYTHON`, `SOUNDFONT`.

## How it works

```
script/narration.json ─► audio/narrate.py ─► narration.wav + word timings
                                                  │
        ┌─────────────────────────────────────────┴──────────────┐
src/cues.js  (q('fish','drags') → seconds)               audio/score.py
        │                                                        │
src/shots/act1–4.js  30 shots, each draw(ctx, T)         music, effects, ducking, loudness
        │                                                        │
src/film.js  transitions, bloom, vignette, grain                 │
        │                                                        │
src/render.js  parallel 1-second chunks ───► ffmpeg ◄────────────┘
```

- **Renderer.** Skia through [`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas). Every frame is a pure function of time, so any frame can be drawn alone and rendering is parallel and resumable.
- **Drawing.** `src/lib.js` holds easing, springs, shaded-shape helpers and a parallax camera. `chars.js`, `creatures.js` and `props.js` are the original cast and scenery, all drawn procedurally and rigged with IK limbs, blinking and breathing.
- **Voice.** Kokoro-82M (`af_heart`), which also returns the word timings that drive most of the animation.
- **Score.** Written in film time in `audio/score.py`, so every cut lands on a downbeat. FluidSynth plays the orchestra; NumPy provides the synths, reverb and every sound effect.
- **Mix.** Voice at the front, music ducked under it, −15 LUFS, true peak below −1 dBTP.

## Science notes

- **"Four billion years"** is rounded. A 2024 study puts the last universal common ancestor at about 4.2 billion years ([Moody et al.](https://ui.adsabs.harvard.edu/abs/2024NatEE...8.1654M), [Bristol summary](https://bristol.ac.uk/news/2024/july/luca.html)).
- **"You have never died"** is about your cell line: each cell came from the division or fusion of living cells, with no gap.
- **The egg inside your grandmother.** Egg precursors (oocytes) form before birth ([fact check](https://ca.news.yahoo.com/fact-check-posts-claim-eggs-130000010.html)).
- **"Quite possibly hiding in a hole."** Shelter in burrows or water is a leading idea for how mammals survived the impact, not a settled fact ([National Geographic](https://www.nationalgeographic.com/science/article/the-mammals-who-lived), [University of Michigan](https://news.umich.edu/?p=75117)).
- **The fish** is modelled on *Tiktaalik*, about 375 million years old ([Harvard Gazette](https://news.harvard.edu/gazette/story/2014/01/fin-to-limb/)). The narration says "a fish" because it may be a close cousin rather than a direct ancestor.
- **The swallowed cell** is the origin of mitochondria, roughly two billion years ago ([review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8175736/)).
- **The first cell at a hydrothermal vent** is one leading hypothesis for where life began.

## Third-party material

| Item | Licence |
|---|---|
| Baloo 2 typeface (`assets/fonts`) | SIL OFL 1.1, text included |
| Kokoro-82M voice model (not included, downloaded by `narrate.py`) | Apache-2.0 |
| FluidR3 GM soundfont (not included, installed by apt) | MIT |
| `@napi-rs/canvas` | MIT |

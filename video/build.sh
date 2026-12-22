#!/usr/bin/env bash
# Rebuilds the whole film from source.   ./build.sh [--voice]
#   --voice  also re-synthesises the narration (needs the Python packages in requirements-voice.txt)
set -euo pipefail
cd "$(dirname "$0")"; PY=${PYTHON:-python3}; JOBS=${JOBS:-$(nproc)}; OUT=out/four-billion-years.mp4
[ -d node_modules ] || npm ci
if [[ "${1:-}" == --voice || ! -f assets/narration.wav ]]; then "$PY" audio/narrate.py; fi
"$PY" audio/captions.py
"$PY" audio/score.py                                # -> assets/mix.wav   (48 kHz stereo, -15 LUFS)
node src/render.js --jobs "$JOBS" ${RESUME:+--resume}  # -> out/chunks/NNNN.mkv (one per second, near-lossless)
for f in out/chunks/[0-9]*.mkv; do echo "file '$PWD/$f'"; done > out/chunks/list.txt
ffmpeg -y -loglevel error -stats -f concat -safe 0 -i out/chunks/list.txt -i assets/mix.wav -map 0:v -map 1:a \
  -c:v libx264 -preset "${PRESET:-medium}" -crf "${CRF:-21}" -maxrate 12M -bufsize 24M -profile:v high -level 4.2 -pix_fmt yuv420p -g 120 -bf 3 \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -c:a aac -b:a 320k -t 120 -movflags +faststart -metadata title="You Are Four Billion Years Old" "$OUT"
ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames,duration -of compact "$OUT"

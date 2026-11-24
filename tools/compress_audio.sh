#!/usr/bin/env bash
# Builds shippable audio from the originals in sfx_src/ (committed, never shipped):
#   - loops + music: mono, 64 kbps (music 80 kbps) into public/sfx/
#   - every other sound: one sprite, public/sfx/oneshots.mp3 + oneshots.json (one request)
# New files from tools/gen_sfx.mjs land in public/sfx/; they are moved into sfx_src/ first.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p sfx_src
for f in public/sfx/*.mp3; do
  n=$(basename "$f")
  [ "$n" = oneshots.mp3 ] && continue
  [ -f "sfx_src/$n" ] || cp "$f" "sfx_src/$n"
done
for n in blast_loop rinse_loop soap_loop hit_ceramic hit_metal hit_glass hit_rubber hit_plush ambience music; do
  br=64k; [ "$n" = music ] && br=80k
  # Loops share one loudness (ambience sits lower, as a bed) so switching never jumps.
  af=""
  if [ "$n" != music ]; then
    target=-21; [ "$n" = ambience ] && target=-26
    mean=$(ffmpeg -hide_banner -i "sfx_src/$n.mp3" -af volumedetect -f null - 2>&1 | awk '/mean_volume/ {print $5}')
    af="-af volume=$(awk -v t=$target -v m="$mean" 'BEGIN {print t - m}')dB,alimiter=limit=0.9"
  fi
  ffmpeg -hide_banner -loglevel error -y -i "sfx_src/$n.mp3" $af -ac 1 -ar 44100 -b:a "$br" "public/sfx/$n.mp3"
done
python3 tools/sprite_sfx.py
du -sh public/sfx

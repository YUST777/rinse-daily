#!/usr/bin/env bash
# Takes the hiss out of the generated water loops: raw ElevenLabs output lives in
# sfx_raw/, the tamed copy (warm lowpass, small bass lift, same loudness) in public/sfx/.
# Run after tools/gen_sfx.mjs: bash tools/tame_sfx.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p sfx_raw
TARGET=-22 # mean dB for every loop, so switching tools never jumps in volume
for f in blast_loop rinse_loop soap_loop hit_ceramic hit_metal hit_glass hit_rubber; do
  [ -f "sfx_raw/$f.mp3" ] || cp "public/sfx/$f.mp3" "sfx_raw/$f.mp3"
  eq="lowpass=f=3800,lowpass=f=3800,bass=g=4:f=250"
  mean=$(ffmpeg -hide_banner -i "sfx_raw/$f.mp3" -af "$eq,volumedetect" -f null - 2>&1 | awk '/mean_volume/ {print $5}')
  gain=$(awk -v t=$TARGET -v m="$mean" 'BEGIN {print t - m}')
  ffmpeg -hide_banner -loglevel error -y -i "sfx_raw/$f.mp3" -af "$eq,volume=${gain}dB,alimiter=limit=0.9" -b:a 128k "public/sfx/$f.mp3"
  echo "$f: ${mean} dB -> $TARGET dB"
done

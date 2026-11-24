#!/usr/bin/env bash
# Shrinks public/sfx for shipping: mono, 64 kbps (sfx) / 80 kbps (music), 44.1 kHz.
# Phone speakers and a webview don't need 128k stereo; this halves the download.
# Originals are kept once in sfx_src/ (gitignored) so re-runs never re-encode twice.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p sfx_src
for f in public/sfx/*.mp3; do
  n=$(basename "$f")
  [ -f "sfx_src/$n" ] || cp "$f" "sfx_src/$n"
  br=64k; [ "$n" = music.mp3 ] && br=80k
  ffmpeg -hide_banner -loglevel error -y -i "sfx_src/$n" -ac 1 -ar 44100 -b:a "$br" "$f"
done
du -sh public/sfx

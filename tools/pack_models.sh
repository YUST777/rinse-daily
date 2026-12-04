#!/usr/bin/env bash
# Compresses Blender's raw GLBs (bay + world + nature merged into env.glb) (models_raw/) into public/models: weld (merge
# duplicate vertices, lossless), textures to WebP, then meshopt + quantization at level high (filters; decoded in
# game.ts by MeshoptDecoder), then gzip to .glb.gz. Not every CDN gzips .glb (Cloudflare doesn't), so the game
# fetches the .gz and unzips it itself (DecompressionStream in game.ts loadGlb). Build raw first:
#   blender -b --python tools/make_assets.py -- models_raw
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
G() { npx -y @gltf-transform/cli@4.5.1 "$@"; }
pack() { # pack <welded.glb> <name>
  G webp "$1" "$tmp/webp.glb" >/dev/null 2>&1 || cp "$1" "$tmp/webp.glb" # no textures: nothing to convert
  G meshopt "$tmp/webp.glb" "$tmp/out.glb" --level high --quantize-texcoord 14 >/dev/null
  gzip -9nc "$tmp/out.glb" > "public/models/$2.glb.gz"
  rm -f "public/models/$2.glb"
  echo "$2: $(stat -c%s "public/models/$2.glb.gz") bytes"
}
# The whole environment (wash bay, street, nature kit) ships as one file: one request.
ENV="bay world nature"
G merge models_raw/bay.glb models_raw/world.glb models_raw/nature.glb "$tmp/env_merged.glb" --merge-scenes >/dev/null
G weld "$tmp/env_merged.glb" "$tmp/env.glb" >/dev/null
pack "$tmp/env.glb" env
for f in models_raw/*.glb; do
  n=$(basename "$f" .glb)
  [[ " $ENV " == *" $n "* ]] && continue
  G weld "$f" "$tmp/w.glb" >/dev/null
  pack "$tmp/w.glb" "$n"
done

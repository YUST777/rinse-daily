#!/usr/bin/env bash
# Compresses Blender's raw GLBs (models_raw/) into public/models: weld (merge
# duplicate vertices, lossless) then meshopt + quantization (decoded in game.ts
# by MeshoptDecoder). Build raw first:
#   blender -b --python tools/make_assets.py -- models_raw
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for f in models_raw/*.glb; do
  n=$(basename "$f")
  npx -y @gltf-transform/cli@4.5.1 weld "$f" "$tmp/$n" >/dev/null
  npx -y @gltf-transform/cli@4.5.1 meshopt "$tmp/$n" "public/models/$n" --level medium --quantize-texcoord 14 2>&1 | tail -1
done

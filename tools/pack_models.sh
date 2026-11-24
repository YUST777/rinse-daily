#!/usr/bin/env bash
# Compresses Blender's raw GLBs (bay + world + nature merged into env.glb) (models_raw/) into public/models: weld (merge
# duplicate vertices, lossless) then meshopt + quantization (decoded in game.ts
# by MeshoptDecoder). Build raw first:
#   blender -b --python tools/make_assets.py -- models_raw
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
# The whole environment (wash bay, street, nature kit) ships as one file: one request.
ENV="bay world nature"
npx -y @gltf-transform/cli@4.5.1 merge models_raw/bay.glb models_raw/world.glb models_raw/nature.glb "$tmp/env_merged.glb" --merge-scenes >/dev/null
npx -y @gltf-transform/cli@4.5.1 weld "$tmp/env_merged.glb" "$tmp/env.glb" >/dev/null
npx -y @gltf-transform/cli@4.5.1 meshopt "$tmp/env.glb" public/models/env.glb --level medium --quantize-texcoord 14 2>&1 | tail -1
for f in models_raw/*.glb; do
  n=$(basename "$f")
  [[ " $ENV " == *" ${n%.glb} "* ]] && continue
  npx -y @gltf-transform/cli@4.5.1 weld "$f" "$tmp/$n" >/dev/null
  npx -y @gltf-transform/cli@4.5.1 meshopt "$tmp/$n" "public/models/$n" --level medium --quantize-texcoord 14 2>&1 | tail -1
done

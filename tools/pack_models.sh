#!/usr/bin/env bash
# Compresses Blender's raw GLBs (models_raw/) into public/models with meshopt +
# quantization (decoded in game.ts by MeshoptDecoder). Build raw first:
#   blender -b --python tools/make_assets.py -- models_raw
set -euo pipefail
cd "$(dirname "$0")/.."
for f in models_raw/*.glb; do
  npx -y @gltf-transform/cli@4.5.1 meshopt "$f" "public/models/$(basename "$f")" --level medium --quantize-texcoord 14 2>&1 | tail -1
done

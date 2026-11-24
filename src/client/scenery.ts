// The world around the jobs: painted sky, lawn, and the Rinse wash bay
// (public/models/bay.glb, built by tools/make_assets.py).
import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { rng } from '../shared/daily';

export const SKY = /* glsl */ `
uniform vec3 sunDir;
varying vec3 vDir;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 c = mix(vec3(0.99, 0.88, 0.72), vec3(0.5, 0.74, 0.98), smoothstep(0.0, 0.16, h));
  c = mix(c, vec3(0.13, 0.38, 0.86), smoothstep(0.16, 0.8, h));
  float s = max(dot(d, sunDir), 0.0);
  c += vec3(1.0, 0.85, 0.6) * (pow(s, 600.0) * 4.0 + pow(s, 12.0) * 0.25);
  vec2 uv = d.xz / (d.y + 0.15) * 1.4;
  float cl = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { cl += a * n2(uv); uv *= 2.1; a *= 0.5; }
  cl = smoothstep(0.52, 0.8, cl) * smoothstep(0.02, 0.25, h);
  c = mix(c, vec3(1.0, 0.98, 0.95), cl * 0.85);
  gl_FragColor = vec4(c, 1.0);
}`;

// Mown-stripe lawn with speckle, drawn once on a canvas.
function lawnTexture() {
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    g.fillStyle = i % 2 ? '#5f9a3e' : '#68a545';
    g.fillRect(0, (i * s) / 8, s, s / 8);
  }
  const r = rng(11);
  for (let i = 0; i < 6000; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? 'rgba(40,80,20,0.25)' : 'rgba(150,200,90,0.2)';
    g.fillRect(r() * s, r() * s, 1, 2 + r() * 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(30, 30);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildSky(scene: THREE.Scene, sunDir: THREE.Vector3) {
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(150, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { sunDir: { value: sunDir.clone().normalize() } },
        vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SKY,
      })
    )
  );
  const lawn = new THREE.Mesh(new THREE.CircleGeometry(120, 48), new THREE.MeshStandardMaterial({ map: lawnTexture(), roughness: 1 }));
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.065;
  lawn.receiveShadow = true;
  scene.add(lawn);
}

export async function buildBay(scene: THREE.Scene, loader: GLTFLoader) {
  const bay = (await loader.loadAsync('/models/bay.glb')).scene;
  bay.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.receiveShadow = true;
    // The canopy would shade the whole bay; only small things cast.
    o.castShadow = !/Roof|Fascia|Text|Slab|Drain|Bar|Line/.test(o.name);
  });
  scene.add(bay);
  // The neighbourhood around the lot: street, houses, trees, hills (world.glb).
  const world = (await loader.loadAsync('/models/world.glb')).scene;
  world.traverse((o) => {
    if (o instanceof THREE.Mesh) o.receiveShadow = true; // too far to cast into the bay
  });
  scene.add(world);
}

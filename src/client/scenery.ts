// The world around the jobs: painted sky, lawn, and the Rinse wash bay
// (env.glb: bay + street + nature kit, built by tools/make_assets.py + make_forest.py, packed by tools/pack_models.sh).
import * as THREE from 'three';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { rng } from '../shared/daily';

export const SKY = /* glsl */ `
uniform vec3 sunDir;
uniform float uTime;
varying vec3 vDir;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * n2(p); p = p * 2.03 + 17.0; a *= 0.5; } return v; }
// Cumulus: big soft lumps (low octaves) with a cauliflower edge, drifting slowly.
float cloud(vec2 uv) {
  vec2 w = vec2(fbm(uv * 0.6 + 3.1), fbm(uv * 0.6 - 7.4)) - 0.5; // domain warp: billowy, not blotchy
  float d = fbm(uv + w * 1.2);
  return smoothstep(0.5, 0.68, d);
}
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  // Clear summer sky: pale haze at the horizon to a deep saturated blue overhead.
  vec3 c = mix(vec3(0.86, 0.93, 0.99), vec3(0.42, 0.68, 0.97), smoothstep(0.0, 0.18, h));
  c = mix(c, vec3(0.12, 0.4, 0.9), smoothstep(0.18, 0.75, h));
  float s = max(dot(d, sunDir), 0.0);
  c += vec3(1.0, 0.9, 0.7) * (pow(s, 800.0) * 5.0 + pow(s, 16.0) * 0.22);
  vec2 uv = d.xz / (d.y + 0.12) * 0.9 + vec2(uTime * 0.006, uTime * 0.002);
  float cl = cloud(uv);
  // Self-shadow: density a step toward the sun darkens the undersides.
  float sh = cloud(uv + normalize(sunDir.xz + 1e-4) * 0.08);
  vec3 lit = vec3(1.0, 0.99, 0.97), shade = vec3(0.68, 0.74, 0.84);
  vec3 cc = mix(lit, shade, clamp((cl - sh) * 2.5 + 0.35, 0.0, 1.0) * 0.8);
  cc += vec3(1.0, 0.92, 0.75) * pow(s, 8.0) * 0.25 * (1.0 - cl); // silver lining toward the sun
  cl *= smoothstep(0.02, 0.2, h);
  c = mix(c, cc, cl * 0.95);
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
        uniforms: { sunDir: { value: sunDir.clone().normalize() }, uTime: natureTime },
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

// The whole environment is one file (env.glb, packed by tools/pack_models.sh): the wash
// bay (two meshes: "Cast" casts shadows, "NoCast" is flat stuff and the canopy), the
// street and houses ("Road"), and the nature kit (A_* nodes, instanced by buildNature,
// never drawn as-is). Returns the kit.
export async function buildEnv(scene: THREE.Scene, loader: GLTFLoader) {
  const env = (await loader.loadAsync('/models/env.glb')).scene;
  const kit = new THREE.Group();
  for (const o of [...env.children]) if (o.name.startsWith('A_')) kit.add(o);
  env.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.receiveShadow = true;
    o.castShadow = o.name.startsWith('Cast'); // multi-material meshes load as Cast_1, Cast_2...
  });
  scene.add(env);
  return kit;
}

// Reflections from our own sky shader instead of a downloaded HDR: no request, and
// the paint mirrors the sky you actually see. A dark ground keeps lower panels grounded.
export function skyEnvironment(renderer: THREE.WebGLRenderer, sunDir: THREE.Vector3) {
  const s = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { sunDir: { value: sunDir.clone().normalize() }, uTime: { value: 0 } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: SKY,
    })
  );
  const ground = new THREE.Mesh(new THREE.CircleGeometry(45, 32), new THREE.MeshBasicMaterial({ color: 0x5d6650 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1;
  s.add(sky, ground);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(s, 0.02).texture;
  pmrem.dispose();
  return tex;
}

// ---- Nature: Lowpoly_Forest_Pack (trees, rocks) + LowPoly_Environment_Pack (bushes, grass,
// plants, logs), packed by tools/make_forest.py.
// Each asset is instanced (one draw per sub-mesh) and scattered with a fixed seed,
// keeping clear of the wash pad, the dish table, the road and the houses.

export const natureTime = { value: 0 }; // drives the wind sway; game.ts advances it

type Spot = { x: number; z: number; s: number; r: number };

type Rect = [number, number, number, number]; // x0, x1, z0, z1

// Lowpoly_Forest_Pack sizes vary wildly (oaks 7.6-15.8 m, rocks 1-15 m): these
// bring each to a believable size before the per-spot jitter.
const BASE: Record<string, number> = {
  OakTree1: 0.7, OakTree2: 0.85, OakTree3: 0.45, SpruceTree1: 0.6, SpruceTree2: 1.1, SpruceTree3: 0.55,
  Rock1: 0.45, Rock2: 0.4, Rock3: 0.35, Rock4: 0.45, Rock5: 0.4, Rock6: 0.3,
  BigRock1: 0.5, BigRock2: 0.5, BigRock3: 0.6,
  Bush_1: 0.55, Bush_2: 0.5, Bush_3: 0.5, Grass_1: 1, Grass_2: 1.4,
  Plant_1: 0.7, Plant_2: 0.8, Plant_3: 0.7, Plant_4: 0.5, Plant_5: 0.8, Plant_6: 0.9,
  Log_1: 0.7, Log_2: 0.7, Log_3: 0.7, Stone_1: 1.5,
};

const KEEP_OUT: Rect[] = [
  [-7.4, 7.4, -4.2, 6.4], // wash pad + canopy
  [7.6, 10.8, -1.4, 2.2], // garden bed
  [-60, 60, -21.2, -9.8], // road and pavements
  [-55, 55, -33, -21.6], // houses across the street
  [-44, -11, 12.5, 22], // houses behind the bay
  [11, 44, 12.5, 22],
  [-27, -17, -9, 10], // houses down the sides
  [17, 27, -9, 10],
];
const blocked = (x: number, z: number, pad = 0) =>
  KEEP_OUT.some(([x0, x1, z0, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);

function windy(m: THREE.Material) {
  if ((m as { userData: { windy?: boolean } }).userData.windy) return;
  m.userData.windy = true;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = natureTime;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
#ifdef USE_INSTANCING
float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
float h = clamp(position.y, 0.0, 4.0);
transformed.x += sin(uWind * 1.6 + ph) * 0.025 * h;
transformed.z += cos(uWind * 1.3 + ph * 1.3) * 0.018 * h;
#endif`
    );
  };
}

export function buildNature(scene: THREE.Scene, kit: THREE.Object3D, low: boolean) {
  kit.updateMatrixWorld(true);
  const rand = rng(20261124);
  const q = low ? 0.5 : 1; // phones get fewer rocks
  const plan: Record<string, Spot[]> = {};
  const add = (name: string, x: number, z: number, s: number) => (plan[name] ??= []).push({ x, z, s, r: rand() * Math.PI * 2 });
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
  // Scatter n of `names` in a ring around (cx, cz), outside the keep-out zones.
  const ring = (names: string[], n: number, r0: number, r1: number, s0: number, s1: number, pad = 0, cx = 0, cz = 1) => {
    for (let i = 0, tries = 0; i < n && tries < n * 20; tries++) {
      const a = rand() * Math.PI * 2;
      const r = Math.sqrt(r0 * r0 + rand() * (r1 * r1 - r0 * r0));
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      if (blocked(x, z, pad)) continue;
      add(pick(names), x, z, s0 + rand() * (s1 - s0));
      i++;
    }
  };
  const oaks = ['OakTree1', 'OakTree2', 'OakTree3'];
  const pines = ['SpruceTree1', 'SpruceTree2', 'SpruceTree3'];
  const rocks = ['Rock1', 'Rock2', 'Rock3', 'Rock4', 'Rock5', 'Rock6'];
  const bushes = ['Bush_1', 'Bush_2', 'Bush_3'];
  // Grass tufts and flowering plants thick round the bay, thinning with distance.
  ring(['Grass_1', 'Grass_2'], 600 * q, 7.6, 18, 0.8, 1.3, 0.3);
  ring(['Grass_1', 'Grass_2'], 500 * q, 18, 45, 0.9, 1.4, 0.3);
  ring(['Plant_1', 'Plant_2', 'Plant_3', 'Plant_4', 'Plant_5', 'Plant_6'], 140 * q, 7.8, 26, 0.8, 1.2, 0.4);
  ring(['Stone_1'], 60 * q, 7.6, 20, 0.8, 1.4, 0.2);
  ring(bushes, 40 * q, 9, 32, 0.8, 1.2, 1.2);
  ring(['Log_1', 'Log_2', 'Log_3'], 8, 15, 30, 0.8, 1.1, 2);
  // A low hedge of bushes in front of the spruces behind the back wall.
  for (let x = -12.5; x <= 12.5; x += 1.6) add(pick(bushes), x + (rand() - 0.5) * 0.4, 7.4 + rand() * 0.4, 0.75 + rand() * 0.2);
  // Rocks dotted in the lawn round the bay.
  ring(rocks, 40 * q + 10, 8, 26, 0.7, 1.3, 0.5);
  // Spruces in a row behind the back wall (the old hedge line).
  for (let x = -12; x <= 12; x += 3) add(pick(pines), x + (rand() - 0.5), 9 + rand() * 1.5, 0.6 + rand() * 0.3);
  // Oaks framing the lot, then a mixed wood out by the houses.
  ring(oaks, 10, 14, 20, 0.85, 1.15, 2.5);
  ring([...oaks, ...pines], 50, 20, 60, 0.9, 1.3, 2.5);
  for (let x = -54; x <= 54; x += 9) if (Math.abs(x) > 4) add(pick(oaks), x + (rand() - 0.5) * 2, -21.4 + (rand() - 0.5) * 0.4, 0.8 + rand() * 0.25); // street trees
  // Big boulders on the horizon.
  ring(['BigRock1', 'BigRock2', 'BigRock3'], 14, 62, 85, 0.8, 1.5, 0);

  const shadowsFrom = new Set([...oaks, ...pines, ...rocks, ...bushes, 'Log_1', 'Log_2', 'Log_3']);
  const m4 = new THREE.Matrix4();
  const place = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  for (const [name, spots] of Object.entries(plan)) {
    const root = kit.getObjectByName('A_' + name);
    if (!root || !spots.length) continue;
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      // Every asset sits at the origin of the pack, so its world matrix is the
      // local one, including the dequantization scale meshopt puts on the node.
      const local = o.matrixWorld.clone();
      const im = new THREE.InstancedMesh(o.geometry, o.material, spots.length);
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) windy(m);
      spots.forEach((p, i) => {
        quat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, p.r);
        const k = p.s * (BASE[name] ?? 1);
        place.compose(new THREE.Vector3(p.x, -0.06, p.z), quat, new THREE.Vector3(k, k, k));
        im.setMatrixAt(i, m4.multiplyMatrices(place, local));
      });
      im.castShadow = shadowsFrom.has(name);
      im.receiveShadow = true;
      im.frustumCulled = false; // instances span the whole lot
      scene.add(im);
    });
  }
}

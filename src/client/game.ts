// Rinse: today's shift is two dishes, then a vehicle. Each job goes
// Soap (foam it all) -> Blast (tap a panel, pressure-wash it clean) -> Rinse.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { acceleratedRaycast, computeBoundsTree } from 'three-mesh-bvh';
import { navigateTo, showShareSheet } from '@devvit/web/client';
import { UPGRADES, crewGoal, dayKey, saleCost, overtimeShift, shiftFor, type Round, type Shift, type UpgradeKind } from '../shared/daily';
import { applyGarden, newGarden, readGarden, RIPE, seedDrop, SEEDS, type Garden, type SeedKind } from '../shared/garden';
import type { GardenRequest, GardenResponse, PlazaRequest, PlazaResponse, TileInfo } from '../shared/api';
import type { RecapResponse, ShareResponse, SkinResponse } from '../shared/api';
import { SKINS, SKIN_IDS, isSkin, ownedSkins, type SkinId } from '../shared/skins';
import { pickTitle, type Style } from '../shared/titles';
import type { FinishRequest, FinishResponse, InitResponse, Levels, OvertimeRequest, OvertimeResponse, Result, UpgradeResponse } from '../shared/api';
import { Fan } from './fan';
import { Card, type Badge } from './card';
import { ADR_SECONDS, SOAP_COUNT, SOAP_STICK, TAU, Washable, type Tool } from './wash';
import { Spray } from './spray';
import { Sfx, type Material } from './sfx';
import { buildEnv, buildSky, buildNature, natureTime, skyEnvironment } from './scenery';
import { BED_CENTER, GardenBed } from './gardenbed';
import { PLAZA_CENTER, Plaza, TILE_TOP, tileGeometry } from './plaza';
import { PLAZA_N, TILE_PAY, isClean, plazaWeek, washTile } from '../shared/plaza';
import { Walker } from './walk';
import { ui, type SkinRow } from './ui';
import { SEED_ICON } from './seedIcons';
import { Props } from './props';

type Stage = 'soap' | 'blast' | 'rinse';

// Foam counts at SoapCountThreshold, rinsing counts any foam that still shows
// (SoapStickThreshold). The last hard-to-reach bits are forgiven: the step snaps complete.
const SOAP_LEVEL = Math.round(SOAP_COUNT * 255);
const SOAP_DONE = 0.75;
const RINSE_LEVEL = Math.round(SOAP_STICK * 255);
const RINSE_DONE = 0.1;

// Strength(d) = fade(d / range): full strength up close, fading to nothing at range.
const distanceFade = (x: number) => (x > 1 ? 0 : 1 - 0.6 * THREE.MathUtils.smoothstep(x, 0.5, 1));

// Where each round's job sits: dishes on the table by the sink, the vehicle on the pad.
const DISH_SLOTS = [new THREE.Vector3(-5.55, 0.88, -0.2), new THREE.Vector3(-5.2, 0.88, -0.2)];
const WIDE = { pos: new THREE.Vector3(7.5, 4.6, 9.5), target: new THREE.Vector3(-1.8, 0.9, 0) };

// ---------------------------------------------------------------- server (with an offline fallback for local preview)

const LOCAL = 'rinse-wallet';
type Wallet = { coins: number; levels: Levels; skins: SkinId[]; skin: SkinId };
const localWallet = (): Wallet => {
  try {
    const w = JSON.parse(localStorage.getItem(LOCAL) ?? '') as Wallet;
    if (typeof w.coins === 'number') return { ...w, skins: ownedSkins((w.skins ?? []).join(',')), skin: isSkin(w.skin) ? w.skin : 'classic' };
  } catch {
    // no storage or nothing saved yet
  }
  return { coins: 0, levels: { pressure: 0, nozzle: 0 }, skins: ['classic'], skin: 'classic' };
};
const saveLocal = (w: Wallet) => {
  try {
    localStorage.setItem(LOCAL, JSON.stringify(w));
  } catch {
    // private mode: the wallet just won't persist
  }
};

let online = true;
async function loadInit(): Promise<InitResponse> {
  try {
    const r = await fetch('/api/init');
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()) as InitResponse;
  } catch {
    online = false; // plain static preview: no Devvit server
    const w = localWallet();
    return { type: 'init', date: dayKey(), today: true, username: null, streak: 0, finishers: 0, coins: w.coins, levels: w.levels, skins: w.skins, skin: w.skin, result: null, garden: localGarden(), top: [], shared: false, recap: null, todayPost: null, plaza: { count: 0, online: 0 } };
  }
}

// Offline preview keeps the garden in this browser (the server keeps it in Reddit).
function localGarden(): Garden {
  try {
    return readGarden(localStorage.getItem('rinse.garden'));
  } catch {
    return newGarden();
  }
}
function saveGarden(g: Garden) {
  try {
    localStorage.setItem('rinse.garden', JSON.stringify(g));
  } catch {
    // private mode: this session only
  }
}

async function post<T>(path: string, body: unknown): Promise<T | null> {
  if (!online) return null;
  try {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- renderer, scene, post

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const canvas = document.getElementById('scene') as HTMLCanvasElement;
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); // SMAA in the composer does the edges
} catch (err) {
  ui.loading('Rinse needs WebGL. Try another browser or turn on hardware acceleration.');
  throw err;
}
// No GPU (hardware acceleration off, VMs): the CPU draws every pixel, so draw far fewer.
const SOFT = (() => {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
})();
// Quality tier: phones and weak GPUs run 'Low' (no AO, fewer particles, lower resolution).
const LOW = SOFT || matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
let dpr = SOFT ? 0.75 : Math.min(window.devicePixelRatio, LOW ? 1.5 : 2);
renderer.setPixelRatio(dpr);
// Checking each shader's link status makes the page wait for every compile; release builds let the GPU do it in the background.
renderer.debug.checkShaderErrors = import.meta.env.MODE === 'tools';
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = !SOFT;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.environmentIntensity = 0.9;
scene.fog = new THREE.Fog(0xcfe2f3, 60, 200);
const SUN = new THREE.Vector3(6, 9, 5);
buildSky(scene, SUN);
const hemi = new THREE.HemisphereLight(0xcfe6ff, 0x7a6a48, 0.5);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 3.0);
sun.position.copy(SUN);
sun.castShadow = true;
sun.shadow.mapSize.set(LOW ? 1024 : 2048, LOW ? 1024 : 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
const sc = sun.shadow.camera;
sc.left = sc.bottom = -8;
sc.right = sc.top = 8;
sun.target.position.set(-2, 0, 0);
scene.add(sun, sun.target);

const camera = new THREE.PerspectiveCamera(50, 1, 0.02, 300);
camera.position.copy(WIDE.pos);
scene.add(camera);

const controls = new OrbitControls(camera, canvas);
controls.target.copy(WIDE.target);
controls.enablePan = false;
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.7;
controls.zoomSpeed = 0.8;
controls.maxPolarAngle = Math.PI * 0.47;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
controls.enabled = false;

// Phones (LOW): one 4x MSAA scene render, the colour grade, output. That's it: the
// outline re-renders the scene, bloom is a 5-level blur and SMAA is 3 passes, so
// together they cost a phone GPU more than the scene. Tile GPUs resolve MSAA cheaply.
const composer = new EffectComposer(renderer, LOW ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }) : undefined);
const scenePass = new RenderPass(scene, camera);
composer.addPass(scenePass);
// Desktop: ambient occlusion, loaded on its own so phones never download or parse it.
// N8AO renders the scene itself, so it replaces the plain RenderPass.
let ao: { setSize(w: number, h: number): void } | null = null;
if (!LOW)
  void import('n8ao').then(({ N8AOPass }) => {
    const pass = new N8AOPass(scene, camera, window.innerWidth, window.innerHeight);
    pass.configuration.aoRadius = 0.6;
    pass.configuration.distanceFalloff = 1.0;
    pass.configuration.intensity = 2.5;
    pass.configuration.halfRes = true;
    pass.configuration.gammaCorrection = false;
    pass.setQualityMode('Low');
    composer.removePass(scenePass);
    composer.insertPass(pass, 0);
    ao = pass;
    resize();
  });
// Blue silhouette outline around the job you're working on (screen-space, so it
// works on any mesh without extra geometry). Hidden edges show faintly through.
const outline = new OutlinePass(new THREE.Vector2(window.innerWidth, window.innerHeight), scene, camera);
outline.visibleEdgeColor.set(0x3fb0ff);
outline.hiddenEdgeColor.set(0x123a66);
outline.edgeThickness = 2;
outline.edgeGlow = 0.6;
outline.edgeStrength = 3;
if (!LOW) composer.addPass(outline); // phones: the wash shader's own blue contour shows the job
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.25, 0.5, 0.9);
if (!LOW) composer.addPass(bloom);
composer.addPass(new OutputPass());
composer.addPass(
  new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.3); // painterly, saturated
  c *= vec3(1.04, 1.01, 0.96); // warm sunlight
  c = (c - 0.5) * 1.06 + 0.5;
  float v = smoothstep(1.1, 0.4, length(vUv - 0.5) * 1.3);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0) * mix(0.86, 1.0, v), 1.0);
}`,
  })
);
// Antialiasing last: hardware MSAA doesn't survive the AO pass, so edges were jagged.
if (!LOW) composer.addPass(new SMAAPass()); // phones use the MSAA target instead

// ---------------------------------------------------------------- gun (gloved hands + washer, from gun.glb)

const aim = new THREE.Group(); // turns toward the spray point; +Z is forward
const aimM = new THREE.Matrix4();
const GUN_UP = new THREE.Vector3(0, 1, 0);
let gunX = 0.17;
let gunScale = 1;
camera.add(aim);
const TIP = new THREE.Vector3(0, 0.01, 0.72); // nozzle mouth in gun space
let nozzleMat: THREE.MeshStandardMaterial | null = null;
const TOOL_COLORS: Record<Stage, number> = { soap: 0x45c8ff, blast: 0xff4d3d, rinse: 0x4fd67a };

const spray = new Spray(scene, LOW);
// Toys on the pad the jet can knock around (beach ball, duck, bucket, cones, sponge).
const props = new Props(scene, LOW);
const PROP_PUSH = 0.8; // N per unit of tool rate
const sfx = new Sfx();
// Audio may only start after a gesture: any tap on the page (buttons included) unlocks it.
document.addEventListener('pointerdown', () => sfx.unlock(), { capture: true });
// Webview hygiene: no sound in the background, no long-press menu on the canvas.
document.addEventListener('visibilitychange', () => sfx.pause(document.hidden));
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Sound button (always on screen): full -> low -> off.
const volBtn = document.getElementById('vol')!;
const showVol = (l: number) => {
  volBtn.dataset.level = String(l);
  volBtn.setAttribute('aria-label', `Sound: ${['full', 'low', 'off'][l]} (tap to change)`);
};
showVol(sfx.volume);
volBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  showVol(sfx.cycleVolume());
  sfx.click();
});
// Every sheet / HUD button gets a soft press (the walk pad has its own body sounds).
document.addEventListener('click', (e) => (e.target as HTMLElement).closest('.btn:not(.walk-btn)') && sfx.ui('button'), { capture: true });

function resize() {
  const w = document.body.clientWidth;
  const h = document.body.clientHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  ao?.setSize(w, h);
  camera.aspect = w / h;
  // Portrait: size the view by its width. A fixed 62 degree vertical view left a tall phone
  // ~33 degrees across, a tunnel that made the whole game feel cramped.
  const PORTRAIT_HFOV = THREE.MathUtils.degToRad(58);
  camera.fov = w < h ? THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(PORTRAIT_HFOV / 2) / camera.aspect)), 62, 90) : 48;
  camera.updateProjectionMatrix();
  gunX = w < h ? 0.12 : 0.17;
  gunScale = w < h ? 0.85 : 1; // a slimmer washer on a narrow screen leaves room to see
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- jobs

type Job = { round: Round; wash: Washable; center: THREE.Vector3; dist: number };

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // models ship meshopt-compressed (tools/pack_models.sh)
// Models ship gzipped too (.glb.gz): not every CDN gzips .glb, so unzip here. If the CDN already
// decoded it (Content-Encoding), the bytes start with "glTF", not the gzip magic, and go straight in.
async function loadGlb(model: string) {
  const r = await fetch(`/models/${model.replace(/\.glb$/, '')}.glb.gz`);
  if (!r.ok) throw new Error(`${model}: HTTP ${r.status}`);
  let buf = await r.arrayBuffer();
  const head = new Uint8Array(buf, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return loader.parseAsync(buf, '/models/');
}

// Models ship quantized (KHR_mesh_quantization: 16-bit positions, normals, UVs) to
// download faster. Expand to float before baking transforms in, or positions clamp.
function dequantize(src: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) {
    const a = new Float32Array(attr.count * attr.itemSize);
    for (let i = 0; i < attr.count; i++) for (let c = 0; c < attr.itemSize; c++) a[i * attr.itemSize + c] = attr.getComponent(i, c);
    g.setAttribute(name, new THREE.BufferAttribute(a, attr.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}
// Share of each part a jet can reach, per model (tools: rinseReach sweep).
let reach: Record<string, number[]> = {};

async function loadJob(round: Round, at: THREE.Vector3, mudTex: THREE.Texture): Promise<Job> {
  const gltf = await loadGlb(round.model);
  gltf.scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  let partNames: string[] = [];
  gltf.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) meshes.push(o);
    const names: unknown = o.userData.parts;
    if (typeof names === 'string') partNames = names.split(',');
  });
  // One washable mesh: merge the primitives, one material per group.
  const merged = mergeGeometries(meshes.map((m) => dequantize(m.geometry).applyMatrix4(m.matrixWorld)), true);
  if (!merged) throw new Error(`${round.model}: primitives have mismatched attributes`);
  const mats = meshes.map((m) => {
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    if (mat.name === 'Paint') mat.color.setRGB(...round.paint);
    return mat;
  });
  merged.computeBoundsTree();
  const mesh = new THREE.Mesh(merged, mats);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.copy(at);
  scene.add(mesh);
  Washable.nextRes = LOW ? 512 : 1024; // crisp dirt and foam edges, even on a close-up mug
  const wash = new Washable(renderer, mesh, partNames, round.seed, round.grime, round.model.startsWith('dish_') ? 'food' : 'mud', mudTex);
  wash.recordStrokes = true; // every job's wash is replayed at the end of the shift
  wash.tau = (reach[round.model] ?? []).map((r) => Math.min(0.4, TAU + 1.1 * (1 - r)));
  wash.init();
  merged.computeBoundingBox();
  const center = merged.boundingBox!.getCenter(new THREE.Vector3()).add(at);
  return { round, wash, center, dist: round.kind === 'car' ? wash.span * 0.8 + 1.6 : wash.span * 1.25 + 0.1 };
}

// ---------------------------------------------------------------- camera director

let flying = false;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function fly(pos0: THREE.Vector3, target: THREE.Vector3, ms = 1100) {
  const pos = safeCam(pos0, target);
  if (ms >= 600 && camera.position.distanceTo(pos) > 0.5) sfx.whoosh(ms);
  flying = true;
  controls.enabled = false;
  const p0 = camera.position.clone();
  const t0 = controls.target.clone();
  const start = performance.now();
  return new Promise<void>((done) => {
    // Glide in spherical coordinates around the moving target: the camera swings
    // around the object instead of cutting straight through it.
    const s0 = new THREE.Spherical().setFromVector3(p0.clone().sub(t0));
    const s1 = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
    let dTheta = s1.theta - s0.theta;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta)); // shortest way round
    const sph = new THREE.Spherical();
    const step = () => {
      const k = ease(Math.min(1, (performance.now() - start) / ms));
      controls.target.lerpVectors(t0, target, k);
      sph.set(THREE.MathUtils.lerp(s0.radius, s1.radius, k), THREE.MathUtils.lerp(s0.phi, s1.phi, k), s0.theta + dTheta * k);
      camera.position.setFromSpherical(sph).add(controls.target);
      camera.position.copy(safeCam(camera.position, controls.target)); // the swing never cuts through a wall
      camera.lookAt(controls.target);
      if (k < 1) requestAnimationFrame(step);
      else {
        flying = false;
        done();
      }
    };
    step();
  });
}

const VIEW = new THREE.Vector3(0.75, 0.5, 0.95).normalize();
const overview = (j: Job) => ({ pos: j.center.clone().addScaledVector(VIEW, j.dist), target: j.center.clone() });

// Frame one whole part: aim at the middle of its bounds and back off until all of
// it fits on screen. A part that faces one way (a door) is seen square-on; a
// scattered one (four wheels, all the windows) keeps your current side.
function partView(j: Job, part: number) {
  const info = j.wash.parts[part]!;
  const box = info.box.clone().translate(j.wash.mesh.position);
  const target = box.getCenter(new THREE.Vector3());
  const current = camera.position.clone().sub(controls.target).normalize();
  const out = info.normal.clone();
  if (out.y > 0.75) out.add(current.clone().setY(0).normalize().multiplyScalar(1.1)); // hood/roof: look down at an angle
  out.normalize();
  out.lerp(current, info.facing < 0.35 ? 1 : current.dot(out) > 0.2 ? 0.45 : 0.2).normalize();
  out.y = THREE.MathUtils.clamp(out.y, 0.3, 0.8);
  out.normalize();
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  const fit = (radius * 0.95) / Math.sin(Math.min(vfov, hfov) / 2); // the part fills the view, like standing at it
  const d = Math.max(fit, j.round.kind === 'car' ? 1.8 : j.wash.span * 1.1);
  // Keep the camera under the canopy: trade height for distance, not for zoom.
  const maxUp = (CANOPY.max.y - 0.1 - target.y) / d;
  if (out.y > maxUp) {
    const hz = Math.sqrt(1 - Math.max(0, maxUp) ** 2);
    const flat = out.clone().setY(0);
    if (flat.lengthSq() < 1e-6) flat.copy(current).setY(0);
    out.copy(flat.normalize().multiplyScalar(hz)).setY(Math.max(0.15, maxUp)).normalize();
  }
  const pos = target.clone().addScaledVector(out, d);
  return { pos: safeCam(pos, target), target };
}

// ---- camera collision: never inside a wall, post, roof, the table or the job.
// Bay solids in three.js coordinates (Blender x, z, -y).
const SOLIDS = [
  new THREE.Box3(new THREE.Vector3(-6.4, -1, 5.0), new THREE.Vector3(6.4, 3.6, 5.6)), // back wall
  ...[-6, 6].flatMap((x) => [5.0, -2.6].map((z) => new THREE.Box3(new THREE.Vector3(x - 0.35, -1, z - 0.35), new THREE.Vector3(x + 0.35, 4.2, z + 0.35)))), // posts
  new THREE.Box3(new THREE.Vector3(-5.95, -1, -0.75), new THREE.Vector3(-4.05, 0.9, 0.35)), // dish table
];
const camRay = new THREE.Ray();
const camHit = new THREE.Vector3();
const CANOPY = new THREE.Box3(new THREE.Vector3(-6.8, 0, -3.3), new THREE.Vector3(6.8, 3.45, 5.8)); // under the roof
function safeCam(pos: THREE.Vector3, target: THREE.Vector3, jb: Job | undefined = jobs.length ? job() : undefined) {
  if (plazaMode) return pos.clone(); // the square is open sky: nothing to bump into
  const out = pos.clone();
  out.y = Math.max(out.y, 0.4); // never at or under the pad
  // Under the canopy the camera drops below the roof instead of zooming in.
  if (out.x > CANOPY.min.x && out.x < CANOPY.max.x && out.z > CANOPY.min.z && out.z < CANOPY.max.z) out.y = Math.min(out.y, CANOPY.max.y);
  const dir = out.clone().sub(target);
  let dist = dir.length();
  if (dist < 1e-4) return out;
  dir.divideScalar(dist);
  camRay.set(target, dir);
  // The job itself: the camera stays outside its bounds (plus a margin).
  if (jb) {
    const m = jb.round.kind === 'car' ? 0.45 : 0.05;
    const box = new THREE.Box3().setFromObject(jb.wash.mesh).expandByScalar(m);
    if (box.containsPoint(target) && camRay.intersectBox(box, camHit)) dist = Math.max(dist, target.distanceTo(camHit) + 0.05);
  }
  // Everything else: pull in to just before the first solid between target and camera.
  for (const b of SOLIDS) {
    if (b.containsPoint(target)) continue;
    if (camRay.intersectBox(b, camHit)) {
      const h = target.distanceTo(camHit);
      if (h < dist) dist = Math.max(0.3, h - 0.25);
    }
  }
  out.copy(target).addScaledVector(dir, dist);
  out.y = Math.max(out.y, 0.4);
  return out;
}

// ---------------------------------------------------------------- game state

let init: InitResponse;
let shift: Shift;
let jobs: Job[] = [];
let wallet: Wallet = { coins: 0, levels: { pressure: 0, nozzle: 0 }, skins: ['classic'], skin: 'classic' };
// Coins the server holds. wallet.coins also counts this shift's part pay, which only
// banks at clock-out, so the shop (open mid-shift too) spends from this.
let banked = 0;
let roundIx = 0;
let stage: Stage = 'soap';
let focus = -1;
let aimPart = -1; // walk mode: the part the jet last hit (shown on the meter)
// ---- walk mode (walk.ts): WASD / joystick + look, aim at screen centre, clean whatever
// the jet hits. Fixed mode (the default everywhere) is a still camera that flies itself to
// the next dirty part; walking is opt-in via the toggle, which is remembered.
const walker = new Walker();
let strideLeft = 0.7;
const COARSE = matchMedia('(pointer: coarse)').matches;
// Test hooks exist only in `npm run build:tools` builds (tools/*.py); the shipped build drops them.
const DEBUG = import.meta.env.MODE === 'tools' && location.search.includes('debug');
let walkPref: string | null = null;
try {
  walkPref = localStorage.getItem('rinse.controls2'); // new key: old saved 'walk' choices reset to fixed
} catch {
  // private mode: use the default
}
// Dishes are always the fixed close-up (learn soap / blast / rinse first); the car is where you walk.
const carRound = () => jobs.length > 0 && job().round.kind === 'car';
const walkMode = () => carRound() && walkPref === 'walk';
const walking = () => playing && !flying && walkMode();
const BOUNDS = new THREE.Box3(new THREE.Vector3(-12, 0, -8.5), new THREE.Vector3(12, 0, 4.7)); // inside the fence, off the road, before the back wall
// Ground under a point: the pad, the top of any solid (table, walls, posts read as
// tall ground and block), and the car body itself, found with a down-ray.
const downRay = new THREE.Raycaster();
downRay.firstHitOnly = true;
const carBox = new THREE.Box3();
const DOWN = new THREE.Vector3(0, -1, 0);
const rayFrom = new THREE.Vector3();
function heightAt(x: number, z: number) {
  let h = 0;
  for (const b of SOLIDS) if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z) h = Math.max(h, b.max.y);
  if (jobs.length && job().round.kind === 'car' && x > carBox.min.x && x < carBox.max.x && z > carBox.min.z && z < carBox.max.z) {
    downRay.set(rayFrom.set(x, carBox.max.y + 1, z), DOWN);
    const hit = downRay.intersectObject(job().wash.mesh, false)[0];
    if (hit) h = Math.max(h, hit.point.y);
  }
  return h;
}
// Where to stand for a job: back from it along the overview direction, at eye height.
function standSpot(j: Job, target: THREE.Vector3, from: THREE.Vector3) {
  const dir = from.clone().sub(target).setY(0);
  if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
  const eye = target.clone().addScaledVector(dir.normalize(), j.round.kind === 'car' ? 3.2 : 0.95);
  eye.y = 1.62;
  return eye;
}
let playing = false; // input live and the clock running
let spraying = false;
let seconds = 0;
let checkIn = 0;
let lastBlastT = -1e9;
let fireStart = 0;
const camVel = new THREE.Vector3();
const prevCam = new THREE.Vector3();
const bounceRay = new THREE.Raycaster();
bounceRay.firstHitOnly = true;

// Room for a splash to fly before it meets the job itself or the floor below
// (VfxSplashBounceDistance): lifeScale = min(1, d / maxDist).
function bounceRoom(j: Job, p: THREE.Vector3, n: THREE.Vector3, d: THREE.Vector3) {
  const refl = d.clone().reflect(n).normalize();
  const maxDist = j.dist * 0.5;
  let dist = Infinity;
  bounceRay.set(p.clone().addScaledVector(n, 0.01), refl);
  bounceRay.far = maxDist;
  const h = bounceRay.intersectObject(j.wash.mesh, false)[0];
  if (h) dist = h.distance;
  const floor = j.round.kind === 'car' ? 0 : DISH_SLOTS[0]!.y;
  if (refl.y < -1e-3) dist = Math.min(dist, (p.y - floor) / -refl.y);
  return Math.min(1, Math.max(0.15, dist / maxDist));
}
let hitDirty = false;
let wasDirtyHit = false;
let breakAt = 0;
let tenths: number[] = []; // last 10% step reached per part (rising ticks)
let milestone = 0; // job quarters announced
let hitMaterial: Material = 'metal';
// What the water sounds like it's hitting: dishes are ceramic; on vehicles, by part.
function materialOf(j: Job, face: THREE.Face): Material {
  if (j.round.model.startsWith('toy_')) return 'plush'; // soaking fabric, not a clink
  if (j.round.kind === 'dish') return 'ceramic';
  const name = j.wash.parts[j.wash.partOfFace(face)]?.name ?? '';
  return name === 'Windows' ? 'glass' : name === 'Wheels' ? 'rubber' : 'metal';
}
let buzzIn = 0;
let focusGlow = 0;
let starsGiven = 0;
let paidThisJob = 0;
let sinceSpray = 0;
const HL_FADE_AWAY = 6; // ObjectHighlightFadeAwaySpeed
const HL_DELAY = 0.6; // ObjectHighlightFadeInDelay, s
const HL_PULSE = 1.6; // ObjectHighlightPulseDuration, s
const RADAR_T = 2.0; // dirt radar sweep length, seconds

// Particle tints per dirt layer (coat, mud/sauce, tar/crust), linear RGB.
const DIRT_COLORS = {
  car: [new THREE.Color(0.2, 0.16, 0.11), new THREE.Color(0.24, 0.14, 0.07), new THREE.Color(0.03, 0.025, 0.02)],
  dish: [new THREE.Color(0.55, 0.45, 0.16), new THREE.Color(0.55, 0.1, 0.04), new THREE.Color(0.12, 0.05, 0.015)],
};
let flashT = 0;
let highlightT = 0;
let lastHit: THREE.Vector3 | null = null;
const FAN_ASPECT = 0.24; // stripe thickness / width
const fan = new Fan(); // turns itself across your sweep (fan.ts)
const fanAxis = fan.axis;
const fanHalf = new THREE.Vector3();
const screenUp = new THREE.Vector3();
const job = () => jobs[roundIx]!;

// The water's footprint comes from the nozzle, not the object: a fan tip spreads with
// distance (width = distance * tan(half-angle)), so close in you cut a thin stripe and
// stepping back widens it. A car door takes several passes, like the real thing.
const FAN_TAN = { soap: 0.16, rinse: 0.12, blast: 0.14 }; // blast: ~55 cm blade from 2 m, over half a door
function tool(dist: number): Tool {
  const p = UPGRADES.pressure.effect(wallet.levels.pressure);
  const w = UPGRADES.nozzle.effect(wallet.levels.nozzle);
  const r = THREE.MathUtils.clamp(dist * FAN_TAN[stage], 0.03, 0.36);
  if (stage === 'soap') return { radius: r, rate: 5 }; // generous: foaming should feel easy
  if (stage === 'rinse') return { radius: r, rate: 2.6 };
  // Blast: a flat stripe, wide along fanAxis and thin across it, so sweeping leaves crisp lines.
  const car = job().round.kind === 'car';
  return { radius: r * w, rate: 1.25 * p, fan: fanAxis, aspect: car ? FAN_ASPECT : 0.34 }; // shader multiplies by 32/16/8 soaped, 2/1/0.5 bare (wash.ts)
}

function setStage(s: Stage) {
  stage = s;
  ui.stage(s);
  // Blue contour: where foam is missing (Soap) / still on (Rinse), or the work left on the part (Blast).
  job().wash.uniforms.contourMode.value = s === 'blast' ? 2 : 1;
  job().wash.setSoaped(s !== 'soap');
  nozzleMat?.color.set(TOOL_COLORS[s]);
  const j = job();
  if (s === 'soap') ui.hint(`Foam up the whole ${j.round.title.toLowerCase()}`);
  if (s === 'rinse') ui.hint('Rinse the soap off');
  if (s === 'blast') {
    if (walkMode()) ui.hint(COARSE ? 'Aim at the dirt and hold Spray' : 'Aim at the dirt and hold to blast');
    else if (j.wash.parts.length === 1) void selectPart(0);
    else ui.hint('Hold on the dirt to blast it');
  }
  refreshHud();
}

// Job progress for stars: Soap is the first 20%, Blast the next 70%, Rinse the last 10%.
function jobProgress() {
  const w = job().wash;
  if (stage === 'soap') return 0.2 * Math.min(1, w.foamCover / SOAP_DONE);
  if (stage === 'blast') return 0.2 + 0.7 * w.overall();
  return 0.9 + 0.1 * Math.min(1, (1 - w.foamCover) / (1 - RINSE_DONE));
}

// A star every 20%, each with a chime.
function awardStars(p: number) {
  while (starsGiven < 5 && p >= (starsGiven + 1) * 0.2 - 1e-6) {
    starsGiven++;
    ui.stars(starsGiven);
    sfx.ui('star');
  }
}

// Micro-cash per part: half the job's pay split across its parts (at least 1 each).
const partPay = (j: Job) => Math.max(1, Math.floor((j.round.coins * 0.5) / j.wash.parts.length));

// End-of-shift payoff (peak-end rule): every job of the shift goes from filthy to spotless
// again in turn, its recorded strokes re-run in fast-forward while the camera circles it.
// Skippable.
// Time card photo (card.ts): the car mid-wash and spotless from one camera, shot during the
// end-of-shift replay. Skipping the replay fast-forwards to both moments, so the card is always made.
const MID_WASH = 0.5; // how clean the car is in the "before" half of the card (overall progress)
let card: Card | null = null; // set by finishShift / finishOvertime for the shift's own replay only
let cardImg: Promise<Blob | null> = Promise.resolve(null);
const dataUrl = (blob: Blob) =>
  new Promise<string>((ok) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result));
    fr.readAsDataURL(blob);
  });
// Saved on the server as soon as it's made (routes/api.ts /recap), so Post still has it
// after the player closes the game and comes back.
// The card also stays on this device (one day kept), so it's still there after closing
// the game even when Reddit's upload fails.
const cardKey = () => `rinse.card.${shift.date}`;
function localCard() {
  try {
    return localStorage.getItem(cardKey());
  } catch {
    return null;
  }
}
// The image goes up in pieces (one big request may never arrive); the server joins them.
async function sendImage(url: string): Promise<{ upload: string; parts: number } | null> {
  const b64 = url.slice(url.indexOf(',') + 1);
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const PART = 512 * 1024; // = routes/api.ts PART
  const parts = Math.ceil(b64.length / PART);
  for (let i = 0; i < parts; i++) if (!(await post('/api/recap-part', { id, i, data: b64.slice(i * PART, (i + 1) * PART) }))) return null;
  return { upload: id, parts };
}
async function saveCard(blob: Blob | null) {
  if (!blob) return;
  const url = await dataUrl(blob);
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('rinse.card.') || k.startsWith('rinse.recap.')) localStorage.removeItem(k);
    localStorage.setItem(cardKey(), url);
  } catch {
    // storage full or blocked: the in-memory copy still works this session
  }
  if (!online || !init.username || init.recap) return;
  const up = await sendImage(url);
  const res = up && (await post<RecapResponse>('/api/recap', up));
  if (res) init.recap = res.url;
}
// The card's camera: the job's usual 3/4 view, pulled back so the whole body fits the wide frame.
function cardShot(j: Job, which: 0 | 1) {
  if (!card) return;
  const v = overview(j);
  const r = new THREE.Box3().setFromObject(j.wash.mesh).getBoundingSphere(new THREE.Sphere()).radius;
  const off = v.pos.clone().sub(v.target).setLength((r * 0.68) / Math.tan(THREE.MathUtils.degToRad(15)));
  const eye = safeCam(off.add(v.target), v.target, j);
  // Mid-wash shot (left of the wipe): the washer in hand, aimed at the car.
  // The next frame's gun update puts it back on the player's camera.
  const hold = which === 0 && aim.parent === camera;
  if (hold) {
    const fwd = v.target.clone().sub(eye);
    const D = fwd.length() * 0.22;
    fwd.normalize();
    const right = fwd.clone().cross(GUN_UP).normalize();
    const down = right.clone().cross(fwd).negate();
    scene.add(aim);
    aim.position.copy(eye).addScaledVector(fwd, D).addScaledVector(right, -D * 0.3).addScaledVector(down, D * 0.1);
    aim.scale.setScalar(D * 0.75);
    aim.lookAt(v.target);
    aim.visible = true;
    aim.updateMatrixWorld(true);
    // A few frames of jet so the water is already in the air.
    const tip = aim.localToWorld(TIP.clone());
    for (let k = 0; k < 6; k++) {
      spray.stream('blast', tip, v.target, r * 0.12, fwd, 1 / 30);
      spray.step(1 / 30, performance.now() / 1000);
    }
  }
  card.grab(which, eye, v.target);
  if (hold) {
    camera.add(aim);
    spray.stop();
  }
  composer.render(); // paint the real view back over the corner the shot used
}
// Wash-style seconds over the whole shift, for the title (shared/titles.ts).
function shiftStyle(): Style {
  const s = { jet: 0, soap: 0, rinse: 0 };
  for (const j of jobs) {
    const x = j.wash.style();
    s.jet += x.jet;
    s.soap += x.soap;
    s.rinse += x.rinse;
  }
  return s;
}
async function replayShift() {
  const skip = ui.replay(true);
  let skipped = false;
  void skip.then(() => (skipped = true));
  controls.autoRotateSpeed = 6;
  for (const [ix, j] of jobs.entries()) {
    const car = j.round.kind === 'car';
    const T = car ? 7000 : 3200; // the car is the finale
    const last = ix === jobs.length - 1;
    if (!skipped) {
      const v = overview(j);
      await fly(v.pos.clone().sub(v.target).multiplyScalar(1.15).add(v.target), v.target, 700);
      controls.autoRotate = controls.enabled = true;
    }
    const n = j.wash.strokes;
    const start = performance.now();
    let midShot = false;
    let frame = 0;
    // Half clean yet? (tally reads the dirt mask back from the GPU: only every few frames.)
    const halfClean = () => {
      j.wash.tally();
      return j.wash.overall() >= MID_WASH;
    };
    j.wash.replayStart();
    await new Promise<void>((done) => {
      const step = () => {
        const now = performance.now();
        const u = Math.min(1, (now - start) / T);
        j.wash.replayTo(Math.round(u * n), now / 1000);
        ui.replayProgress((ix + u) / jobs.length);
        if (last && !midShot && frame++ % 4 === 0 && halfClean()) {
          cardShot(j, 0);
          midShot = true;
        }
        if (u < 1 && !skipped) requestAnimationFrame(step);
        else done();
      };
      step();
    });
    // Skipped before the mid-wash moment: fast-forward to it, so the card is always whole.
    if (last && !midShot) {
      for (let k = 1; k <= 20 && !halfClean(); k++) j.wash.replayTo(Math.round((k / 20) * n), performance.now() / 1000);
      cardShot(j, 0);
    }
    j.wash.replayEnd(performance.now() / 1000);
    if (last) cardShot(j, 1);
  }
  controls.autoRotateSpeed = 1.2;
  void ui.replay(false);
  sfx.ui('star');
}

function refreshHud() {
  const w = job().wash;
  ui.parts(
    w.parts.map((p, i) => ({ name: p.name, pct: w.progress(i), done: w.done[i]!, active: i === focus })),
    stage === 'blast'
  );
  if (stage === 'soap') ui.meter(Math.min(1, w.foamCover / SOAP_DONE), 'Soaped');
  else if (stage === 'rinse') ui.meter(Math.min(1, (1 - w.foamCover) / (1 - RINSE_DONE)), 'Rinsed');
  else {
    const shown = focus >= 0 ? focus : walkMode() ? aimPart : -1;
    ui.meter(shown >= 0 ? w.progress(shown) : w.overall(), shown >= 0 ? w.parts[shown]!.name : 'Clean');
  }
  ui.findDirt(stage === 'blast' && focus >= 0 && w.progress(focus) > 0.9);
}

async function selectPart(p: number) {
  const j = job();
  if (walkMode()) {
    ui.toast(`Walk up to the ${j.wash.parts[p]!.name.toLowerCase()} and spray it`);
    return;
  }
  if (j.wash.done[p]) {
    ui.toast(`${j.wash.parts[p]!.name} is already spotless`, 'good');
    return;
  }
  focus = p;
  j.wash.focus(p);
  sfx.click();
  navigator.vibrate?.(8); // detent tick
  ui.hint(`Hold on the ${j.wash.parts[p]!.name.toLowerCase()} to blast it`);
  refreshHud();
  const v = partView(j, p);
  await fly(v.pos, v.target, 700);
  controls.enabled = true;
}

// Fixed camera: once a part is spotless and the trigger is let go, fly to the undone part
// that needs the smallest swing from here, so the player never has to turn the view.
let autoNext = false;
function goNextPart() {
  autoNext = false;
  if (!playing || flying || stage !== 'blast' || walkMode()) return;
  const w = job().wash;
  const here = camera.position.clone().sub(controls.target).normalize();
  let best = -1;
  let bestDot = -Infinity;
  w.parts.forEach((info, i) => {
    if (w.done[i] || i === focus) return;
    const d = info.normal.dot(here);
    if (d > bestDot) [best, bestDot] = [i, d];
  });
  if (best >= 0) void selectPart(best);
}

async function unfocus() {
  focus = -1;
  job().wash.focus(-1);
  if (walkMode()) return; // you're already standing where you want
  const v = overview(job());
  await fly(v.pos, v.target, 800);
  controls.enabled = true;
}


// ---- job done: full shine. A light band wipes the whole object (wash.ts `shine`),
// it keeps a showroom polish, and star glints twinkle over the surface.
const SHINE_T = 2.4;
const starTex = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const glow = g.createRadialGradient(32, 32, 0, 32, 32, 14);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 64, 64);
  for (const [w, h] of [[2.4, 30], [30, 2.4]] as const) { // four-point star
    const ray = g.createRadialGradient(32, 32, 0, 32, 32, 30);
    ray.addColorStop(0, 'rgba(255,255,255,1)');
    ray.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = ray;
    g.fillRect(32 - w, 32 - h, w * 2, h * 2);
  }
  return new THREE.CanvasTexture(c);
})();
type Glint = { sprite: THREE.Sprite; at: number; life: number; size: number };
let glints: Glint[] = [];
let glintClock = 0;
let shineT = 0;
let shineJob: Job | null = null;

function bling(j: Job) {
  const w = j.wash;
  const box = new THREE.Box3().setFromObject(w.mesh);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  w.uniforms.shineC.value.copy(sphere.center);
  w.uniforms.shineR.value = sphere.radius;
  w.uniforms.polish.value = 1;
  shineT = SHINE_T;
  shineJob = j;
  // Glints on surfaces facing the camera, spread through the sweep.
  const pos = w.mesh.geometry.getAttribute('position');
  const nrm = w.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const size = sphere.radius * 0.22;
  for (let k = 0, tries = 0; nrm && k < (LOW ? 14 : 26) && tries < 400; tries++) {
    const i = Math.floor(Math.random() * pos.count);
    p.fromBufferAttribute(pos, i).applyMatrix4(w.mesh.matrixWorld);
    n.fromBufferAttribute(nrm, i).transformDirection(w.mesh.matrixWorld);
    if (n.dot(camera.position.clone().sub(p).normalize()) < 0.25) continue;
    glint(p.addScaledVector(n, size * 0.15), size * (0.6 + Math.random() * 0.7), 0.15 + (k / 26) * (SHINE_T - 0.6) + Math.random() * 0.2);
    k++;
  }
  sfx.play('shine_sweep', 0.45, 1, false);
  [0, 700, 1300].forEach((ms) => setTimeout(() => sfx.play('sparkle', 0.3), 350 + ms)); // twinkles under the sweep
}

// One star glint at p, `delay` seconds from now.
function glint(p: THREE.Vector3, size: number, delay = 0, life = 0.45 + Math.random() * 0.35) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, color: 0xfff6dc, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  sprite.position.copy(p);
  sprite.scale.setScalar(0);
  scene.add(sprite);
  glints.push({ sprite, at: glintClock + delay, life, size });
}

function blingStep(dt: number) {
  glintClock += dt;
  shineT = Math.max(0, shineT - dt);
  if (shineJob) shineJob.wash.uniforms.shine.value = shineT / SHINE_T;
  glints = glints.filter((g) => {
    const u = (glintClock - g.at) / g.life;
    if (u >= 1) {
      scene.remove(g.sprite);
      g.sprite.material.dispose();
      return false;
    }
    const k = u <= 0 ? 0 : Math.pow(Math.sin(Math.PI * u), 2);
    g.sprite.scale.setScalar(g.size * k);
    g.sprite.material.rotation = u * 1.2;
    return true;
  });
}

// Called a few times a second while spraying, and on release.
function check() {
  const w = job().wash;
  if (stage === 'soap') {
    if (w.tallyFoam(SOAP_LEVEL) >= SOAP_DONE) {
      w.fillFoam(1);
      w.foamCover = 1;
      sfx.ding(2);
      setStage('blast');
    }
  } else if (stage === 'rinse') {
    if (w.tallyFoam(RINSE_LEVEL) <= RINSE_DONE) {
      w.fillFoam(0);
      w.foamCover = 0;
      void roundDone();
    }
  } else {
    w.tally();
    let focusDone = false;
    w.parts.forEach((_, i) => {
      if (w.done[i] || w.progress(i) < 1) return;
      w.done[i] = true;
      w.snap(i);
      w.uniforms.flashPart.value = i;
      flashT = 1;
      sfx.ding(w.done.filter(Boolean).length + 1);
      navigator.vibrate?.([12, 40, 12]); // celebratory double pulse, synced with chime + gleam
      ui.meterPop();
      // Micro-cash: half the job's pay is paid out part by part as you go.
      const pay = partPay(job());
      paidThisJob += pay;
      wallet.coins += pay;
      ui.coins(wallet.coins, pay);
      sfx.coin();
      ui.toast(`${w.parts[i]!.name} spotless · +${pay}`, 'coin');
      if (i === focus) focusDone = true;
      autoNext = !walkMode();
    });
    // Every 10% of a part: a soft tick, a step higher each time, like a counter filling.
    w.parts.forEach((_, i) => {
      const step = Math.floor(Math.min(0.999, w.progress(i)) * 10);
      if (step > (tenths[i] ?? 0) && !w.done[i]) sfx.play('tick', 0.12, Math.pow(2, step / 12), false);
      tenths[i] = Math.max(tenths[i] ?? 0, step);
    });
    // Job quarters: a little run and a word of encouragement.
    const q = Math.floor(jobProgress() * 4);
    if (q > milestone && q < 4) {
      milestone = q;
      sfx.play('milestone', 0.35, 1, false);
      ui.meterPop();
      ui.toast(['', 'A quarter clean!', 'Halfway there!', 'Almost spotless!'][q]!, 'good');
    }
    const all = w.done.every(Boolean);
    if (all && plazaTile >= 0) {
      spraying = false;
      stage = 'rinse'; // nothing to rinse on a square tile: it's done
      void roundDone();
      return;
    }
    if (all) {
      spraying = false;
      stage = 'rinse'; // stop further blast checks while the camera pulls back
      void unfocus().then(() => setStage('rinse'));
    } else if (focusDone) {
      // Keep the water on: the sweep carries on into the next part without a break.
      focus = -1;
      w.focus(-1);
      ui.hint('Nice, keep going');
    }
  }
  if (playing) awardStars(Math.min(0.999, jobProgress())); // the 100% star comes with the round card
  refreshHud();
}

async function roundDone() {
  if (!playing) return; // already finishing this round (check() can fire twice)
  playing = false;
  spraying = false;
  spray.stop();
  sfx.spray(false, false, { tool: stage, dirty: false, material: 'metal' }, 0);
  sfx.fanfare();
  ui.meterPop();
  navigator.vibrate?.([10, 30, 20, 30, 40]); // rising crescendo
  const j = job();
  const rest = j.round.coins - paidThisJob; // the rest of the job's pay on completion
  wallet.coins += rest;
  ui.coins(wallet.coins, rest);
  awardStars(1);
  bling(j);
  controls.autoRotate = true;
  outline.selectedObjects = [];
  job().wash.uniforms.contourMode.value = 0;
  await new Promise((r) => setTimeout(r, SHINE_T * 1000 - 300)); // let the shine play before the card covers it
  if (plazaTile >= 0) return endTile(true); // a square tile: straight back to the square
  if (overtime > 0) void payOvertime(j);
  const last = roundIx === jobs.length - 1;
  sfx.ui('popup');
  setTimeout(() => void nudgeSale(), 700);
  await ui.roundCard(j.round.title, j.round.coins, last ? null : jobs[roundIx + 1]!.round.title);
  controls.autoRotate = false;
  if (last) return overtime > 0 ? finishOvertime() : finishShift();
  roundIx++;
  await startRound();
}

async function startRound() {
  const j = job();
  focus = -1;
  ui.round(roundIx, jobs.length, j.round.title);
  if (overtime > 0) {
    document.getElementById('round-num')!.textContent = `OT ${roundIx + 1}/${jobs.length}`;
    otStartSeconds = seconds; // each overtime job is paid on its own time
  }
  spray.setScale(j.round.kind === 'car' ? 1 : plazaTile >= 0 ? 0.3 : 0.25, j.round.kind === 'car' ? 0 : plazaTile >= 0 ? 0.17 : DISH_SLOTS[0]!.y);
  controls.minDistance = j.dist * 0.3;
  controls.maxDistance = j.dist * 1.6;
  outline.selectedObjects = [j.wash.mesh];
  starsGiven = 0;
  tenths = [];
  milestone = 0;
  paidThisJob = 0;
  ui.stars(0);
  const v = overview(j);
  syncModeUi();
  lastWalk = walkMode();
  if (walkMode()) {
    const eye = standSpot(j, v.target, v.pos);
    await fly(eye, v.target, 1300);
    walker.placeAt(eye, v.target);
  } else await fly(v.pos, v.target, 1300);
  setStage(plazaTile >= 0 ? 'blast' : 'soap'); // a square tile is just mud to blast off: no foam
  if (walkMode()) await walkHelp(); // walking is opt-in now
  controls.enabled = true;
  playing = true;
  // A few seconds into the shift's first job: the sale (if the crew hit a goal) or the Town Square.
  if (roundIx === 0 && overtime === 0 && plazaTile < 0) setTimeout(() => playing && (nudgeSale() || nudgeSquare()), 6000);
}

// The first car of a player's life: a one-time card that you can walk now, and how.
async function walkHelp() {
  try {
    if (localStorage.getItem('rinse.walkHelp')) return;
    localStorage.setItem('rinse.walkHelp', '1');
  } catch {
    // no storage: show it every time, harmless
  }
  const sheet = document.getElementById('walk-help')!;
  const portrait = COARSE && innerHeight > innerWidth;
  document.getElementById('walk-keys')!.innerHTML = portrait
    ? 'Turn your phone sideways to walk around the car and jump on it.<br>Or stay upright: tap a part, hold to spray.'
    : COARSE
      ? 'Left thumb: walk &middot; Drag right side: look<br>Hold <b>Spray</b> &middot; <b>Jump</b> onto the car &middot; <b>Crouch</b> for wheels'
      : '<b>WASD</b> walk &middot; <b>Mouse</b> (or drag) look &middot; <b>Hold click</b> spray<br><b>Space</b> jump onto the car &middot; <b>Shift</b> crouch for wheels';
  sheet.classList.remove('is-hidden');
  sfx.ui('popup');
  await new Promise<void>((done) =>
    document.getElementById('walk-go')!.addEventListener(
      'click',
      () => {
        sheet.classList.add('is-hidden');
        if (!COARSE) canvas.requestPointerLock?.()?.catch?.(lockFailed); // inside this click: finds out at once if the frame refuses
        done();
      },
      { once: true }
    )
  );
}

async function finishShift() {
  playing = false;
  sfx.shiftDone();
  // Server pays the shift; the running total shown so far was only a preview.
  const style = shiftStyle();
  const res = !init.result ? await post<FinishResponse>('/api/finish', { date: shift.date, seconds, style } satisfies FinishRequest) : null;
  let result: Result;
  if (res) {
    result = res.result;
    init.top = res.top;
    wallet.coins = banked = res.coins;
    if (res.seed) gotSeed(res.seed);
  } else {
    result = init.result ?? { seconds, rank: 0, finishers: 0, streak: init.streak, earned: shift.rounds.reduce((s, r) => s + r.coins, 0) };
    if (!online) {
      saveLocal(wallet);
      banked = wallet.coins;
      if (!init.result) gotSeed(seedDrop(Math.random()));
    }
  }
  ui.coins(wallet.coins, 0);
  resultIsOt = false;
  card = new Card(renderer, scene);
  await replayShift();
  const made = card;
  card = null;
  const clock = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
  const badge: Badge = result.rank
    ? { icon: 'trophy', big: `#${result.rank}`, mid: `of ${result.finishers}`, sub: result.rank === 1 ? (init.today ? 'fastest washer today' : 'fastest that day') : init.today ? 'on today’s board' : 'on that day’s board' }
    : { icon: 'coin', big: `+${result.earned}`, mid: 'coins', sub: 'earned this shift' }; // no rank (offline or logged out)
  const title = pickTitle(style, result.seconds, result.rank, result.finishers);
  cardImg = made.draw({ day: shift.day, time: clock(result.seconds), badge, title, streak: result.streak }).catch(() => null);
  void cardImg.then(saveCard);
  showResult(result);
}

// Slide-in nudges (never mid-wash): each shows once a day, one at a time.
function nudgeOnce(id: string, show: () => boolean): boolean {
  const key = `rinse.nudge.${id}.${dayKey()}`;
  if (plazaMode || gardenMode || localStorage.getItem(key)) return false; // never over the square or garden
  if (!show()) return false;
  localStorage.setItem(key, '1');
  return true;
}
const nudgeSale = () => {
  const { off } = crewGoal(crew);
  return off > 0 && nudgeOnce('sale', () => ui.nudge({ kind: 'sale', title: 'Crew goal hit', sub: `Gear ${off}% off today`, cta: 'Buy now', go: () => ui.openShop() }));
};
const nudgeSquare = () =>
  nudgeOnce('square', () => {
    const m = plazaLast?.online ?? init.plaza.online;
    return ui.nudge({ kind: 'square', title: 'Town Square', sub: m ? `${m} washing the mural now` : 'Help reveal the mural', cta: 'Go', go: () => (playing ? pauseFor(enterPlaza) : void enterPlaza()) });
  });

const plazaPct = () => Math.min(100, Math.round(((plazaLast?.count ?? init.plaza.count) / (PLAZA_N * PLAZA_N)) * 100));
function showResult(r: Result) {
  lastResult = r;
  ui.plazaCta(plazaPct());
  setTimeout(() => nudgeSale() || nudgeSquare(), 900);
  if (r.finishers) setCrew(r.finishers);
  ui.result(r, init.today);
  const ot = resultIsOt;
  const shared = ot ? otShared : init.shared;
  const canShare = online && !!init.username && !shared; // any Rinse post: its own day's card; each overtime shift its own
  document.querySelector('#result h2')!.textContent = ot ? 'Overtime done' : 'Shift done';
  ui.board(init.top, init.username, canShare);
  const shareBtn = document.getElementById('share') as HTMLButtonElement;
  shareBtn.disabled = false;
  shareBtn.textContent = `Comment it as u/${init.username ?? 'you'}`; // Devvit Rules: say it posts from the player's account
  // Same line the server posts (routes/api.ts /share) under the card photo.
  const clock = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
  document.getElementById('timecard-text')!.textContent = (
    ot ? [`Rinse #${shift.day} overtime`, clock(r.seconds), '3 jobs spotless'] : [`Rinse #${shift.day}`, clock(r.seconds), r.rank ? `#${r.rank} of ${r.finishers} today` : '', r.streak > 1 ? `${r.streak}-day streak` : '']
  )
    .filter(Boolean)
    .join(' · ');
  const img = document.getElementById('timecard-img');
  if (!(img instanceof HTMLImageElement)) return;
  img.classList.add('is-hidden');
  void cardImg.then((blob) => {
    // Just made, or the one saved earlier today when coming back later.
    const src = blob ? URL.createObjectURL(blob) : ot ? null : (localCard() ?? init.recap);
    if (!src) return;
    img.src = src;
    img.classList.remove('is-hidden');
  });
  document.getElementById('timecard-note')!.textContent = shared
    ? 'Posted in the comments ✓'
    : canShare
      ? 'Your time card, ready to post'
      : !online || !init.username
        ? 'Log in to Reddit to post your time card'
        : 'Time cards post from today’s Rinse post';
  // An older post can't rank or post a card: send the player to today's.
  const goToday = document.getElementById('go-today')!;
  goToday.classList.toggle('is-hidden', !(online && !init.today && init.todayPost));
}
document.getElementById('go-today')!.addEventListener('click', () => {
  if (init.todayPost) navigateTo(`https://www.reddit.com${init.todayPost}`);
});

// ---- Garden (shared/garden.ts rules, gardenbed.ts scene): from the results screen you
// walk over to the bed: tap an empty plot to plant, hold on a plant to water it with the
// washer (once a day, it grows a stage), tap a ripe one to harvest.
let garden: Garden = newGarden();
let gardenMode = false;
let bed: GardenBed;
let wateringPlot = -1;
let waterT = 0;
let waterStart = 0;
const WATER_TIME = 1.2; // seconds of misting to water a plot
const GARDEN_VIEW = { pos: new THREE.Vector3(9.2, 2.4, 4.2), target: BED_CENTER.clone().setY(0.3) };
const gardenToday = () => dayKey();

function gotSeed(seed: SeedKind) {
  garden.seeds[seed] = (garden.seeds[seed] ?? 0) + 1;
  if (!online) saveGarden(garden);
  setTimeout(() => {
    ui.toast(`You found a ${SEEDS[seed].label.toLowerCase()} seed!`, 'good');
    sfx.play('sparkle', 0.3);
  }, 1400);
}

// Garden status: your coins and what the bed needs today.
function drawGardenStatus() {
  const today = gardenToday();
  const thirsty = garden.plots.filter((p) => p.seed && p.stage < RIPE && p.watered !== today).length;
  const ripe = garden.plots.filter((p) => p.seed && p.stage >= RIPE).length;
  const empty = garden.plots.filter((p) => !p.seed).length;
  document.getElementById('garden-coins')!.textContent = String(wallet.coins);
  document.getElementById('modes-coins')!.textContent = String(wallet.coins);
  const bits = [ripe ? `${ripe} ripe` : '', thirsty ? `${thirsty} to water` : '', empty ? `${empty} empty` : ''].filter(Boolean);
  document.getElementById('garden-todo')!.textContent = bits.join(' · ') || 'All watered today';
}

// One-time tour of the garden the first time you walk over (driver.js, loaded only then).
async function gardenTour() {
  try {
    if (localStorage.getItem('rinse.gardenTour')) return;
    localStorage.setItem('rinse.gardenTour', '1');
  } catch {
    return; // no storage: skip rather than show it every visit
  }
  const [{ driver }] = await Promise.all([import('driver.js'), import('driver.js/dist/driver.css')]);
  driver({
    popoverClass: 'rinse-tour',
    showProgress: true,
    allowClose: true,
    overlayOpacity: 0.55,
    stagePadding: 6,
    stageRadius: 18,
    nextBtnText: 'Next',
    prevBtnText: 'Back',
    doneBtnText: 'Got it',
    steps: [
      { element: '#garden-seeds', popover: { title: 'Your seeds', description: 'Shifts and overtime drop seeds now and then.', side: 'top', align: 'center' } },
      { popover: { title: 'Plant', description: 'Tap an empty plot in the bed and pick a seed.' } },
      { element: '#garden-status', popover: { title: 'Water and harvest', description: 'Hold the washer on a plant to water it, once a day. After 3 days it’s ripe: tap to harvest. Tomatoes sell for coins.', side: 'bottom', align: 'end' } },
      { element: '#modes [data-mode=wash]', popover: { title: 'Back to work', description: 'Returns to work.', side: 'bottom', align: 'start' } },
    ],
  }).drive();
}

function drawGardenHud() {
  drawGardenStatus();
  document.getElementById('garden-seeds')!.innerHTML = (Object.keys(SEEDS) as SeedKind[])
    .map((k) => `<span class="seed-chip${(garden.seeds[k] ?? 0) < 1 ? ' is-out' : ''}" data-seed="${k}" title="Drag onto a plot to plant">${SEED_ICON[k]}<b>${garden.seeds[k] ?? 0}</b><small>${SEEDS[k].label}</small></span>`)
    .join('');
}

async function doGarden(a: GardenRequest, popPlot = -1) {
  const local = applyGarden(garden, a, gardenToday());
  if (!local.ok) {
    ui.toast(local.error[0]!.toUpperCase() + local.error.slice(1), 'bad');
    sfx.ui('invalid');
    bed.sync(garden, gardenToday());
    return false;
  }
  if (online) {
    const res = await post<GardenResponse>('/api/garden', a);
    if (!res) {
      ui.toast('Couldn’t reach your garden. Try again.', 'bad');
      bed.sync(garden, gardenToday());
      return false;
    }
    garden = res.garden;
    wallet.coins = banked = res.coins;
  } else {
    garden = local.garden;
    wallet.coins += local.coins;
    saveGarden(garden);
    saveLocal(wallet);
    banked = wallet.coins;
  }
  ui.coins(wallet.coins, local.coins);
  ui.toast(local.note, local.coins > 0 ? 'coin' : 'good');
  bed.sync(garden, gardenToday(), popPlot);
  drawGardenHud();
  return true;
}

async function enterGarden() {
  document.getElementById('result')!.classList.add('is-hidden');
  document.body.classList.add('garden-mode'); // the washing HUD hides; the garden has its own
  gardenMode = true;
  controls.autoRotate = false;
  controls.minDistance = 1.6;
  controls.maxDistance = 7;
  drawGardenHud();
  document.getElementById('garden-hud')!.classList.remove('is-hidden');
  await fly(GARDEN_VIEW.pos, GARDEN_VIEW.target, 1100);
  controls.enabled = true;
  void gardenTour();
}

// to: go straight on to another mode (the header tabs) instead of back to the shift or results.
function leaveGarden(to?: () => Promise<void>) {
  gardenMode = false;
  document.body.classList.remove('garden-mode');
  wateringPlot = -1;
  document.getElementById('garden-hud')!.classList.add('is-hidden');
  if (to) return void to();
  if (!resumeShift() && lastResult) showResult({ ...lastResult });
}
// Back to the shift where you left it; the clock was stopped meanwhile.
function resumeShift() {
  const v = paused;
  if (!v) return false;
  paused = null;
  controls.minDistance = v.min;
  controls.maxDistance = v.max;
  void fly(v.pos, v.target, 900).then(() => {
    controls.enabled = !walkMode();
    playing = true;
  });
  return true;
}
// Mid-shift: pause and walk over to the garden (Back resumes the shift).
let paused: { pos: THREE.Vector3; target: THREE.Vector3; min: number; max: number } | null = null;
// Pause the shift and visit the garden or the square (Back resumes it): drawer buttons and the nudge.
function pauseFor(go: () => Promise<void>) {
  if (!playing || flying) return;
  document.getElementById('edge-drawer')!.classList.remove('is-open');
  document.getElementById('edge-knob')!.classList.remove('is-open');
  playing = false;
  spray.stop();
  if (document.pointerLockElement) document.exitPointerLock();
  paused = { pos: camera.position.clone(), target: controls.target.clone(), min: controls.minDistance, max: controls.maxDistance };
  void go();
}

document.getElementById('garden-go')!.addEventListener('click', () => void enterGarden());
document.getElementById('garden-back')!.addEventListener('click', () => leaveGarden());

// Drag a seed from the bar onto a free plot to plant it. The seed's icon follows your finger; over
// the bed it turns into a 3D seed hovering above the plot, which lights up green (free) or red (taken).
const seedBar = document.getElementById('garden-seeds')!;
seedBar.addEventListener('pointerdown', (e) => {
  const chip = (e.target as HTMLElement).closest<HTMLElement>('[data-seed]');
  if (!chip || !gardenMode) return;
  const seed = chip.dataset.seed as SeedKind;
  if ((garden.seeds[seed] ?? 0) < 1) {
    ui.toast(`No ${SEEDS[seed].label.toLowerCase()} seeds yet. Shifts drop them.`);
    return;
  }
  e.preventDefault();
  chip.setPointerCapture(e.pointerId);
  const ghost = document.createElement('div');
  ghost.className = 'seed-ghost';
  ghost.innerHTML = SEED_ICON[seed];
  document.body.appendChild(ghost);
  const start = { x: e.clientX, y: e.clientY };
  let plot = -1;
  let moved = false;
  const move = (ev: PointerEvent) => {
    moved ||= Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8;
    ghost.style.translate = `${ev.clientX}px ${ev.clientY}px`; // not transform: the is-over scale would scale it
    const r = canvas.getBoundingClientRect();
    pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(pointer, camera);
    plot = bed.plotAt(ray.ray);
    bed.hover(plot, plot >= 0 && !garden.plots[plot]!.seed);
    ghost.classList.toggle('is-over', plot >= 0);
    bed.carry(seed, plot);
  };
  const stop = new AbortController(); // one drag, one set of listeners
  const end = () => {
    stop.abort();
    bed.hover(-1, false);
    ghost.remove();
    const ok = moved && plot >= 0 && !garden.plots[plot]!.seed;
    if (ok) bed.drop();
    else bed.carry(null, -1);
    if (!moved) ui.toast('Drag the seed onto an empty plot');
    else if (plot >= 0 && !garden.plots[plot]!.seed) {
      sfx.crouch(); // a soft rustle as it goes in
      void doGarden({ act: 'plant', plot, seed }, plot);
    } else if (plot >= 0) ui.toast('That plot is taken', 'bad');
  };
  move(e);
  const opts = { signal: stop.signal };
  chip.addEventListener('pointermove', move, opts);
  chip.addEventListener('pointerup', end, opts);
  chip.addEventListener(
    'pointercancel',
    () => {
      plot = -1;
      moved = true;
      end();
    },
    opts
  );
});

function gardenPress(e: PointerEvent) {
  setPointer(e);
  ray.setFromCamera(pointer, camera);
  const i = bed.plotAt(ray.ray);
  if (i < 0) return false; // empty lawn: orbit
  const p = garden.plots[i]!;
  if (!p.seed) ui.toast('Drag a seed from the bar onto this plot');
  else if (p.stage >= RIPE) {
    sfx.play('sparkle', 0.6);
    void doGarden({ act: 'harvest', plot: i });
  } else if (p.watered === gardenToday()) ui.toast('Watered today. Come back tomorrow to water it again.');
  else {
    wateringPlot = i;
    waterT = 0;
    waterStart = performance.now();
    controls.enabled = false;
  }
  return true;
}

// Misting a plot: water arcs from the nozzle to the soil; held long enough, it counts.
function gardenFrame(dt: number) {
  const on = wateringPlot >= 0;
  if (on) {
    tip.copy(TIP);
    aim.localToWorld(tip);
    const at = bed.plotTop(wateringPlot);
    const d = at.clone().sub(tip).normalize();
    spray.stream('rinse', tip, at, 0.22, camera.getWorldDirection(new THREE.Vector3()), dt, 1, camVel);
    spray.hit(at, new THREE.Vector3(0, 1, 0), d, 'rinse', dt, 0.3, 1);
    hitPos.copy(at);
    waterT = (performance.now() - waterStart) / 1000; // real time: same hold on any frame rate
    bed.soak(wateringPlot, waterT / WATER_TIME);
    if (waterT >= WATER_TIME) {
      const i = wateringPlot;
      wateringPlot = -1;
      controls.enabled = true;
      sfx.play('milestone', 0.5, 1, false);
      void doGarden({ act: 'water', plot: i }, i);
    }
  } else spray.stop();
  sfx.spray(on, on, { tool: 'rinse', dirty: false, material: 'rubber' }, dt);
}

// ---- Town Square (plaza.ts scene, shared/plaza.ts rules): the subreddit's muddy plaza
// with a picture under it. Tap a muddy tile: the camera dives in and the tile becomes a
// little job of its own (soap, blast, rinse, the same washing as the car); when it's
// spotless it's clean for everyone. Others' tiles and the square's pulse stream in.
let plaza: Plaza | null = null;
let plazaMode = false;
let plazaTile = -1; // the tile being washed up close, or -1 in the overview
let plazaPoll = 0;
let plazaTiles = '';
let plazaLast: PlazaResponse | null = null;
let plazaSaved: { jobs: Job[]; roundIx: number; overtime: number; seconds: number } | null = null;
let tileStart = 0;
const tileTimes: number[] = []; // your last tiles' wash times, seconds
const plazaHidden: THREE.Object3D[] = [];
const PLAZA_VIEW = { pos: PLAZA_CENTER.clone().add(new THREE.Vector3(0, 7.5, -1.5)), target: PLAZA_CENTER.clone().add(new THREE.Vector3(0, 0, 2)) }; // close enough to pick a tile; drag to pan
const TILE_GUESS_S = 30; // a tile's wash time before you've timed any
const $p = (id: string) => document.getElementById(id)!;
const plazaKey = () => `rinse.plaza.${plazaWeek()}`;

function plazaApply(r: PlazaResponse) {
  plazaLast = r;
  plazaTiles = r.tiles;
  plaza?.sync(r.tiles);
  drawPlazaHud();
  syncPick(); // someone may have just washed the framed tile
}

async function plazaFetch(who?: number): Promise<PlazaResponse | null> {
  if (!online) {
    const tiles = localStorage.getItem(plazaKey()) ?? '';
    const mine = [...tiles].filter((_, i) => isClean(tiles, i)).length;
    return { type: 'plaza', tiles, count: mine, online: 1, rate: 0, mine };
  }
  try {
    const r = await fetch(`/api/plaza${who !== undefined ? `?who=${who}` : ''}`);
    return r.ok ? ((await r.json()) as PlazaResponse) : null;
  } catch {
    return null;
  }
}

// The square's header (revealed %, who's online) and your time per tile on the Wash button.
function drawPlazaHud() {
  const total = PLAZA_N * PLAZA_N;
  let clean = 0;
  for (let i = 0; i < total; i++) if (isClean(plazaTiles, i)) clean++;
  const pct = (clean / total) * 100;
  $p('plaza-count').textContent = `${pct < 1 ? pct.toFixed(1) : Math.floor(pct)}% revealed · ${clean.toLocaleString()} / ${total.toLocaleString()}`;
  $p('plaza-fill').style.width = `${pct}%`;
  const per = tileTimes.length ? tileTimes.reduce((a, b) => a + b, 0) / tileTimes.length : TILE_GUESS_S;
  $p('plaza-online').textContent = String(plazaLast?.online ?? 1);
  $p('plaza-pace').textContent = `≈ ${Math.round(per)} s`;
}

// Golden-hour light for the square: a low warm sun behind the far houses (with a shadow box
// big enough for the whole square), warm fill, no bloom (it washes the snow out).
const dayLight = { sun: sun.color.clone(), i: sun.intensity, hemiSky: hemi.color.clone(), hemiGround: hemi.groundColor.clone(), hi: hemi.intensity };
function plazaLight(on: boolean) {
  bloom.enabled = !on;
  sun.color.set(on ? 0xffc890 : dayLight.sun);
  sun.intensity = on ? 3.4 : dayLight.i;
  hemi.color.set(on ? 0xffe4c8 : dayLight.hemiSky);
  hemi.groundColor.set(on ? 0x8a5a3a : dayLight.hemiGround);
  hemi.intensity = on ? 1.1 : dayLight.hi;
  sun.position.copy(on ? PLAZA_CENTER.clone().add(new THREE.Vector3(-12, 14, 16)) : SUN);
  sun.target.position.copy(on ? PLAZA_CENTER : new THREE.Vector3(-2, 0, 0));
  sc.left = sc.bottom = on ? -20 : -8;
  sc.right = sc.top = on ? 20 : 8;
  sc.updateProjectionMatrix();
}

// In the square one finger drags the view around (taps still pick tiles: they barely move)
// and two fingers pinch; up close the usual orbit controls come back.
const ORBIT_BUTTONS = { ...controls.mouseButtons };
const ORBIT_TOUCHES = { ...controls.touches };
function plazaControls(on: boolean) {
  controls.enablePan = on;
  controls.enableRotate = !on;
  controls.screenSpacePanning = false; // pan over the ground, not the screen plane
  controls.mouseButtons = on ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } : { ...ORBIT_BUTTONS };
  controls.touches = on ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN } : { ...ORBIT_TOUCHES };
}
// Keep the panned view over the square.
controls.addEventListener('change', () => {
  if (!plazaMode || plazaTile >= 0 || flying) return;
  const h = PLAZA_N * 0.25;
  const t = controls.target;
  const dx = THREE.MathUtils.clamp(t.x, PLAZA_CENTER.x - h, PLAZA_CENTER.x + h) - t.x;
  const dz = THREE.MathUtils.clamp(t.z, PLAZA_CENTER.z - h, PLAZA_CENTER.z + h) - t.z;
  if (dx || dz) {
    t.x += dx;
    t.z += dz;
    camera.position.x += dx;
    camera.position.z += dz;
  }
  syncPick();
});

function hideWorld(on: boolean) {
  if (!on) {
    for (const o of plazaHidden.splice(0)) o.visible = true;
    return;
  }
  // The bay's world (hills, trees, the bay itself) would poke through the square: hide it.
  for (const o of scene.children)
    if (o.visible && o !== plaza?.group && (o instanceof THREE.Group || (o instanceof THREE.Mesh && !(o.material instanceof THREE.ShaderMaterial)))) {
      o.visible = false;
      plazaHidden.push(o);
    }
}

// Scene swaps happen behind a quick warm fade, so the bay never pops out mid-flight.
const curtain = (on: boolean) => {
  $p('curtain').classList.toggle('is-on', on);
  return new Promise((r) => setTimeout(r, on ? 470 : 0));
};
let plazaFrom: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
// Straight above the square, just high enough that the whole square plus its houses fits the screen.
function plazaMapPos() {
  const half = (PLAZA_N * 0.5) / 2 + 2.5; // tiles are 0.5 wide, plus the house row
  const vt = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const h = half / Math.min(vt, vt * camera.aspect);
  return PLAZA_CENTER.clone().add(new THREE.Vector3(0, h, -0.3)); // a hair to the near side: the glide keeps its heading
}
// Way out of a place: rise and tip the view up into the sky, speeding up into the fade.
function skyward(ms = 700) {
  const p0 = camera.position.clone();
  const t0 = controls.target.clone();
  const p1 = p0.clone().setY(p0.y + 5);
  const t1 = p1.clone().add(new THREE.Vector3(t0.x - p0.x, 0, t0.z - p0.z).setLength(2)).setY(p1.y + 6);
  sfx.whoosh(ms);
  flying = true; // the orbit controls keep their hands off meanwhile
  controls.autoRotate = false;
  const start = performance.now();
  return new Promise<void>((done) => {
    const step = () => {
      const k = Math.min(1, (performance.now() - start) / ms);
      camera.position.lerpVectors(p0, p1, k * k);
      controls.target.lerpVectors(t0, t1, k * k);
      camera.lookAt(controls.target);
      if (k < 1) requestAnimationFrame(step);
      else {
        flying = false;
        done();
      }
    };
    step();
  });
}
// Leave through the sky: the rise runs, the sky-blue fade closes over its last part.
async function outThroughSky() {
  const up = skyward();
  await new Promise((r) => setTimeout(r, 250));
  await curtain(true);
  await up;
}

async function enterPlaza() {
  if (plazaMode) return;
  while (flying) await new Promise((r) => setTimeout(r, 100)); // the results camera glide may still be running
  if (plazaMode) return;
  plazaMode = true;
  controls.enabled = false;
  plazaFrom = { pos: camera.position.clone(), target: controls.target.clone() };
  await outThroughSky();
  try {
    $p('result').classList.add('is-hidden');
    document.body.classList.add('garden-mode', 'plaza-mode'); // same HUD swap as the garden
    controls.autoRotate = false;
    plazaControls(true);
    controls.minDistance = 3;
    controls.maxDistance = 30;
    if (!plaza) {
      plaza = new Plaza(scene, mudTexture);
      void plaza.dress(loadGlb).then(() => renderer.compileAsync(scene, camera));
    }
    hideWorld(true);
    plaza.group.visible = true;
    plazaLight(true);
    // Open on the whole square from straight above, like a map, then glide down to the pick view.
    camera.position.copy(plazaMapPos());
    controls.target.copy(PLAZA_CENTER);
    camera.lookAt(PLAZA_CENTER);
    $p('plaza-hud').classList.remove('is-hidden');
    $p('edge-knob').classList.remove('is-hidden');
    drawPlazaHud();
    void plazaFetch().then((r) => r && plazaApply(r));
    plazaPoll = window.setInterval(() => void plazaFetch().then((r) => r && plazaMode && plazaApply(r)), 5000);
  } finally {
    void curtain(false); // the fade always lifts, even if something above threw
  }
  await new Promise((r) => setTimeout(r, 700)); // a beat to take in the whole mural
  await fly(PLAZA_VIEW.pos, PLAZA_VIEW.target, 1800);
  syncPick();
  controls.enabled = true;
}

async function leavePlaza(to?: () => Promise<void>) {
  if (plazaTile >= 0) return void endTile(false); // Back from a close-up returns to the square
  if (!plazaMode || flying) return;
  pickTile(-1);
  controls.enabled = false;
  clearInterval(plazaPoll);
  await outThroughSky();
  try {
    plazaMode = false;
    plaza!.group.visible = false; // its snowfield reaches the garden
    hideWorld(false);
    plazaLight(false);
    plazaControls(false);
    document.body.classList.remove('garden-mode', 'plaza-mode');
    $p('plaza-hud').classList.add('is-hidden');
    $p('plaza-who').classList.add('is-hidden');
    if (plazaFrom) {
      camera.position.copy(plazaFrom.pos).add(new THREE.Vector3(0, 9, 0)); // come back down out of the sky
      controls.target.copy(plazaFrom.target);
      camera.lookAt(controls.target);
    }
  } finally {
    void curtain(false); // the fade always lifts, even if something above threw
  }
  if (to) {
    controls.enabled = true;
    return void to();
  }
  if (!resumeShift()) {
    if (plazaFrom) await fly(plazaFrom.pos, plazaFrom.target, 1300);
    controls.enabled = true;
    if (lastResult) showResult({ ...lastResult });
  }
}
// Header tabs: Wash goes back to the shift (or results); a mid-shift visit pauses the clock.
for (const b of document.querySelectorAll<HTMLButtonElement>('#modes [data-mode]'))
  b.addEventListener('click', () => {
    const m = b.dataset.mode;
    const cur = plazaMode ? 'square' : gardenMode ? 'garden' : 'wash';
    if (m === cur || flying || plazaTile >= 0) return;
    const go = m === 'garden' ? enterGarden : enterPlaza;
    if (m === 'wash') return void (plazaMode ? leavePlaza() : leaveGarden());
    if (cur === 'garden') return leaveGarden(go);
    if (cur === 'square') return void leavePlaza(go);
    if (playing) return pauseFor(go);
    void go();
  });
$p('square-go').addEventListener('click', () => void enterPlaza());
$p('square-cta').addEventListener('click', () => void enterPlaza());
$p('plaza-back').addEventListener('click', () => void leavePlaza());

// The tile as a job: its own washable slab painted the mural's color, set over the tile.
function tileJob(i: number): Job {
  const geo = tileGeometry();
  geo.computeBoundsTree();
  const col = plaza!.colorOf(i);
  const mesh = new THREE.Mesh(geo, [new THREE.MeshStandardMaterial({ name: 'Paint', color: col, roughness: 0.35 })]);
  mesh.position.copy(plaza!.top(i)).setY(TILE_TOP);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  Washable.nextRes = 512;
  const round: Round = { kind: 'dish', model: 'plaza_tile', title: 'Square tile', paint: [col.r, col.g, col.b], seed: i + 1, grime: [0.95, 0.8, 0], coins: TILE_PAY };
  const wash = new Washable(renderer, mesh, ['Tile'], round.seed, round.grime, 'mud', mudTexture);
  wash.tau = [TAU];
  wash.uniforms.dirtTint.value.setRGB(1.0, 0.68, 0.45); // match the square's warm mud crust
  wash.init();
  return { round, wash, center: mesh.position.clone(), dist: 0.85 };
}

async function startTile(i: number) {
  if (!plaza || plazaTile >= 0 || flying) return;
  pickTile(-1);
  plazaTile = i;
  plaza.hold(i);
  plazaSaved = { jobs, roundIx, overtime, seconds };
  jobs = [tileJob(i)];
  roundIx = 0;
  overtime = 0;
  tileStart = performance.now();
  $p('plaza-who').classList.add('is-hidden');
  document.body.classList.remove('garden-mode'); // the washing HUD comes back for the close-up
  document.body.classList.add('plaza-tile');
  plazaControls(false);
  sfx.ui('start_job');
  await startRound();
}

// Spotless (done) or Back (not): drop the job, put the shift's jobs back, pull out.
async function endTile(done: boolean) {
  const i = plazaTile;
  const j = jobs[0]!;
  playing = false;
  spraying = false;
  spray.stop();
  scene.remove(j.wash.mesh);
  j.wash.dispose();
  ({ jobs, roundIx, overtime, seconds } = plazaSaved!);
  plazaSaved = null;
  plazaTile = -1;
  outline.selectedObjects = [];
  controls.autoRotate = false;
  plazaControls(true);
  document.body.classList.remove('plaza-tile');
  document.body.classList.add('garden-mode');
  if (done) {
    tileTimes.push((performance.now() - tileStart) / 1000);
    if (tileTimes.length > 8) tileTimes.shift();
    plaza!.scrub(i, 1);
    void plazaCommit(i);
  }
  plaza!.hold(-1, done);
  drawPlazaHud();
  controls.minDistance = 3;
  controls.maxDistance = 30;
  await fly(PLAZA_VIEW.pos, PLAZA_VIEW.target, 1100);
  syncPick();
  controls.enabled = true;
}

async function plazaCommit(i: number) {
  if (!online) {
    plazaTiles = washTile(plazaTiles, i);
    localStorage.setItem(plazaKey(), plazaTiles);
    const r = await plazaFetch();
    if (r) plazaApply(r);
    return;
  }
  const r = await post<PlazaResponse>('/api/plaza', { i } satisfies PlazaRequest);
  if (!r) {
    plaza?.muddy(i);
    return ui.toast('Couldn’t reach the square. Try again.', 'bad');
  }
  if (r.coins !== undefined) {
    wallet.coins = r.coins; // the server paid the tile; the job flow already showed it
    ui.coins(wallet.coins, 0);
  }
  plazaApply(r);
  if (!isClean(r.tiles, i)) return void plaza?.muddy(i);
  // Tell the thread: posts "I washed tile x, y" with the square's progress, as the player.
  ui.nudge({
    kind: 'square',
    title: 'Tile washed',
    sub: `Comment which one as u/${init.username ?? 'you'}`,
    cta: `Comment as u/${init.username ?? 'you'}`,
    go: () =>
      void post<ShareResponse>('/api/plaza/comment', { i } satisfies PlazaRequest).then((c) =>
        ui.toast(!c ? 'Couldn’t post the comment' : c.ok ? 'Posted in the comments' : 'You commented a moment ago', c?.ok ? 'good' : 'info')
      ),
  });
}
$p('pz-share').addEventListener('click', () => {
  const n = plazaLast?.count ?? init.plaza.count;
  void showShareSheet({ title: 'Rinse · Town Square', text: `The Town Square is ${plazaPct()}% clean, ${(PLAZA_N * PLAZA_N - n).toLocaleString()} muddy tiles to go. Wash one?` }).catch(() => ui.toast('Couldn’t open sharing', 'bad'));
});

// Tile picker: guide lines along the picked tile's row and column, and a frame on the tile.
const SIDE = PLAZA_N * 0.5; // the square's width (tiles are 0.5)
const pickLine = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, depthTest: false, depthWrite: false });
const pickRow = new THREE.Mesh(new THREE.PlaneGeometry(SIDE, 0.05).rotateX(-Math.PI / 2), pickLine);
const pickCol = new THREE.Mesh(new THREE.PlaneGeometry(0.05, SIDE).rotateX(-Math.PI / 2), pickLine);
const frameShape = new THREE.Shape().moveTo(-0.3, -0.3).lineTo(0.3, -0.3).lineTo(0.3, 0.3).lineTo(-0.3, 0.3);
frameShape.holes.push(new THREE.Path().moveTo(-0.24, -0.24).lineTo(-0.24, 0.24).lineTo(0.24, 0.24).lineTo(0.24, -0.24));
const pickFrame = new THREE.Mesh(new THREE.ShapeGeometry(frameShape).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffc83d, depthTest: false, depthWrite: false }));
const picker = new THREE.Group().add(pickRow, pickCol, pickFrame);
picker.renderOrder = 10;
picker.traverse((o) => (o.renderOrder = 10));
picker.visible = false;
scene.add(picker);
// Picking works like a map pin: the frame sits on the tile at the middle of the view; drag the
// square under it (or tap a tile to glide it there), then press Wash.
let plazaPick = -1;
function pickTile(i: number) {
  plazaPick = i;
  picker.visible = i >= 0;
  const wash = $p('plaza-wash') as HTMLButtonElement;
  const muddy = i >= 0 && !isClean(plazaTiles, i);
  wash.disabled = !muddy;
  $p('pz-wash-t').textContent = i < 0 ? 'Move a tile into the frame' : muddy ? 'Wash' : 'Already clean';
  $p('pz-xy').textContent = i < 0 ? '–' : `${(i % PLAZA_N) + 1}, ${Math.floor(i / PLAZA_N) + 1}`;
  if (i < 0 || !plaza) return;
  const p = plaza.top(i);
  const y = TILE_TOP + 0.02;
  pickRow.position.set(PLAZA_CENTER.x, y, p.z);
  pickCol.position.set(p.x, y, PLAZA_CENTER.z);
  pickFrame.position.set(p.x, y + 0.005, p.z);
}
// Info: who washed the framed tile, or what washing it pays.
$p('pz-info').addEventListener('click', () => {
  const i = plazaPick;
  if (i < 0) return;
  const card = (name: string, sub: string, who: boolean) => {
    const av = $p('washer-av');
    av.textContent = name[0] === 'u' ? name[2]!.toUpperCase() : '?';
    $p('washer-name').textContent = name;
    $p('washer-sub').textContent = sub;
    $p('washer-at').parentElement!.hidden = !who;
    $p('washer-tiles').parentElement!.hidden = !who;
    $p('washer-xy').textContent = `${(i % PLAZA_N) + 1}, ${Math.floor(i / PLAZA_N) + 1}`;
    $p('washer').classList.remove('is-hidden');
  };
  if (!isClean(plazaTiles, i)) return card('Still muddy', `Wash it for +${TILE_PAY} coins`, false);
  if (!online) return card('Clean tile', 'Washer unknown offline', false);
  void fetch(`/api/plaza/tile?i=${i}`)
    .then((r) => (r.ok ? (r.json() as Promise<TileInfo>) : null))
    .catch(() => null)
    .then((t) => {
      if (!t?.who) return card('Clean tile', 'Washer not recorded', false);
      card(`u/${t.who}`, '', true);
      const ago = (ms: number) => {
        const m = Math.round((Date.now() - ms) / 60000);
        return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
      };
      const av = $p('washer-av');
      if (t.avatar) {
        const img = new Image();
        img.alt = '';
        img.onload = () => av.replaceChildren(img);
        img.src = t.avatar;
      }
      const bits = [t.since ? `Redditor since ${new Date(t.since).getFullYear()}` : '', t.karma !== null ? `${t.karma.toLocaleString()} karma` : ''].filter(Boolean);
      $p('washer-sub').textContent = bits.join(' · ');
      $p('washer-at').textContent = t.at ? ago(t.at) : 'Earlier this week';
      $p('washer-tiles').textContent = String(t.tiles);
    });
});
$p('washer-x').addEventListener('click', () => $p('washer').classList.add('is-hidden'));
$p('washer').addEventListener('click', (e) => e.target === e.currentTarget && $p('washer').classList.add('is-hidden'));
$p('plaza-wash').addEventListener('click', () => plazaPick >= 0 && !isClean(plazaTiles, plazaPick) && void startTile(plazaPick));
// The tile under the view's centre (the orbit target).
function syncPick() {
  if (!plazaMode || plazaTile >= 0) return;
  const t = controls.target;
  const x = Math.floor((t.x - PLAZA_CENTER.x + SIDE / 2) / 0.5);
  const z = Math.floor((t.z - PLAZA_CENTER.z + SIDE / 2) / 0.5);
  const i = x >= 0 && x < PLAZA_N && z >= 0 && z < PLAZA_N ? z * PLAZA_N + x : -1;
  if (i !== plazaPick || (i >= 0 && ($p('plaza-wash') as HTMLButtonElement).disabled !== isClean(plazaTiles, i))) pickTile(i);
}
// Tap a tile: glide the view so it lands in the frame.
function glideTo(i: number) {
  if (!plaza) return;
  const from = controls.target.clone();
  const to = plaza.top(i).setY(from.y);
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 240);
    const e = 1 - (1 - k) ** 3;
    const p = from.clone().lerp(to, e);
    camera.position.add(p.clone().sub(controls.target));
    controls.target.copy(p);
    controls.update();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// In the overview a tap (not a pinch) picks a tile: muddy dives in, clean says who washed it.
let plazaDown: { x: number; y: number } | null = null;
function plazaPress(e: PointerEvent) {
  plazaDown = { x: e.clientX, y: e.clientY };
  return false; // let pinch-zoom through
}
canvas.addEventListener('pointerup', (e) => {
  if (!plazaMode || plazaTile >= 0 || !plaza || !plazaDown || flying) return;
  const moved = Math.hypot(e.clientX - plazaDown.x, e.clientY - plazaDown.y);
  plazaDown = null;
  if (moved > 10) return;
  setPointer(e);
  ray.setFromCamera(pointer, camera);
  const i = plaza.tileAt(ray.ray);
  if (i >= 0) glideTo(i);
});

// ---- Overtime: after the shift, an endless queue of random jobs, paid per job by the
// server (capped per day). The finished jobs leave the bay so only the current one is out.
let overtime = 0; // overtime shifts started this session
let otStartSeconds = 0; // start of the current overtime job
let otShiftStart = 0; // start of the current overtime shift
let otShared = false; // this overtime shift's card is posted
let resultIsOt = false; // the results on screen are an overtime shift's
let lastResult: Result | null = null;
// Share: posts your time card as your own comment on the post (server builds the text).
document.getElementById('share')!.addEventListener('click', async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  b.disabled = true;
  b.textContent = 'Posting…';
  // The server uses the saved card if it has one; otherwise send it along now.
  const ot = resultIsOt;
  const blob = !ot && init.recap ? null : await cardImg;
  const photo = !ot && init.recap ? null : blob ? await dataUrl(blob) : ot ? null : localCard(); // after a reopen: this device's copy
  const up = photo ? await sendImage(photo) : null; // a failed upload still posts the line
  const res = await post<ShareResponse>('/api/share', { ...(up ?? {}), ...(ot ? { overtime: true, seconds: Math.round(lastResult?.seconds ?? 0) } : {}) });
  if (res?.ok) {
    if (ot) otShared = true;
    else init.shared = true;
    b.classList.add('is-hidden');
    document.getElementById('timecard-note')!.textContent = 'Posted ✓ Scroll down to the comments';
    sfx.click(); // neutral: commenting is never rewarded
  } else {
    // Said on the button itself, where the player is looking, not in a toast.
    b.disabled = false;
    b.textContent = 'Couldn’t post. Tap to try again';
    sfx.ui('invalid');
  }
});
let mudTexture: THREE.Texture;
const otSeed = () => (Math.random() * 2 ** 31) | 0;

// Overtime: another full shift (a dish, an object, then a car) after the daily one. Each
// job is paid as it's done (daily cap on the server); the end replays all three and makes a
// new time card you can post too.
async function startOvertime() {
  document.getElementById('result')!.classList.add('is-hidden');
  ui.loading('Next shift rolling in…');
  const rounds = overtimeShift(otSeed());
  for (const jb of jobs) jb.wash.dispose();
  let d = 0;
  jobs = await Promise.all(rounds.map((r) => loadJob(r, r.kind === 'car' ? new THREE.Vector3() : DISH_SLOTS[d++]!, mudTexture)));
  roundIx = 0;
  overtime++;
  otShared = false;
  const car = jobs.find((jb) => jb.round.kind === 'car');
  props.obstacles = car ? [new THREE.Box3().setFromObject(car.wash.mesh)] : [];
  ui.loading(null);
  otShiftStart = seconds;
  await startRound();
}

async function payOvertime(j: Job) {
  const res = await post<OvertimeResponse>('/api/overtime', { model: j.round.model, seconds: Math.round(seconds - otStartSeconds) } satisfies OvertimeRequest);
  if (!online && Math.random() < 0.25) gotSeed(seedDrop(Math.random()));
  if (res) {
    wallet.coins = banked = res.coins + (wallet.coins - banked - j.round.coins); // keep the part pay of jobs not banked yet
    if (res.seed) gotSeed(res.seed);
    if (res.pay === 0) ui.toast('Overtime pay is maxed for today. Jobs still count');
    else if (res.left <= 3) ui.toast(`${res.left} paid overtime job${res.left === 1 ? '' : 's'} left today`);
  } else if (!online) {
    saveLocal(wallet);
    banked = wallet.coins;
  }
  ui.coins(wallet.coins, 0);
}

async function finishOvertime() {
  playing = false;
  sfx.shiftDone();
  const secs = seconds - otShiftStart;
  const style = shiftStyle();
  card = new Card(renderer, scene);
  await replayShift();
  const made = card;
  card = null;
  const clock = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;
  cardImg = made
    .draw({ day: shift.day, time: clock(secs), badge: { icon: 'overtime', big: 'OT', mid: `${jobs.length} jobs`, sub: 'overtime shift' }, title: pickTitle(style, secs, 0, 0), streak: lastResult?.streak ?? init.streak })
    .catch(() => null);
  resultIsOt = true;
  showResult({ seconds: secs, rank: 0, finishers: 0, streak: lastResult?.streak ?? init.streak, earned: jobs.reduce((n, jb) => n + jb.round.coins, 0) });
}
document.getElementById('ot-go')!.addEventListener('click', () => void startOvertime());

// Today's finishers drive the crew goal; each goal reached puts gear on sale (the server prices it the same way).
let crew = 0;
const price = (k: UpgradeKind) => saleCost(UPGRADES[k].cost(wallet.levels[k]), crewGoal(crew).off);
function setCrew(n: number) {
  crew = n;
  ui.crew(n);
  const { off } = crewGoal(n);
  const key = `rinse.crewOff.${dayKey()}`;
  if (off > Number(localStorage.getItem(key) ?? 0)) {
    localStorage.setItem(key, String(off));
    ui.toast(`Crew goal hit · gear ${off}% off today`, 'good');
  }
}

function shopItems() {
  return (Object.keys(UPGRADES) as UpgradeKind[]).map((k) => {
    const u = UPGRADES[k];
    const lvl = wallet.levels[k];
    const cost = price(k);
    return { kind: k, label: u.label, level: lvl, max: u.max, cost, was: u.cost(lvl), afford: banked >= cost && lvl < u.max };
  });
}

async function buy(kind: UpgradeKind) {
  const u = UPGRADES[kind];
  const lvl = wallet.levels[kind];
  const cost = price(kind);
  if (lvl >= u.max || banked < cost) return;
  // Shows at once; the server confirms below (or the purchase is undone).
  banked -= cost;
  wallet = { ...wallet, coins: wallet.coins - cost, levels: { ...wallet.levels, [kind]: lvl + 1 } };
  sfx.ui('purchase');
  ui.coins(wallet.coins, 0);
  showGear();
  if (!online) {
    saveLocal({ ...wallet, coins: banked });
    return;
  }
  const res = await post<UpgradeResponse>('/api/upgrade', { kind });
  const pending = wallet.coins - banked; // coins earned this shift, not banked yet
  if (res) {
    banked = res.coins;
    wallet = { ...wallet, coins: banked + pending, levels: res.levels };
  } else {
    banked += cost;
    wallet = { ...wallet, coins: wallet.coins + cost, levels: { ...wallet.levels, [kind]: wallet.levels[kind] - 1 } };
    ui.toast('Couldn’t reach the shop. Try again.', 'bad');
    sfx.ui('invalid');
  }
  ui.coins(wallet.coins, 0);
  showGear();
}

// Washer skins (shared/skins.ts): recolour the gun's shell, bands and trim.
const gunMats: Record<string, THREE.MeshStandardMaterial> = {};
// Gear on the gun (tools/make_assets.py Up_<kind>_<n>): shown once that upgrade reaches level n.
const gearParts: { o: THREE.Object3D; kind: UpgradeKind; n: number }[] = [];
function showGear() {
  for (const g of gearParts) g.o.visible = wallet.levels[g.kind] >= g.n;
}
function applySkin(id: SkinId) {
  const k = SKINS[id];
  const set = (name: string, hex: number) => gunMats[name]?.color.setHex(hex);
  set('GunShell', k.shell);
  set('GunAccent', k.accent);
  set('HiVis', k.trim);
  set('Cuff', k.trim);
  const shell = gunMats.GunShell;
  if (shell) {
    shell.metalness = k.metal ? 1 : 0;
    shell.roughness = k.metal ? 0.25 : 0.3;
  }
}
function skinItems(): SkinRow[] {
  return SKIN_IDS.map((id) => {
    const k = SKINS[id];
    const owned = wallet.skins.includes(id);
    return { id, label: k.label, cost: k.cost, owned, on: wallet.skin === id, afford: owned || banked >= k.cost, colors: [k.shell, k.accent, k.trim] };
  });
}
// Buys (if needed) and equips at once; the server confirms, or it's put back.
async function pickSkin(id: SkinId) {
  const k = SKINS[id];
  const before = wallet;
  const owned = wallet.skins.includes(id);
  if (wallet.skin === id || (!owned && banked < k.cost)) return;
  const cost = owned ? 0 : k.cost;
  banked -= cost;
  wallet = { ...wallet, coins: wallet.coins - cost, skins: owned ? wallet.skins : [...wallet.skins, id], skin: id };
  applySkin(id);
  sfx.ui(owned ? 'star' : 'purchase');
  ui.coins(wallet.coins, 0);
  if (!online) {
    saveLocal({ ...wallet, coins: banked });
    return;
  }
  const res = await post<SkinResponse>('/api/skin', { skin: id });
  const pending = wallet.coins - banked;
  if (res) {
    banked = res.coins;
    wallet = { ...wallet, coins: banked + pending, skins: res.skins, skin: res.skin };
  } else {
    banked += cost;
    wallet = { ...wallet, coins: wallet.coins + cost, skins: before.skins, skin: before.skin };
    ui.toast('Couldn’t reach the shop. Try again.', 'bad');
    sfx.ui('invalid');
  }
  applySkin(wallet.skin);
  ui.coins(wallet.coins, 0);
}

// ---------------------------------------------------------------- input

const pointer = new THREE.Vector2();
const ray = new THREE.Raycaster();
ray.firstHitOnly = true;
const reticle = document.getElementById('reticle')!;
function setPointer(e: PointerEvent) {
  if (walking()) return; // aim is the screen centre
  const r = canvas.getBoundingClientRect();
  reticle.style.transform = `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px)`;
  pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}
function hitJob() {
  ray.setFromCamera(pointer, camera);
  return ray.intersectObject(job().wash.mesh, false)[0];
}

// HitRate: fire a small cluster of rays around the cursor (centre + 4) and count
// how many land. The centre hit drives cleaning; HitRate drives the beam.
const CLUSTER = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const clusterPt = new THREE.Vector2();
function sprayRays(spreadNdc: number) {
  let hits = 0;
  let first: THREE.Intersection | undefined;
  for (const [dx, dy] of CLUSTER) {
    clusterPt.set(pointer.x + dx! * spreadNdc, pointer.y + dy! * spreadNdc);
    ray.setFromCamera(clusterPt, camera);
    const h = ray.intersectObject(job().wash.mesh, false)[0];
    if (h) {
      hits++;
      first ??= h;
    }
  }
  ray.setFromCamera(pointer, camera);
  return { rate: hits / CLUSTER.length, hit: first };
}

// Schmitt trigger with JITTER_COMPENSATION = 0.1 around threshold T: the beam only
// flips between "hitting" and "flying past" outside T +- 10%, so it never flickers
// along an edge.
const HIT_T = 0.5;
let isHitting = false;
function schmitt(rate: number) {
  if (rate < HIT_T * 0.9) isHitting = false;
  else if (rate > HIT_T * 1.1) isHitting = true;
  return isHitting;
}

const touches = new Set<number>();
// Capture phase: runs before OrbitControls, so a press on the job sprays instead of orbiting.
canvas.addEventListener(
  'pointerdown',
  (e) => {
    touches.add(e.pointerId);
    sfx.unlock();
    if (plazaMode && plazaTile < 0 && !flying && e.button === 0 && touches.size === 1) {
      plazaPress(e);
      return;
    }
    if (gardenMode && !flying && e.button === 0 && touches.size === 1) {
      if (gardenPress(e)) e.stopImmediatePropagation();
      return;
    }
    if (!playing || flying) return;
    if (walkMode()) {
      e.stopImmediatePropagation(); // no orbiting
      if (e.pointerType === 'mouse') {
        if (!document.pointerLockElement && !noLock) canvas.requestPointerLock?.()?.catch?.(lockFailed);
        if (e.button === 0) tryFire();
      } else if (e.clientX < innerWidth * 0.45) joyStart(e);
      else lookId = e.pointerId;
      lookLast.set(e.clientX, e.clientY);
      return;
    }
    setPointer(e);
    const hit = e.button === 0 && touches.size === 1 ? hitJob() : undefined;
    if (!hit && e.button === 0 && touches.size === 1 && props.raycast(ray.ray, job().dist * 2.5)) {
      // Pressing on a toy sprays it (no part selection).
      controls.enabled = false;
      spraying = true;
      fireStart = performance.now() / 1000;
      lastHit = null;
      return;
    }
    if (!hit) {
      spraying = false;
      controls.enabled = true;
      return;
    }
    controls.enabled = false;
    startSpray();
  },
  { capture: true }
);
// Walk mode: the trigger only opens on the job (or a toy). Aiming at the pad, sky or
// walls dry-fires: a "wrong" buzz, the reticle shakes, a hint, and no water. Once the
// water is running it stays on, even sweeping off an edge, so a line never breaks.
let dryAt = 0;
function tryFire() {
  ray.setFromCamera(pointer.set(0, 0), camera);
  const onJob = ray.intersectObject(job().wash.mesh, false)[0];
  if (onJob || props.raycast(ray.ray, job().dist * 2.5)) return startSpray();
  const now = performance.now();
  if (now - dryAt < 350) return;
  dryAt = now;
  sfx.ui('invalid');
  sfx.play('spray_stop', 0.4);
  navigator.vibrate?.([6, 30, 6]);
  reticle.classList.remove('denied');
  void reticle.offsetWidth; // restart the shake
  reticle.classList.add('denied');
  const hintEl = document.getElementById('hint')!;
  const prev = hintEl.textContent ?? '';
  const msg = `Aim at the ${job().round.title.toLowerCase()}`;
  if (prev === msg) return;
  ui.hint(msg);
  setTimeout(() => hintEl.textContent === msg && ui.hint(prev), 1600); // back to what you were doing
}
function startSpray() {
  spraying = true;
  fireStart = performance.now() / 1000;
  isHitting = false;
  lastHit = null;
}
// Embedded frames (Reddit's post webview) can refuse pointer lock. Then the cursor hides,
// the crosshair stays centred, moving the mouse turns the view, and resting it near an
// edge keeps turning that way (the cursor itself can't leave the frame).
let noLock = false;
let mouseInside = false;
const mouseAt = new THREE.Vector2();
const EDGE = 0.12; // share of the frame at each side where the view keeps turning
const edgePush = (u: number) => (u < EDGE ? (u - EDGE) / EDGE : u > 1 - EDGE ? (u - 1 + EDGE) / EDGE : 0);
function lockFailed() {
  if (noLock) return;
  noLock = true;
  ui.toast('Move the mouse to look · rest it at an edge to keep turning');
}
canvas.addEventListener('pointerleave', () => (mouseInside = false));
document.addEventListener('pointerlockerror', lockFailed);
// Walk-mode look and joystick.
let lookId = -1;
const lookLast = new THREE.Vector2();
let joyId = -1;
const joyO = new THREE.Vector2();
const joyEl = document.getElementById('joy')!;
const joyKnob = document.getElementById('joy-knob')!;
function joyStart(e: PointerEvent) {
  joyId = e.pointerId;
  joyO.set(e.clientX, e.clientY);
  joyEl.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  joyEl.classList.add('is-on');
}
function joyEnd() {
  joyId = -1;
  walker.stick.set(0, 0);
  joyKnob.style.transform = '';
  joyEl.classList.remove('is-on');
}
canvas.addEventListener('pointermove', (e) => {
  if (!walking()) return;
  if (e.pointerType === 'mouse') {
    if (document.pointerLockElement === canvas || noLock) walker.look(e.movementX * 0.0022, e.movementY * 0.0022);
    mouseAt.set(e.clientX, e.clientY);
    mouseInside = true;
  } else if (e.pointerId === joyId) {
    const d = new THREE.Vector2(e.clientX - joyO.x, e.clientY - joyO.y);
    if (d.length() > 56) d.setLength(56);
    joyKnob.style.transform = `translate(${d.x}px, ${d.y}px)`;
    walker.stick.set(d.x / 56, -d.y / 56);
  } else if (e.pointerId === lookId) {
    walker.look((e.clientX - lookLast.x) * 0.006, (e.clientY - lookLast.y) * 0.006);
    lookLast.set(e.clientX, e.clientY);
  }
});
// Shift: hold to crouch. C: toggle crouch. Space: jump.
window.addEventListener('keydown', (e) => {
  if (!walkMode() || e.repeat) return;
  walker.keys.add(e.code);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setCrouch(true);
  if (e.code === 'KeyC' || e.code === 'ControlLeft') setCrouch(!walker.crouch);
  if (e.code === 'Space') {
    e.preventDefault(); // no page scroll, no re-clicking a focused button
    if (walking()) walker.jump();
  }
});
window.addEventListener('keyup', (e) => {
  walker.keys.delete(e.code);
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setCrouch(false);
});
window.addEventListener('blur', () => walker.keys.clear()); // no stuck keys after alt-tab
function setCrouch(on: boolean) {
  if (walker.crouch === on) return;
  walker.crouch = on;
  document.getElementById('crouch')?.classList.toggle('is-on', on);
  sfx.crouch();
}
// Touch buttons: hold Spray, tap Crouch.
const fireBtn = document.getElementById('fire')!;
fireBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sfx.unlock();
  if (walking()) tryFire();
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave'])
  fireBtn.addEventListener(ev, () => {
    if (spraying) {
      spraying = false;
      check();
    }
  });
document.getElementById('crouch')!.addEventListener('click', () => walking() && setCrouch(!walker.crouch));
document.getElementById('jump')!.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (walking()) walker.jump();
});
// Walk / Fixed toggle, remembered.
const modeBtn = document.getElementById('ctl-mode')!;
function syncModeUi() {
  const w = walkMode();
  document.body.classList.toggle('car-round', carRound());
  // Icon only: shows the mode you'd switch to (a walker, or a fixed camera on a tripod).
  modeBtn.innerHTML = w
    ? '<svg viewBox="0 0 24 24"><rect x="4" y="7" width="12" height="9" rx="2"/><path d="M16 10l4-2v7l-4-2M10 16v5M6 21h8"/></svg>'
    : '<svg viewBox="0 0 24 24"><circle cx="13" cy="4" r="2"/><path d="M11 21l2-7 3 3v4M13 14l-1-6-4 3v3M12 8l4 3 3-1"/></svg>';
  modeBtn.setAttribute('aria-label', w ? 'Switch to fixed camera' : 'Switch to walking');
  modeBtn.title = w ? 'Fixed camera' : 'Walk around';
  document.body.classList.toggle('walk', w);
  document.body.classList.toggle('walk-touch', w && COARSE);
}
modeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  walkPref = walkMode() ? 'fixed' : 'walk';
  try {
    localStorage.setItem('rinse.controls2', walkPref);
  } catch {
    // not remembered, still switched
  }
  applyMode(); // the press sound comes from the global .btn handler
});
// Switch the camera over when the mode changes mid-round (toggle, or turning the phone).
let lastWalk = false;
function applyMode() {
  syncModeUi();
  const w = walkMode();
  if (w === lastWalk) return;
  lastWalk = w;
  if (!playing || !jobs.length) return;
  const v = overview(job());
  if (walkMode()) {
    focus = -1;
    job().wash.focus(-1);
    const eye = standSpot(job(), v.target, camera.position);
    void fly(eye, v.target, 700).then(() => walker.placeAt(eye, v.target));
  } else {
    if (document.pointerLockElement) document.exitPointerLock();
    void fly(v.pos, v.target, 700).then(() => (controls.enabled = true));
  }
}
syncModeUi();
window.addEventListener('resize', applyMode);
canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerleave', () => (reticle.style.opacity = '0'));
canvas.addEventListener('pointerenter', () => (reticle.style.opacity = ''));
const release = (e: PointerEvent) => {
  touches.delete(e.pointerId);
  if (wateringPlot >= 0) {
    // Let go too early: the soil dries back, nothing counted.
    bed.soak(wateringPlot, 0);
    bed.sync(garden, gardenToday());
    wateringPlot = -1;
    controls.enabled = true;
  }
  if (e.pointerId === joyId) joyEnd();
  if (e.pointerId === lookId) lookId = -1;
  if (walkMode() && e.pointerType !== 'mouse' && e.pointerId !== joyId) {
    // touch look/joystick never sprays; only the Spray button does
    if (!flying && playing) controls.enabled = !walkMode();
    return;
  }
  if (spraying) {
    spraying = false;
    check();
  }
  if (autoNext && touches.size === 0) goNextPart();
  if (!flying && playing) controls.enabled = !walkMode();
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

ui.onPart((i) => {
  if (playing && stage === 'blast' && !flying) void selectPart(i);
});
ui.onFindDirt(() => {
  highlightT = RADAR_T;
  sfx.click();
});

// ---------------------------------------------------------------- loop

let prevT = performance.now();
const tip = new THREE.Vector3();
const hitPos = new THREE.Vector3();
const hitNrm = new THREE.Vector3();
const dir = new THREE.Vector3();
const view = new THREE.Vector3();
const aimAt = new THREE.Vector3();

// Dynamic resolution: if frames run slow (under ~42 fps over 2 s), render fewer pixels.
let perfAcc = 0;
let perfN = 0;
function adaptResolution(raw: number) {
  if (raw > 0.25) return; // tab was hidden
  perfAcc += raw;
  if (++perfN < 30 || perfAcc < 2) return;
  if (perfAcc / perfN > 1 / 42 && dpr > 1) {
    dpr = Math.max(1, dpr - 0.25);
    renderer.setPixelRatio(dpr);
    composer.setPixelRatio(dpr);
    resize();
  }
  perfAcc = perfN = 0;
}

function frame() {
  const now = performance.now();
  adaptResolution((now - prevT) / 1000);
  const dt = Math.min((now - prevT) / 1000, 1 / 20);
  prevT = now;
  const t = now / 1000;
  natureTime.value = t;
  if (walking()) {
    controls.enabled = false;
    carBox.setFromObject(job().wash.mesh);
    const p = walker.pos;
    walker.ceiling = p.x > CANOPY.min.x && p.x < CANOPY.max.x && p.z > CANOPY.min.z && p.z < CANOPY.max.z ? CANOPY.max.y - 0.1 : Infinity;
    if (noLock && mouseInside) {
      const ex = edgePush(mouseAt.x / innerWidth);
      const ey = edgePush(mouseAt.y / innerHeight);
      if (ex || ey) walker.look(ex * 2.4 * dt, ey * 1.2 * dt);
    }
    walker.update(dt, heightAt, BOUNDS, camera);
    // Body sounds: a step every stride (shorter when crouched), push-off and landing.
    const onCar = walker.pos.y > 0.25;
    strideLeft -= walker.walked;
    if (strideLeft <= 0) {
      strideLeft = walker.crouch ? 0.45 : 0.7;
      sfx.step(onCar, walker.crouch ? 0.6 : 1);
    }
    if (walker.jumped) sfx.jump();
    if (walker.landed > 1.5) sfx.land(onCar, walker.landed);
    pointer.set(0, 0);
    reticle.style.transform = `translate(${document.body.clientWidth / 2}px, ${document.body.clientHeight / 2}px)`;
    reticle.classList.toggle('on-job', spraying ? isHitting : !!hitJob());
  } else {
    if (document.pointerLockElement) document.exitPointerLock();
    if (!flying) {
      controls.update();
      // Orbiting and zooming can't push the camera into the car, walls, posts or roof.
      const safe = safeCam(camera.position, controls.target);
      if (safe.distanceToSquared(camera.position) > 1e-8) camera.position.copy(safe);
    }
  }
  camVel.subVectors(camera.position, prevCam).divideScalar(Math.max(dt, 1e-3));
  prevCam.copy(camera.position);

  // Aim the washer at the finger, with a little sway and kick.
  ray.setFromCamera(pointer, camera);
  aimAt.copy(spraying ? hitPos : ray.ray.at(6, aimAt));
  // Turn toward it, nearly all the way: a gun that stops short of the finger feels stuck.
  // Only the extremes are capped (straight down fills the screen; tipped up shows the
  // washer's underside). The water still flies to the exact spot under the finger.
  const local = camera.worldToLocal(aimAt.clone()).sub(aim.position).normalize();
  const fwd = Math.max(0.2, -local.z);
  local.set(THREE.MathUtils.clamp(local.x / fwd, -0.75, 0.6), THREE.MathUtils.clamp(local.y / fwd, -0.55, 0.06), -1);
  const q = aim.quaternion.clone();
  // Look in camera space with the camera's up: the gun never rolls, however the view turns.
  aimM.lookAt(local.add(aim.position), aim.position, GUN_UP);
  // Follow by time, not frames: a fixed 0.7 per frame dragged badly on 30 fps phones.
  aim.quaternion.setFromRotationMatrix(aimM).slerp(q, Math.exp(-dt * 30));
  // The washer is a view model: shrinking it toward the camera looks identical on
  // screen but keeps the nozzle in front of small, close jobs like a plate.
  const gs = THREE.MathUtils.clamp(camera.position.distanceTo(walking() ? job().center : controls.target) / 2.4, 0.12, 1);
  // Over the square the gun is a pointer, not the star: smaller, and lifted clear of the stats card.
  const pz = plazaMode && plazaTile < 0;
  aim.scale.setScalar(gs * gunScale * (pz ? 0.68 : 1));
  // Pressure kick: the gun buzzes hard while the jet is on (harder on grime). Half on
  // touch screens: the phone already vibrates, and a shaking gun up close feels jittery.
  const kick = (spraying ? (stage === 'blast' ? (hitDirty ? 0.014 : 0.009) : 0.004) : 0) * (COARSE ? 0.5 : 1);
  aim.position.set((gunX + (pz ? 0.02 : 0) + (Math.random() - 0.5) * kick * 0.5) * gs, (-0.175 + (pz ? 0.05 : 0) + Math.sin(t * 1.6) * 0.004 + (Math.random() - 0.5) * kick) * gs, (-0.26 + Math.random() * kick * 0.6) * gs);
  aim.visible = playing || gardenMode; // no washer in the square overview until you pick a tile

  if (jobs.length && playing) {
    const j = job();
    seconds += dt;
    ui.timer(seconds);
    let hitting = false;
    hitDirty = false;
    if (spraying) {
      tip.copy(TIP);
      aim.localToWorld(tip);
      const { rate, hit } = sprayRays(0.012);
      const ph = props.raycast(ray.ray, j.dist * 2.5);
      const tl = tool(hit?.distance ?? ph?.distance ?? j.dist);
      const wasHitting = isHitting;
      const beamOnSurface = schmitt(rate);
      // A toy in front of the job takes the water instead: push it, don't clean.
      if (ph && (!hit || ph.distance < hit.distance)) {
        hitting = true;
        hitPos.copy(ph.point);
        hitNrm.copy(ph.normal);
        dir.copy(hitPos).sub(tip).normalize();
        const d = tip.distanceTo(hitPos) / (j.dist * 2.5);
        props.push(ph.prop, ph.point, dir, PROP_PUSH * tl.rate * distanceFade(d) * (stage === 'soap' ? 0.3 : 1), dt);
        spray.hit(hitPos, hitNrm, dir, stage, dt, d, 1);
        lastHit = null;
      } else if (hit) {
        hitting = true;
        hitPos.copy(hit.point);
        hitNrm.copy(hit.face!.normal).transformDirection(j.wash.mesh.matrixWorld);
        dir.copy(hitPos).sub(tip).normalize();
        fan.steer(hitPos, dir, dt, screenUp.setFromMatrixColumn(camera.matrixWorld, 1));
        const from = lastHit ?? hitPos;
        tl.rate *= distanceFade(tip.distanceTo(hitPos) / (j.dist * 2.5));
        if (stage === 'blast') lastBlastT = t;
        if (stage === 'soap') j.wash.soap(from, hitPos, dir, tl, dt, t);
        else if (stage === 'rinse') j.wash.rinse(from, hitPos, dir, tl, dt, t);
        else j.wash.blast(from, hitPos, dir, tl, dt, t);
        lastHit = (lastHit ?? new THREE.Vector3()).copy(hitPos);
        const delta = tip.distanceTo(hitPos) / (j.dist * 2.5);
        const amt = hit.uv1 ? j.wash.dirtAt(hit.uv1) : undefined;
        const fh = tl.fan ? fanHalf.copy(tl.fan).multiplyScalar(tl.radius * 0.9) : undefined;
        spray.hit(hitPos, hitNrm, dir, stage, dt, delta, bounceRoom(j, hitPos, hitNrm, dir), amt && { amt, colors: DIRT_COLORS[j.round.kind] }, fh);
        if (beamOnSurface && !wasHitting) spray.burst(hitPos, hitNrm, stage); // OnStartHitting
        hitDirty = !!amt && Math.max(...amt) > 0.25;
        // Broke through to clean paint: a little star where the slab let go.
        if (stage === 'blast' && wasDirtyHit && !hitDirty && t - breakAt > 0.35) {
          breakAt = t;
          glint(hitPos.clone().addScaledVector(hitNrm, tl.radius * 0.2), tl.radius * 0.9, 0, 0.35);
        }
        wasDirtyHit = hitDirty;
        hitMaterial = materialOf(j, hit.face!);
        aimPart = j.wash.partOfFace(hit.face!);
        // Haptics: a soft tick train while blasting grime, purr-free for foam.
        buzzIn -= dt;
        if (stage === 'blast' && hitDirty && buzzIn <= 0) {
          buzzIn = 0.16;
          navigator.vibrate?.(6);
        }
      } else if (beamOnSurface && lastHit) {
        hitPos.copy(lastHit); // trigger still says "hitting": beam holds its length
      } else {
        lastHit = null;
        fan.steer(null, dir, dt, screenUp);
        hitPos.copy(ray.ray.at(j.dist * 1.5, hitPos));
      }
      camera.getWorldDirection(view);
      const ramp = 1 - Math.pow(1 - Math.min(1, (t - fireStart) / 0.15), 3); // ease-out over 0.15 s
      spray.stream(stage, tip, hitPos, tl.fan ? tl.radius : tl.radius * 0.8, view, dt, ramp, camVel, tl.fan, tl.aspect);
      checkIn -= dt;
      if (checkIn <= 0) {
        checkIn = 0.3;
        check();
      }
    } else {
      spray.stop();
      // Keep checking while auto dirt removal finishes off the specks.
      if (stage === 'blast' && t - lastBlastT < ADR_SECONDS) {
        checkIn -= dt;
        if (checkIn <= 0) {
          checkIn = 0.3;
          check();
        }
      }
    }
    if (stage === 'blast' && t - lastBlastT < ADR_SECONDS) j.wash.autoClean(dt, t);
    sfx.spray(spraying, hitting, { tool: stage, dirty: hitDirty, material: hitMaterial }, dt);
    j.wash.present();
    // Highlight state machine: while spraying, h decays (h *= 1 - clamp(dt * FadeAway));
    // after a FadeInDelay grace period it loops a breathing pulse over PulseDuration.
    // Drives both the part rim and the object outline, so neither blocks your view.
    if (spraying) {
      sinceSpray = 0;
      focusGlow *= 1 - Math.min(1, dt * HL_FADE_AWAY);
    } else {
      sinceSpray = Math.min(sinceSpray + dt, 1e6);
      if (sinceSpray <= HL_DELAY) focusGlow *= 1 - Math.min(1, dt * HL_FADE_AWAY);
      else {
        const phi = ((sinceSpray - HL_DELAY) % HL_PULSE) / HL_PULSE;
        focusGlow = 0.35 + 0.65 * Math.pow(Math.sin(Math.PI * phi), 2); // pulse curve
      }
    }
    j.wash.uniforms.focusGlow.value = focusGlow;
    outline.edgeStrength = 2.5 + 3.5 * focusGlow; // always visible, brighter when idle
    flashT = Math.max(0, flashT - dt * 1.8);
    highlightT = Math.max(0, highlightT - dt);
    j.wash.uniforms.flash.value = flashT;
    j.wash.uniforms.highlight.value = highlightT > 0 ? 1 - highlightT / RADAR_T : 0;
  }
  props.update(dt); // toys keep rolling whether or not you spray
  bed?.update(dt, t);
  if (gardenMode) gardenFrame(dt);
  blingStep(dt);
  for (const jb of jobs) jb.wash.uniforms.time.value = t;
  spray.step(dt, t);
  composer.render();
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot


async function boot() {
  // Progress you can watch: each finished download or job setup ticks the loading line.
  let loaded = 0;
  const TOTAL = 6; // gun, wash bay, mud texture, three jobs
  const tick = <T,>(p: Promise<T>) =>
    p.then((v) => {
      loaded++;
      ui.loading('Filling the tank…', (loaded / TOTAL) * 100);
      return v;
    });
  // Downloads that don't depend on the day start before the server round-trip.
  const gunP = tick(loadGlb('gun'));
  const envP = tick(buildEnv(scene, loadGlb));
  init = await loadInit();
  shift = shiftFor((DEBUG && new URLSearchParams(location.search).get('date')) || init.date); // ?debug&date= previews another day
  wallet = { coins: init.coins, levels: init.levels, skins: init.skins, skin: init.skin };
  banked = init.coins;
  ui.shop(shopItems, buy, skinItems, pickSkin);
  ui.board(init.top, init.username, false);
  ui.coins(wallet.coins, 0);
  ui.loading('Filling the tank…', (loaded / TOTAL) * 100);

  // Everything loads at once, the day's three jobs included.
  const mudP = tick(new THREE.TextureLoader().loadAsync('/tex/mud_diffuse.jpg')).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
  const reachP = fetch('/models/reach.json')
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, number[]>>) : {}))
    .catch(() => ({}))
    .then((j) => (reach = j));
  let dish = 0;
  const jobsP = Promise.all([mudP, reachP]).then(([mud]) => (mudTexture = mud)).then((mud) => Promise.all(shift.rounds.map((r) => tick(loadJob(r, r.kind === 'car' ? new THREE.Vector3() : DISH_SLOTS[dish++]!, mud)))));
  const [gun, kit] = await Promise.all([gunP, envP, jobsP]);
  // Scenery and reflections aren't needed to play: they stream in once the game is up.
  scene.environment = skyEnvironment(renderer, SUN);
  buildNature(scene, kit, LOW);
  garden = init.garden ?? newGarden();
  bed = new GardenBed(scene);
  bed.sync(garden, gardenToday());
  gun.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      const m = o.material as THREE.MeshStandardMaterial;
      if (m.name === 'Nozzle') nozzleMat = m;
      gunMats[m.name] = m;
      if (m.name === 'Hose') o.visible = false; // swings across the view when aiming down
    }
    const up = /^Up_(pressure|nozzle)_(\d)/.exec(o.name);
    if (up) gearParts.push({ o, kind: up[1] as UpgradeKind, n: Number(up[2]) });
  });
  aim.add(gun.scene);
  applySkin(wallet.skin);
  showGear();

  jobs = await jobsP;
  // Toys ring the pad and bounce off the vehicle rather than passing through it.
  const car = jobs.find((jb) => jb.round.kind === 'car');
  if (car) props.obstacles = [new THREE.Box3().setFromObject(car.wash.mesh)];
  props.spawn(new THREE.Vector3(0, 0, 0), 3.4);
  props.onBump = (speed) => sfx.play('button', Math.min(1, speed / 4) * 0.6);
  // Compile every shader now, in parallel and off the main thread, so the first frames don't freeze.
  aim.visible = true; // compile skips hidden objects: the gun's shaders would build on its first frame (a stall)
  await renderer.compileAsync(scene, camera).catch(() => undefined);
  ui.loading(null);
  requestAnimationFrame(frame);

  if (init.result) {
    // Already worked today's shift: everything shines, results up.
    for (const j of jobs) {
      j.wash.parts.forEach((_, i) => j.wash.snap(i));
      j.wash.present();
    }
    roundIx = jobs.length - 1;
    const v = overview(job());
    await fly(v.pos, v.target, 1500);
    controls.autoRotate = controls.enabled = true;
    showResult(init.result);
    return;
  }

  // Intro: sweep past every job so the player sees the whole shift ahead. Start is
  // there from the first frame; pressing it cuts the tour short at the next stop.
  ui.intro(shift.day, shift.rounds.map((r) => ({ title: r.title, coins: r.coins })));
  setCrew(init.finishers);
  // Opening shot: looking straight down on the bay while the crew goal is up, then a slow
  // swoop down into the wide view.
  camera.position.copy(WIDE.target).add(new THREE.Vector3(0.3, 24, 0.6));
  controls.target.copy(WIDE.target);
  // Step 1: the crew goal, camera held still until Next. Step 2: the jobs tour and Start shift.
  await ui.crewStep(crew);
  let go = false;
  const ready = ui.introReady().then(() => (go = true));
  await fly(WIDE.pos, WIDE.target, 2200);
  for (let i = 0; i < jobs.length && !go; i++) {
    ui.introFocus(i);
    const v = overview(jobs[i]!);
    await fly(v.pos, v.target, 1300);
    if (!go) await new Promise((r) => setTimeout(r, 450));
  }
  await ready;
  sfx.ui('start_job');
  roundIx = 0;
  await startRound();
}

// Mobile webviews drop the GPU context when you switch apps; the masks live on the
// GPU, so the only fix is a reload (which restarts the shift).
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  ui.loading('The graphics took a break. Tap to reload.');
  document.addEventListener('pointerdown', () => location.reload(), { once: true });
});

boot().catch((err: unknown) => {
  console.error(err);
  ui.loading('Couldn’t open today’s shift. Pull to refresh.');
});

// Test hooks for automated screenshots: `?debug` exposes a skip-ahead.
if (DEBUG) {
  Object.assign(window, {
    rinseSkip: () => {
      const w = job().wash;
      if (stage === 'soap') w.fillFoam(1);
      if (stage === 'rinse') w.fillFoam(0);
      if (stage === 'blast') w.parts.forEach((_, i) => w.snap(i));
      check();
    },
    rinseJobs: () => jobs,
    // Splash backdrop (tools/thumbs.py): the bay as the game shows it, with this car dirty
    // on the pad and today's jobs hidden. Full post chain (AO, bloom, grade) on the main canvas.
    rinseBackdrop: async (model: string, paint: number) => {
      const c = new THREE.Color(paint);
      for (const j of jobs) j.wash.mesh.visible = false;
      // Today's car is already in the bay: shoot that one (a second copy of the same model renders wrong).
      const own = jobs.find((j) => j.round.model === model);
      const job = own ?? (await loadJob({ kind: 'car', model, title: '', paint: [c.r, c.g, c.b], seed: 11, grime: [0.95, 0.75, 0.55], coins: 0 }, new THREE.Vector3(), mudTexture));
      for (const m of job.wash.mesh.material as THREE.MeshStandardMaterial[]) if (m.name === 'Paint') m.color.copy(c); // the asked paint, even on today's own car
      job.wash.mesh.visible = true;
      job.wash.present();
      const v = overview(job);
      controls.enabled = false;
      flying = true; // keep the frame loop's controls off the camera while we shoot
      // Pulled back for the whole bay, but never through a wall (safeCam, as in play).
      const eye = safeCam(v.pos.clone().sub(v.target).multiplyScalar(1.3).add(v.target), v.target);
      controls.target.copy(v.target);
      camera.position.copy(eye);
      camera.lookAt(v.target);
      await new Promise((r) => setTimeout(r, 400)); // let reflections and AO settle
      camera.position.copy(eye);
      camera.lookAt(v.target);
      composer.render();
      const dirty = canvas.toDataURL('image/png');
      // Same frame, spotless: the splash wipes one into the other.
      job.wash.parts.forEach((_, i) => job.wash.snap(i));
      job.wash.present();
      composer.render();
      const clean = canvas.toDataURL('image/png');
      if (!own) scene.remove(job.wash.mesh);
      for (const j of jobs) j.wash.mesh.visible = true;
      flying = false;
      return [dirty, clean];
    },
    // Splash thumbnails (tools/thumbs.py): one model, dirty then spotless, 3/4 view on the
    // card colour. Rendered through the real wash shader on the main canvas (the masks live
    // in this GL context), cropped from its corner.
    // foam >= 0: QA shot with the job soaped to that level, seen from level height (undersides show).
    rinseThumb: async (model: string, paint: number, size = 480, foam = -1) => {
      const c = new THREE.Color(paint);
      const job = await loadJob({ kind: model.startsWith('car_') ? 'car' : 'dish', model, title: '', paint: [c.r, c.g, c.b], seed: 11, grime: [0.95, 0.75, 0.55], coins: 0 }, new THREE.Vector3(), mudTexture);
      const m = job.wash.mesh;
      const ts = new THREE.Scene();
      ts.background = new THREE.Color(0x1b2430);
      ts.environment = scene.environment;
      const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
      key.position.set(3, 5, 4);
      ts.add(new THREE.HemisphereLight(0xcfe6ff, 0x3a3226, 0.8), key, m);
      const sphere = new THREE.Box3().setFromObject(m).getBoundingSphere(new THREE.Sphere());
      const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
      const car = model.startsWith('car_');
      // Cars (length along X, nose at -X): front three-quarter, framed on the body (the bounding sphere wastes the frame on a long car).
      cam.position.copy(sphere.center).addScaledVector(new THREE.Vector3(car ? -1 : 0.8, car ? 0.45 : foam >= 0 ? 0.02 : 0.55, car ? 0.75 : 1).normalize(), (sphere.radius / Math.sin((15 * Math.PI) / 180)) * (car ? 0.8 : 1.05));
      cam.lookAt(sphere.center);
      const shot = () => {
        job.wash.present();
        const pr = renderer.getPixelRatio();
        renderer.setPixelRatio(1);
        renderer.setScissorTest(true);
        renderer.setScissor(0, 0, size, size);
        renderer.setViewport(0, 0, size, size);
        renderer.render(ts, cam);
        const out = document.createElement('canvas');
        out.width = out.height = size;
        out.getContext('2d')!.drawImage(canvas, 0, canvas.height - size, size, size, 0, 0, size, size);
        renderer.setScissorTest(false);
        renderer.setPixelRatio(pr);
        resize();
        return out.toDataURL('image/png');
      };
      if (foam >= 0) job.wash.fillFoam(foam);
      const dirty = shot();
      job.wash.parts.forEach((_, i) => job.wash.snap(i));
      const clean = shot();
      ts.remove(m);
      return [dirty, clean];
    },
    rinseCam: () => ({ pos: camera.position.toArray(), target: controls.target.toArray(), plazaMode, flying, playing }),
    rinseInfo: () => ({ ...renderer.info.render, passes: composer.passes.filter((x) => x.enabled).length, dpr }),
    // Cleanability QA (study doc 22): jets from many reachable angles sweep the
    // whole job; any part left under 100% has dirt a player can't reach.
    rinseSweep: (ix: number, dirs = 32, grid = 14, rate = 100, reps = 1) => {
      const j = jobs[ix]!;
      const w = j.wash;
      w.focus(-1);
      w.setSoaped(true);
      const box = new THREE.Box3().setFromObject(w.mesh);
      const c = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const R = size.length() * 1.2;
      const rc = new THREE.Raycaster();
      rc.firstHitOnly = true;
      const t = { radius: j.round.kind === 'car' ? 0.3 : w.span * 0.13, rate };
      const eye = new THREE.Vector3();
      const right = new THREE.Vector3();
      const up = new THREE.Vector3();
      const aim = new THREE.Vector3();
      for (let k = 0; k < dirs; k++) {
        // Fibonacci sphere, upper part only: nobody sprays from under the floor.
        const y = 1 - (k + 0.5) / dirs * 1.15;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const phi = k * 2.39996;
        eye.set(Math.cos(phi) * r, y, Math.sin(phi) * r);
        if (y < -0.12) continue;
        const d = eye.clone().negate();
        right.crossVectors(d, Math.abs(d.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
        up.crossVectors(right, d).normalize();
        eye.multiplyScalar(R).add(c);
        const ext = size.length() * 0.55;
        for (let gx = 0; gx < grid; gx++)
          for (let gy = 0; gy < grid; gy++) {
            aim.copy(c).addScaledVector(right, ((gx + 0.5) / grid - 0.5) * 2 * ext).addScaledVector(up, ((gy + 0.5) / grid - 0.5) * 2 * ext);
            rc.set(eye, aim.sub(eye).normalize());
            const hit = rc.intersectObject(w.mesh, false)[0];
            if (hit) for (let n = 0; n < reps; n++) w.blast(hit.point, hit.point, rc.ray.direction, t, reps > 1 ? 1 / 60 : 0.1, 0);
          }
      }
      w.tally();
      return w.parts.map((p, i) => `${p.name}:${Math.round(w.progress(i) * 1000) / 10}%/${w.total[i]}`);
    },
    // Writes public/models/reach.json rows: foam everywhere, sweep, see where it went.
    rinseReach: (ix: number) => {
      const w = jobs[ix]!.wash;
      w.fillFoam(1);
      (window as unknown as { rinseSweep: (i: number) => void }).rinseSweep(ix);
      return w.reached().map((r) => Math.round(r * 1000) / 1000);
    },
    rinseSfx: () => sfx,
    // Jump straight to a round's blast stage, and run the fixed camera's next-part move.
    rinseRound: async (ix: number) => {
      roundIx = ix;
      await startRound();
      setStage('blast');
    },
    rinseNext: () => goNextPart(),
    rinseFinishOt: () => finishOvertime(),
    rinsePlotXY: (i: number) => { const v = bed.plotTop(i).project(camera); const r = canvas.getBoundingClientRect(); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]; },
    rinseResult: () => showResult({ seconds: 180, rank: 1, finishers: 3, streak: 2, earned: 120 }),
    // Ending replay over every job, as finishShift runs it; returns strokes per job and the card photo.
    rinseReplay: async () => {
      playing = false;
      const style = shiftStyle();
      card = new Card(renderer, scene);
      await replayShift();
      const made = card;
      card = null;
      const photo = await made.draw({ day: shift.day, time: '3:42', badge: { icon: 'trophy', big: '#1', mid: 'of 12', sub: 'fastest washer today' }, title: pickTitle(style, 222, 1, 12), streak: 4 });
      return { strokes: jobs.map((j) => j.wash.strokes), style, card: photo ? await dataUrl(photo) : null };
    },
    rinseLook: (dx: number, dy: number) => walker.look(dx, dy),
    rinseState: () => ({ roundIx, stage, focus, playing, flying, total: jobs.map((j) => Array.from(j.wash.total)), cover: jobs[roundIx]?.wash.foamCover, feet: walker.pos.toArray().map((v) => +v.toFixed(2)), yaw: +walker.yaw.toFixed(3), lock: !!document.pointerLockElement }),
  });
}

// Terms, privacy and report links (Devvit Rules): iframes block plain links, so navigateTo.
document.querySelectorAll<HTMLButtonElement>('.legal [data-url]').forEach((b) => b.addEventListener('click', () => navigateTo(b.dataset.url!)));

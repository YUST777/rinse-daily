// A washable model. All state lives in textures in the model's second UV set:
//   mask  (RGBA8): R grime coat, G mud/sauce, B tar/burnt crust (1 = dirty), A part id
//   foam  (RGBA8): R soap foam amount
//   wet   (half float): R time each spot was last sprayed (wet sheen)
// Spraying is a GPU pass that draws the mesh flat in UV space and edits every
// texel near the jet in 3D, so it crosses UV seams. Progress comes from reading
// the textures back a few times a second.
import * as THREE from 'three';

const RES = 512; // default dirt-map size; the vehicle gets more via Washable.nextRes
// shortcut: wet times are seconds since page load in half floats (1 s steps after ~17 min, 2 s after ~34 min); store time mod 600 if sessions run longer.
const WET_RES = 256;
// Timelapse frames: 512 px (1 MB) x 36 on capable devices so the replay keeps the
// stripe detail people share; 256 px x 24 on LOW.
// Tuning from the cleaning-system reference (FOAM_AND_CLEANING_SYSTEM.md).
const DIRTY = Math.round(0.25 * 255); // PixelDirtyThreshold: texel counts as dirty above 0.25
export const TAU = 0.08; // SurfaceCleanThreshold: part snaps to 100% with 8% dirt left (no pixel hunting)
export const SOAP_STICK = 0.1; // SoapStickThreshold: foam starts to show
export const SOAP_COUNT = 0.4; // SoapCountThreshold: foam counts as coverage
const SOAP_CLEAN = 0.05; // SoapCleanThreshold: soap boosts cleaning above this
// Soap replaces water strength per layer, in the reference's 32 : 16 : 8 ratio
// (coat : mud : tar), relative to the top layer.
const SOAP_LAYER = [32, 16, 8]; // P_soap: replaces water strength where foamed (bottom/mid/top)
const WATER_LAYER = [2, 1, 0.5]; // bare-water strength per layer, far weaker
const FADE_EDGE = 0.35; // brush rim width: m = smoothstep(1, 1 - eps, r)
// Auto dirt removal: islands under 16 texels melt at speed 5 for 5 s after spraying.
export const ADR_SECONDS = 5;
const ADR_SPEED = 5;
const ADR_ISLAND = 16;
const HIDDEN = 15; // part id the asset pipeline gives faces no camera can see

export type DirtStyle = 'mud' | 'food';
// radius in metres at the model's scale. A fan nozzle (doc 23 §1.2) squashes the
// footprint to a stripe: `fan` is the stripe's long axis, `aspect` its thickness / length.
export type Tool = { radius: number; rate: number; fan?: THREE.Vector3; aspect?: number };

const NOISE = /* glsl */ `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

const UV_VERT = /* glsl */ `
attribute vec2 maskUv;
attribute vec3 partCol;
varying vec3 vPos;
varying vec3 vNrm;
varying vec2 vUv;
varying float vPart;
void main() {
  vPos = (modelMatrix * vec4(position, 1.0)).xyz;
  vNrm = normalize(mat3(modelMatrix) * normal);
  vUv = maskUv;
  vPart = floor(partCol.r * 16.0);
  gl_Position = vec4(maskUv * 2.0 - 1.0, 0.0, 1.0);
}`;

// Initial dirt. Cars: road film everywhere, mud caked low, tar splats.
// Dishes: grease film, sauce on the eating side, burnt crust in spots.
const GEN_FRAG = /* glsl */ `
uniform float seed;
uniform vec3 grime;
uniform float height;
uniform float base;
uniform float scale; // noise frequency: small objects get finer dirt
uniform float food;
varying vec3 vPos;
varying vec3 vNrm;
varying float vPart;
${NOISE}
void main() {
  if (vPart > ${HIDDEN - 0.5}) { gl_FragColor = vec4(0.0); return; }
  vec3 p = vPos * scale + seed;
  float up = clamp(vNrm.y, 0.0, 1.0);
  float coat = clamp(0.78 + 0.22 * fbm(p * 1.3) + 0.1 * up, 0.0, 1.0);
  float low = 1.0 - smoothstep(0.1, 0.55, (vPos.y - base) / height);
  float wheel = vPart == 10.0 && food < 0.5 ? 0.7 : 0.0;
  float where = mix(low + wheel, up * 0.45, food); // dishes: sauce sits on the eating side
  float mud = smoothstep(0.45, 0.6, fbm(p * 1.7 + 4.0) * 0.7 + where * 0.6 * grime.y + 0.1 * grime.y);
  float tar = smoothstep(0.66, 0.72, fbm(p * 3.1 + 9.0) + up * 0.05 + grime.z * 0.08);
  gl_FragColor = vec4(coat, mud, tar, (vPart + 1.0) * 16.0 / 255.0);
}`;

const STROKE = /* glsl */ `
uniform vec3 a;
uniform vec3 b;
uniform vec3 dir;
uniform float radius;
uniform float focus; // >= 0: only that part takes the spray
uniform vec3 fanR; // stripe long axis, unit, perpendicular to dir
uniform float aspect; // stripe thickness / length (1 = round)
varying vec3 vPos;
varying vec3 vNrm;
varying vec2 vUv;
varying float vPart;
float stroke(float r) {
  if (vPart > ${HIDDEN - 0.5}) return 0.0;
  if (focus >= 0.0 && abs(vPart - focus) > 0.5) return 0.0;
  // Distance to the swept segment a->b in the nozzle's elliptical metric:
  // full radius along the fan, radius * aspect across it.
  vec3 D = normalize(dir);
  vec3 U = cross(D, fanR);
  vec3 pa = vPos - a, ba = b - a;
  vec3 qp = vec3(dot(pa, fanR), dot(pa, U) / aspect, dot(pa, D));
  vec3 qb = vec3(dot(ba, fanR), dot(ba, U) / aspect, dot(ba, D));
  float t = clamp(dot(qp, qb) / max(dot(qb, qb), 1e-9), 0.0, 1.0);
  float d = length(qp - qb * t) / r;
  float facing = dot(vNrm, -dir);
  if (d >= 1.0 || facing < 0.05) return 0.0;
  // Droplet brush: full strength in the core, feathered rim (FadeEdge).
  return smoothstep(1.0, 1.0 - ${FADE_EDGE.toFixed(2)}, d) * (0.6 + 0.4 * facing);
}`;

// Pressure: strips dirt, much faster where it's been soaped.
const DIRT_FRAG = /* glsl */ `
uniform vec3 strength;
uniform sampler2D foamTex;
uniform float wipePart; // >= 0: wipe that whole part (it reached 100%)
uniform float soaped; // 1 once the Soap step is done: the soap boost lasts the whole blast
${STROKE}
void main() {
  if (wipePart >= 0.0) {
    if (abs(vPart - wipePart) > 0.5) discard;
    gl_FragColor = vec4(1.0, 1.0, 1.0, 0.0);
    return;
  }
  float f = stroke(radius);
  if (f <= 0.0) discard;
  float soap = texture2D(foamTex, vUv).r;
  // d_new = max(0, d_old - m * W_eff); soap replaces water strength (SoapReplaceCleanStrength).
  vec3 w = soap > ${SOAP_CLEAN.toFixed(2)} || soaped > 0.5 ? vec3(${SOAP_LAYER.map((v) => v.toFixed(1)).join(', ')}) : vec3(${WATER_LAYER.map((v) => v.toFixed(1)).join(', ')});
  gl_FragColor = vec4(strength * f * w, 0.0);
}`;

// Foam add / remove share one shader; blending decides which.
const FOAM_FRAG = /* glsl */ `
uniform float amount;
uniform float stick; // 1 when applying: foam only sticks where there's dirt (>= SoapStickThreshold)
uniform sampler2D dirtTex;
uniform float wipePart; // >= 0: clear all foam on that part
${STROKE}
void main() {
  if (wipePart >= 0.0) {
    if (abs(vPart - wipePart) > 0.5) discard;
    gl_FragColor = vec4(1.0, 0.0, 0.0, 0.0);
    return;
  }
  if (stick > 0.5) {
    vec3 d = texture2D(dirtTex, vUv).rgb;
    if (max(max(d.r, d.g), d.b) < ${SOAP_STICK.toFixed(2)}) discard;
  }
  float f = stroke(radius);
  if (f <= 0.0) discard;
  gl_FragColor = vec4(amount * f, 0.0, 0.0, 0.0);
}`;

const WET_FRAG = /* glsl */ `
uniform float now;
${STROKE}
void main() {
  if (stroke(radius * 1.4) <= 0.0) discard;
  gl_FragColor = vec4(now);
}`;

// Fills texels just outside UV islands from their neighbours, so bilinear
// sampling at island edges never shows dirty seams on clean paint.
const DILATE_FRAG = /* glsl */ `
uniform sampler2D src;
uniform float texel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(src, vUv);
  if (c.a > 0.0) { gl_FragColor = c; return; }
  vec4 sum = vec4(0.0);
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec4 n = texture2D(src, vUv + vec2(float(x), float(y)) * texel);
    if (n.a > 0.0) sum += vec4(n.rgb, 1.0);
  }
  gl_FragColor = sum.a > 0.0 ? vec4(sum.rgb / sum.a, 0.0) : vec4(0.0);
}`;

// Same for foam: texels outside an island (mask alpha 0) take their island
// neighbours' foam, so no seam line of half-foam shows on a rinsed dish.
const FOAM_DILATE_FRAG = /* glsl */ `
uniform sampler2D src;
uniform sampler2D part;
uniform float texel;
varying vec2 vUv;
void main() {
  if (texture2D(part, vUv).a > 0.0) { gl_FragColor = texture2D(src, vUv); return; }
  float sum = 0.0, n = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 o = vUv + vec2(float(x), float(y)) * texel;
    if (texture2D(part, o).a > 0.0) { sum += texture2D(src, o).r; n += 1.0; }
  }
  gl_FragColor = vec4(vec3(n > 0.0 ? sum / n : 0.0), 1.0);
}`;

// Auto dirt removal pass (fullscreen in mask space). A dirty texel with fewer
// than ADR_ISLAND dirty texels in its 7x7 neighbourhood is a speck: erode it.
const ADR_FRAG = /* glsl */ `
uniform sampler2D src;
uniform float texel;
uniform sampler2D wetMap;
uniform float amount;
uniform float now;
uniform float focus;
varying vec2 vUv;
bool dirtyAt(vec4 c) { return c.a > 0.0 && max(max(c.r, c.g), c.b) > ${(DIRTY / 255).toFixed(4)}; }
void main() {
  vec4 c = texture2D(src, vUv);
  if (!dirtyAt(c)) discard;
  if (focus >= 0.0 && abs(floor(c.a * 255.0 / 16.0 + 0.5) - 1.0 - focus) > 0.5) discard;
  if (now - texture2D(wetMap, vUv).r > ${ADR_SECONDS.toFixed(1)}) discard; // only recently sprayed areas
  float n = 0.0;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    if (dirtyAt(texture2D(src, vUv + vec2(float(x), float(y)) * texel))) n += 1.0;
  }
  if (n >= ${ADR_ISLAND.toFixed(1)}) discard;
  gl_FragColor = vec4(vec3(amount), 0.0);
}`;


const blend = (eq: THREE.BlendingEquation): Partial<THREE.ShaderMaterialParameters> => ({
  side: THREE.DoubleSide,
  blending: THREE.CustomBlending,
  blendEquation: eq,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendEquationAlpha: THREE.AddEquation, // alpha (part id) stays untouched
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
  depthTest: false,
  depthWrite: false,
});

// box: the part's bounds (mesh space) for framing. facing: 0..1, how much the part faces
// one way (a flat door ~1; four wheels or all the windows ~0).
// One recorded action, so the end-of-job replay can redo the whole wash stroke by stroke.
type Stroke =
  | { k: 'blast' | 'soap' | 'rinse'; a: THREE.Vector3; b: THREE.Vector3; dir: THREE.Vector3; tool: Tool; dt: number }
  | { k: 'snap' | 'focus'; part: number }
  | { k: 'fill'; v: number }
  | { k: 'soaped'; on: boolean };
const STROKE_MAX = 40000; // ~10 min of spraying at 60 fps

export type PartInfo = { name: string; center: THREE.Vector3; normal: THREE.Vector3; box: THREE.Box3; facing: number };

export class Washable {
  readonly mesh: THREE.Mesh;
  readonly parts: PartInfo[];
  readonly span: number; // largest footprint side, metres
  readonly total: Float64Array;
  readonly dirty: Float64Array;
  readonly done: boolean[];
  // Per-part completion threshold: TAU, loosened by the share of the part no jet
  // can reach (public/models/reach.json), so nobody hunts unreachable dirt.
  tau: number[] = [];
  foamCover = 0; // share of visible surface with soap on it
  // Dirt-map size for the next Washable built (big jobs need more texels to stay crisp).
  static nextRes = RES;
  private readonly res = Washable.nextRes;
  private mask = new THREE.WebGLRenderTarget(this.res, this.res, { depthBuffer: false });
  private shown = new THREE.WebGLRenderTarget(this.res, this.res, { depthBuffer: false });
  private foam = new THREE.WebGLRenderTarget(this.res, this.res, { depthBuffer: false });
  private foamShown = new THREE.WebGLRenderTarget(this.res, this.res, { depthBuffer: false });
  private foamQuadScene = new THREE.Scene();
  private dirtyFoam = true;
  private wet = new THREE.WebGLRenderTarget(WET_RES, WET_RES, { depthBuffer: false, type: THREE.HalfFloatType });
  private uvScene = new THREE.Scene();
  private uvMesh: THREE.Mesh;
  private gen: THREE.ShaderMaterial;
  private dirtPaint: THREE.ShaderMaterial;
  private foamAdd: THREE.ShaderMaterial;
  private foamSub: THREE.ShaderMaterial;
  private wetPaint: THREE.ShaderMaterial;
  private stroke = {
    a: { value: new THREE.Vector3() },
    b: { value: new THREE.Vector3() },
    dir: { value: new THREE.Vector3() },
    radius: { value: 0.3 },
    focus: { value: -1 },
    fanR: { value: new THREE.Vector3(1, 0, 0) },
    aspect: { value: 1 },
  };
  private quadScene = new THREE.Scene();
  private adrScene = new THREE.Scene();
  private adrMat: THREE.ShaderMaterial;
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private pixels = new Uint8Array(this.res * this.res * 4);
  private maskPx = new Uint8Array(this.res * this.res * 4); // last dirt readback (<= 0.3 s old)
  private texelPart = new Int8Array(this.res * this.res); // -1: no visible surface
  private dirtyMask = true;
  readonly uniforms = {
    mask: { value: this.shown.texture },
    foamMap: { value: this.foamShown.texture },
    foamFill: { value: 0 }, // overall foam cover: drives foam on HIDDEN faces, which have no foam texels
    wetMap: { value: this.wet.texture },
    mudTex: { value: null as THREE.Texture | null },
    scale: { value: 1 },
    food: { value: 0 },
    highlight: { value: 0 },
    focusPart: { value: -1 },
    flashPart: { value: -1 },
    flash: { value: 0 },
    shine: { value: 0 }, // job-done sweep, 1 -> 0
    polish: { value: 0 }, // showroom finish once the job is done
    shineC: { value: new THREE.Vector3() },
    shineR: { value: 1 },
    focusGlow: { value: 0 }, // breathing rim on the selected part; fades while spraying
    contourMode: { value: 0 },
    replay: { value: 0 },
    time: { value: 0 },
  };

  constructor(
    private renderer: THREE.WebGLRenderer,
    src: THREE.Mesh,
    partNames: string[],
    seed: number,
    grime: [number, number, number],
    style: DirtStyle,
    mudTex: THREE.Texture
  ) {
    const geo = src.geometry;
    geo.setAttribute('maskUv', geo.getAttribute('uv1'));
    geo.setAttribute('partCol', geo.getAttribute('color'));
    geo.deleteAttribute('color');
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    this.mesh = src;
    this.span = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z);
    const scale = 4.2 / this.span; // dirt detail is sized for a car; dishes get finer
    this.parts = this.measureParts(geo, partNames);
    const n = partNames.length;
    this.total = new Float64Array(n);
    this.dirty = new Float64Array(n);
    this.done = new Array<boolean>(n).fill(false);
    this.uniforms.mudTex.value = mudTex;
    this.uniforms.scale.value = scale;
    this.uniforms.food.value = style === 'food' ? 1 : 0;

    this.gen = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: GEN_FRAG,
      uniforms: {
        seed: { value: seed },
        grime: { value: new THREE.Vector3(...grime) },
        height: { value: bb.max.y - bb.min.y },
        base: { value: bb.min.y },
        scale: { value: scale },
        food: { value: style === 'food' ? 1 : 0 },
      },
      side: THREE.DoubleSide,
    });
    this.dirtPaint = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: DIRT_FRAG,
      uniforms: {
        ...this.stroke,
        strength: { value: new THREE.Vector3() },
        foamTex: { value: this.foam.texture },
        wipePart: { value: -1 },
        soaped: { value: 0 },
      },
      ...blend(THREE.ReverseSubtractEquation),
    });
    this.foamAdd = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: FOAM_FRAG,
      uniforms: { ...this.stroke, amount: { value: 0 }, stick: { value: 1 }, dirtTex: { value: this.mask.texture }, wipePart: { value: -1 } },
      ...blend(THREE.AddEquation),
    });
    this.foamSub = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: FOAM_FRAG,
      uniforms: { ...this.stroke, amount: { value: 0 }, stick: { value: 0 }, dirtTex: { value: this.mask.texture }, wipePart: { value: -1 } },
      ...blend(THREE.ReverseSubtractEquation),
    });
    this.wetPaint = new THREE.ShaderMaterial({
      vertexShader: UV_VERT,
      fragmentShader: WET_FRAG,
      uniforms: { ...this.stroke, now: { value: 0 } },
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      depthTest: false,
      depthWrite: false,
    });
    this.uvMesh = new THREE.Mesh(geo, this.gen);
    this.uvMesh.matrixAutoUpdate = false;
    this.uvMesh.frustumCulled = false; // its world matrix places it far outside the UV camera
    this.uvScene.add(this.uvMesh);

    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: DILATE_FRAG,
        uniforms: { src: { value: this.mask.texture }, texel: { value: 1 / this.res } },
        depthTest: false,
      })
    );
    this.quadScene.add(quad);
    this.foamQuadScene.add(
      new THREE.Mesh(
        quad.geometry,
        new THREE.ShaderMaterial({
          vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
          fragmentShader: FOAM_DILATE_FRAG,
          uniforms: { src: { value: this.foam.texture }, part: { value: this.mask.texture }, texel: { value: 1 / this.res } },
          depthTest: false,
        })
      )
    );

    this.adrMat = new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: ADR_FRAG,
      uniforms: {
        src: { value: this.shown.texture },
        texel: { value: 1 / this.res },
        wetMap: { value: this.wet.texture },
        amount: { value: 0 },
        now: { value: 0 },
        focus: { value: -1 },
      },
      ...blend(THREE.ReverseSubtractEquation),
    });
    this.adrScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.adrMat));

    const mats = Array.isArray(src.material) ? src.material : [src.material];
    src.material = mats.map((m) => this.dirtMaterial(m));
  }

  // Area-weighted centre and facing of each part, for framing the camera on it.
  private measureParts(geo: THREE.BufferGeometry, names: string[]): PartInfo[] {
    const info = names.map((name) => ({ name, center: new THREE.Vector3(), normal: new THREE.Vector3(), area: 0, box: new THREE.Box3() }));
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('partCol');
    const idx = geo.getIndex();
    const tri = idx ? idx.count / 3 : pos.count / 3;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let t = 0; t < tri; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      const p = Math.floor(col.getX(i0) * 16);
      const pi = info[p];
      if (!pi) continue; // hidden faces
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      n.subVectors(c, b).cross(a.clone().sub(b));
      const area = n.length() / 2;
      pi.area += area;
      pi.box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      pi.center.addScaledVector(a.add(b).add(c), area / 3);
      pi.normal.add(n); // length already area-weighted
    }
    return info.map(({ name, center, normal, area, box }) => ({
      name,
      center: area > 0 ? center.divideScalar(area) : center,
      facing: area > 0 ? Math.min(1, normal.length() / (2 * area)) : 0, // |sum n dA| / sum dA
      normal: normal.lengthSq() > 0 ? normal.normalize() : new THREE.Vector3(0, 1, 0),
      box,
    }));
  }

  // Bakes today's dirt and the per-part totals. Call once the mesh is placed.
  init() {
    this.mesh.updateWorldMatrix(true, false);
    this.uvMesh.matrix.copy(this.mesh.matrixWorld);
    this.uvMesh.material = this.gen;
    this.draw(this.mask, 0);
    this.clear(this.foam, 0);
    this.clear(this.wet, -1000);
    this.tally();
    for (let i = 0; i < this.texelPart.length; i++) {
      const a = this.maskPx[i * 4 + 3]!;
      this.texelPart[i] = a === 0 ? -1 : Math.round(a / 16) - 1;
    }
    this.total.set(this.dirty);
    this.done.forEach((_, i) => (this.done[i] = this.total[i]! === 0));
    this.present();
  }

  // ---- Stroke log + replay: record every action while playing, then re-run them
  // from the filthy start in fast-forward for the shareable timelapse.
  recordStrokes = false;
  private log: Stroke[] = [];
  private replaying = false;
  private replayAt = 0;
  private record(s: Stroke) {
    if (this.recordStrokes && !this.replaying && this.log.length < STROKE_MAX) this.log.push(s);
  }
  get strokes() {
    return this.log.length;
  }
  replayStart() {
    this.replaying = true;
    this.replayAt = 0;
    this.uvMesh.material = this.gen;
    this.draw(this.mask, 0);
    this.clear(this.foam, 0);
    this.clear(this.wet, -1000);
    this.setSoaped(false);
    this.focus(-1);
    this.present();
  }
  // Applies strokes up to index n (exclusive), stamping wetness at `now` so fresh passes gleam.
  replayTo(n: number, now: number) {
    const end = Math.min(n, this.log.length);
    for (; this.replayAt < end; this.replayAt++) {
      const s = this.log[this.replayAt]!;
      if (s.k === 'blast' || s.k === 'soap' || s.k === 'rinse') this[s.k](s.a, s.b, s.dir, s.tool, s.dt, now);
      else if (s.k === 'snap') this.snap(s.part);
      else if (s.k === 'focus') this.focus(s.part);
      else if (s.k === 'fill') this.fillFoam(s.v);
      else if (s.k === 'soaped') this.setSoaped(s.on);
    }
    this.present();
  }
  replayEnd(now: number) {
    this.replayTo(this.log.length, now);
    this.focus(-1);
    this.replaying = false;
  }
  private recordSpray(k: 'blast' | 'soap' | 'rinse', a: THREE.Vector3, b: THREE.Vector3, dir: THREE.Vector3, tool: Tool, dt: number) {
    if (!this.recordStrokes || this.replaying) return;
    this.record({ k, a: a.clone(), b: b.clone(), dir: dir.clone(), tool: tool.fan ? { ...tool, fan: tool.fan.clone() } : { ...tool }, dt });
  }

  setSoaped(on: boolean) {
    this.record({ k: 'soaped', on });
    this.dirtPaint.uniforms.soaped!.value = on ? 1 : 0;
  }

  // Frees the GPU memory of a job that has left the bay (overtime swaps jobs in and out).
  dispose() {
    for (const rt of [this.mask, this.shown, this.foam, this.foamShown, this.wet, ...this.snaps]) rt.dispose();
    this.snaps = [];
    this.uvMesh.geometry.dispose();
    const mats = this.mesh.material;
    for (const m of Array.isArray(mats) ? mats : [mats]) m.dispose();
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }

  focus(part: number) {
    this.record({ k: 'focus', part });
    // Visual only: the jet cleans whatever it hits, so one sweep runs on across part seams.
    this.uniforms.focusPart.value = part;
  }

  private setStroke(a: THREE.Vector3, b: THREE.Vector3, dir: THREE.Vector3, tool: Tool) {
    this.stroke.a.value.copy(a);
    this.stroke.b.value.copy(b);
    this.stroke.dir.value.copy(dir);
    this.stroke.radius.value = tool.radius;
    // Fan axis made exactly perpendicular to the jet (any axis will do for a round one).
    const d = this.stroke.dir.value.clone().normalize();
    const f = this.stroke.fanR.value.copy(tool.fan ?? (Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)));
    f.addScaledVector(d, -f.dot(d));
    if (f.lengthSq() < 1e-8) f.set(1, 0, 0).addScaledVector(d, -d.x);
    f.normalize();
    this.stroke.aspect.value = tool.fan ? (tool.aspect ?? 1) : 1;
  }

  private wetten(now: number) {
    this.wetPaint.uniforms.now!.value = now;
    this.uvMesh.material = this.wetPaint;
    this.draw(this.wet);
  }

  // Pressure jet: strips dirt (focused part only) and knocks the foam back.
  blast(a: THREE.Vector3, b: THREE.Vector3, dir: THREE.Vector3, tool: Tool, dt: number, now: number) {
    this.recordSpray('blast', a, b, dir, tool, dt);
    this.setStroke(a, b, dir, tool);
    const u = this.dirtPaint.uniforms;
    u.strength!.value.setScalar(tool.rate * dt); // per-layer weights live in the shader (soap/water)
    this.uvMesh.material = this.dirtPaint;
    this.draw(this.mask);
    this.foamSub.uniforms.amount!.value = 4 * dt; // the jet strips foam fast so you see the clean surface
    this.uvMesh.material = this.foamSub;
    this.draw(this.foam);
    this.wetten(now);
  }

  // Foam cannon: lays soap anywhere.
  soap(a: THREE.Vector3, b: THREE.Vector3, dir: THREE.Vector3, tool: Tool, dt: number, now: number) {
    this.recordSpray('soap', a, b, dir, tool, dt);
    this.setStroke(a, b, dir, tool);
    this.foamAdd.uniforms.amount!.value = tool.rate * dt;
    this.uvMesh.material = this.foamAdd;
    this.draw(this.foam);
    this.wetten(now);
  }

  // Rinse hose: washes the foam off.
  rinse(a: THREE.Vector3, b: THREE.Vector3, dir: THREE.Vector3, tool: Tool, dt: number, now: number) {
    this.recordSpray('rinse', a, b, dir, tool, dt);
    this.setStroke(a, b, dir, tool);
    this.foamSub.uniforms.amount!.value = tool.rate * dt;
    this.uvMesh.material = this.foamSub;
    this.draw(this.foam);
    this.wetten(now);
  }

  // Finishes a stage cleanly: soap everywhere / foam gone / a part wiped.
  fillFoam(v: number) {
    this.record({ k: 'fill', v });
    this.clear(this.foam, v);
    this.uniforms.foamFill.value = v;
  }

  snap(part: number) {
    this.record({ k: 'snap', part });
    this.dirtPaint.uniforms.wipePart!.value = part;
    this.uvMesh.material = this.dirtPaint;
    this.draw(this.mask);
    this.dirtPaint.uniforms.wipePart!.value = -1;
    // A finished part is spotless: its leftover foam goes too.
    this.foamSub.uniforms.wipePart!.value = part;
    this.uvMesh.material = this.foamSub;
    this.draw(this.foam);
    this.foamSub.uniforms.wipePart!.value = -1;
  }

  // ---- Timelapse: low-res snapshots of dirt (rgb) + foam (alpha) as you work.
  // Up to SNAP_MAX frames; when full, every other frame is dropped and the
  // capture interval doubles, so a long job still spans start to finish.
  private snaps: THREE.WebGLRenderTarget[] = [];
  private snapScene = new THREE.Scene();
  snapInterval = 0.8; // seconds of active play between captures
  private readonly snapRes = this.res >= 1024 ? 512 : 256;
  private readonly snapMax = this.res >= 1024 ? 36 : 24;

  capture() {
    if (this.snaps.length >= this.snapMax) {
      this.snaps.filter((_, i) => i % 2 === 1).forEach((rt) => rt.dispose());
      this.snaps = this.snaps.filter((_, i) => i % 2 === 0);
      this.snapInterval *= 2;
    }
    if (!this.snapScene.children.length) {
      this.snapScene.add(
        new THREE.Mesh(
          new THREE.PlaneGeometry(2, 2),
          new THREE.ShaderMaterial({
            vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
            fragmentShader: 'uniform sampler2D m; uniform sampler2D f; varying vec2 vUv; void main() { gl_FragColor = vec4(texture2D(m, vUv).rgb, texture2D(f, vUv).r); }',
            uniforms: { m: { value: this.shown.texture }, f: { value: this.foamShown.texture } },
            depthTest: false,
          })
        )
      );
    }
    this.present();
    const rt = new THREE.WebGLRenderTarget(this.snapRes, this.snapRes, { depthBuffer: false });
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(rt);
    r.render(this.snapScene, this.quadCam);
    r.setRenderTarget(prev);
    this.snaps.push(rt);
  }

  get frames() {
    return this.snaps.length;
  }

  // Shows timelapse frame i (0..frames-1), or the live state for null.
  showFrame(i: number | null) {
    const live = i === null || !this.snaps.length;
    this.uniforms.mask.value = live ? this.shown.texture : this.snaps[Math.min(i!, this.snaps.length - 1)]!.texture;
    this.uniforms.replay.value = live ? 0 : 1;
  }

  present() {
    if (!this.dirtyMask && !this.dirtyFoam) return;
    const prev = this.renderer.getRenderTarget();
    if (this.dirtyMask) {
      this.renderer.setRenderTarget(this.shown);
      this.renderer.render(this.quadScene, this.quadCam);
    }
    if (this.dirtyFoam) {
      this.renderer.setRenderTarget(this.foamShown);
      this.renderer.render(this.foamQuadScene, this.quadCam);
    }
    this.renderer.setRenderTarget(prev);
    this.dirtyMask = this.dirtyFoam = false;
  }

  // Counts dirty texels per part from the mask. ~1 MB read; a few times a second.
  tally() {
    this.renderer.readRenderTargetPixels(this.mask, 0, 0, this.res, this.res, this.maskPx);
    this.dirty.fill(0);
    const px = this.maskPx;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3]!;
      if (a === 0) continue;
      if (px[i]! > DIRTY || px[i + 1]! > DIRTY || px[i + 2]! > DIRTY) this.dirty[Math.round(a / 16) - 1]!++;
    }
  }

  // Share of the visible surface carrying foam above `level` (0..255).
  tallyFoam(level: number) {
    this.renderer.readRenderTargetPixels(this.foam, 0, 0, this.res, this.res, this.pixels);
    let all = 0;
    let on = 0;
    for (let i = 0; i < this.texelPart.length; i++) {
      if (this.texelPart[i]! < 0) continue;
      all++;
      if (this.pixels[i * 4]! > level) on++;
    }
    this.foamCover = all ? on / all : 0;
    this.uniforms.foamFill.value = this.foamCover;
    return this.foamCover;
  }

  // QA: share of each part's texels the foam was stripped from (foam filled, then swept).
  reached() {
    this.tallyFoam(127);
    const all = this.parts.map(() => 0);
    const hit = this.parts.map(() => 0);
    for (let i = 0; i < this.texelPart.length; i++) {
      const p = this.texelPart[i]!;
      if (p < 0 || p >= all.length) continue;
      all[p]!++;
      if (this.pixels[i * 4]! <= 127) hit[p]!++;
    }
    return all.map((n, p) => (n ? hit[p]! / n : 1));
  }

  // p = clamp((1 - D/D0) / (1 - tau)): reaches 1 with tau of the dirt still left.
  progress(part: number) {
    if (this.done[part]) return 1;
    const d0 = this.total[part]!;
    if (d0 === 0) return 1;
    const tau = this.tau[part] ?? TAU;
    return Math.min(1, Math.max(0, (1 - this.dirty[part]! / d0) / (1 - tau)));
  }

  // Weighted by w = D0 (1 - tau): the dirt each part actually needs removed.
  overall() {
    let sw = 0;
    let swp = 0;
    for (let i = 0; i < this.total.length; i++) {
      const w = this.total[i]! * (1 - (this.tau[i] ?? TAU));
      if (w <= 0) continue;
      sw += w;
      swp += w * this.progress(i);
    }
    return sw <= 0 ? 1 : swp / sw;
  }

  // Auto dirt removal: melts specks smaller than ADR_ISLAND texels that were
  // sprayed in the last ADR_SECONDS, so nobody hunts single pixels.
  autoClean(dt: number, now: number) {
    this.present(); // the pass reads the dilated copy, never the target it writes
    const u = this.adrMat.uniforms;
    u.amount!.value = ADR_SPEED * dt;
    u.now!.value = now;
    u.focus!.value = this.stroke.focus.value;
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.mask);
    r.render(this.adrScene, this.quadCam);
    r.setRenderTarget(prev);
    r.autoClear = auto;
    this.dirtyMask = true;
  }

  // Dirt layers (0..1) under a mask UV, from the last readback: drives dirt particles.
  dirtAt(uv: THREE.Vector2): [number, number, number] {
    const n = this.res;
    const x = Math.min(n - 1, Math.max(0, Math.floor(uv.x * n)));
    const y = Math.min(n - 1, Math.max(0, Math.floor(uv.y * n)));
    const i = (y * n + x) * 4;
    return [this.maskPx[i]! / 255, this.maskPx[i + 1]! / 255, this.maskPx[i + 2]! / 255];
  }

  // Which part a world-space hit belongs to (from the hit triangle's vertex color).
  partOfFace(face: THREE.Face) {
    const p = Math.floor(this.mesh.geometry.getAttribute('partCol').getX(face.a) * 16);
    return p < this.parts.length ? p : -1;
  }

  private clear(target: THREE.WebGLRenderTarget, v: number) {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const c = r.getClearColor(new THREE.Color());
    const al = r.getClearAlpha();
    r.setRenderTarget(target);
    r.setClearColor(new THREE.Color(v, v, v), v);
    r.clear(true, false, false);
    r.setClearColor(c, al);
    r.setRenderTarget(prev);
    if (target === this.foam) this.dirtyFoam = true;
  }

  private draw(target: THREE.WebGLRenderTarget, clearTo?: number) {
    if (clearTo !== undefined) this.clear(target, clearTo);
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(target);
    r.render(this.uvScene, this.quadCam);
    r.setRenderTarget(prev);
    r.autoClear = auto;
    if (target === this.mask) this.dirtyMask = true;
    if (target === this.foam) this.dirtyFoam = true;
  }

  // The model's own material with dirt, foam and wetness composited on top.
  private dirtMaterial(src: THREE.Material) {
    const m = src as THREE.MeshStandardMaterial;
    const name = m.name.toLowerCase();
    const out = new THREE.MeshPhysicalMaterial({
      color: m.color,
      map: m.map,
      roughness: Math.min(m.roughness, 0.5),
      metalness: m.metalness,
      clearcoat: name.includes('paint') || name.includes('ceramic') ? 0.9 : 0.2,
      clearcoatRoughness: 0.06,
    });
    out.name = m.name;
    if (name.includes('fur') || name.includes('cream')) {
      // Plush: fully matte with a velvet sheen at grazing angles, never a plastic gloss.
      out.roughness = 1;
      out.clearcoat = 0.001; // > 0 keeps the clearcoat code the wet-film shader writes to
      out.sheen = 1;
      out.sheenRoughness = 0.55;
      out.sheenColor = m.color.clone().lerp(new THREE.Color(1, 0.95, 0.85), 0.45);
    }
    if (name.includes('glass')) {
      // Car glass: near-black tinted mirror that picks up the sky, not grey plastic.
      out.color.setRGB(0.012, 0.022, 0.035);
      out.roughness = 0.03;
      out.metalness = 0.15;
      out.clearcoat = 1;
      out.clearcoatRoughness = 0.01;
      out.envMapIntensity = 1.8;
      out.specularIntensity = 1;
    }
    out.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec2 maskUv;
attribute vec3 partCol;
varying vec2 vMaskUv;
varying vec3 vWashPos;
varying vec3 vWashNrm;
varying float vWashPart;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vMaskUv = maskUv;
vWashPos = (modelMatrix * vec4(position, 1.0)).xyz;
vWashNrm = normalize(mat3(modelMatrix) * normal);
vWashPart = floor(partCol.r * 16.0);`
        );
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D mask;
uniform sampler2D foamMap;
uniform float foamFill;
uniform sampler2D wetMap;
uniform sampler2D mudTex;
uniform float scale;
uniform float food;
uniform float highlight;
uniform float focusPart;
uniform float flashPart;
uniform float flash;
uniform float shine;
uniform float polish;
uniform vec3 shineC;
uniform float shineR;
uniform float focusGlow;
uniform float contourMode; // 0 off, 1 foam edge (soap/rinse), 2 work left (blast)
uniform float replay; // 1 while a timelapse frame is bound to mask (foam in its alpha)
uniform float time;
varying vec2 vMaskUv;
varying vec3 vWashPos;
varying vec3 vWashNrm;
varying float vWashPart;
${NOISE}
vec3 triMud(vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0)); w /= w.x + w.y + w.z;
  return texture2D(mudTex, p.zy).rgb * w.x + texture2D(mudTex, p.xz).rgb * w.y + texture2D(mudTex, p.xy).rgb * w.z;
}`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
vec3 sp = vWashPos * scale; // dirt detail in "car-sized" units
vec4 maskPx = texture2D(mask, vMaskUv);
vec3 amt = maskPx.rgb;
// The foam map isn't dilated, so bilinear taps at a UV island edge mix in empty
// texels and foam dips along seams. Mask alpha (part id, 0 outside islands) dips
// the same way: divide it out.
float islandCov = clamp(maskPx.a * 255.0 / (16.0 * (vWashPart + 1.0)), 0.25, 1.0);
float foamAmt = replay > 0.5 ? maskPx.a : texture2D(foamMap, vMaskUv).r; // foam map is dilated across seams
// Faces the pipeline culled as unreachable (undersides, the bear's neck) still show from low angles:
// they foam up with the rest of the job and rinse off with it.
if (vWashPart > ${HIDDEN - 0.5} && replay < 0.5) foamAmt = smoothstep(0.3, 0.7, foamFill);
float wetAge = max(time - texture2D(wetMap, vMaskUv).r, 0.0);
float wet = 1.0 - smoothstep(1.5, 6.0, wetAge);
float fresh = exp(-wetAge * 5.0); // ~0.3 s flash right behind the jet
float px = length(fwidth(sp)) + 1e-5; // sp units per pixel: fade any detail finer than ~3 px
vec3 scan = triMud(sp * 0.55, vWashNrm);
float grain = dot(scan, vec3(0.333));
float blot = fbm(sp * 2.1 + 5.0);
// Beer-Lambert dirt: thickness = d * Tmax, alpha = 1 - exp(-thickness / lambda).
// d is measured above the counting threshold, so dirt thins out and is all but
// invisible by the time it stops counting as dirty.
// Thick, opaque coats that let go in one go: a narrow band just above the counting
// threshold, ragged by grain, so the jet leaves a crisp clean edge instead of a fade.
float edgeN = (grain - 0.35) * 0.12 + (blot - 0.5) * 0.08;
float cGrime = smoothstep(0.2, 0.27, amt.r + edgeN);
float cMud = smoothstep(0.2, 0.27, amt.g + edgeN);
float cTar = smoothstep(0.47, 0.53, amt.b + (grain - 0.35) * 0.4);
// Car: road film, mud, tar. Dishes: grease, tomato sauce, burnt crust.
vec3 grimeCol = mix(mix(vec3(0.16, 0.13, 0.09), scan * vec3(0.7, 0.6, 0.48), 0.6),
                    mix(vec3(0.42, 0.33, 0.12), scan * vec3(0.9, 0.75, 0.35), 0.5), food);
vec3 mudCol = mix(scan * vec3(0.85, 0.7, 0.55), scan * vec3(1.1, 0.35, 0.18) + vec3(0.12, 0.0, 0.0), food);
vec3 tarCol = mix(vec3(0.012, 0.011, 0.01), vec3(0.05, 0.025, 0.01), food) + scan * 0.04;
// Porosity darkening: wet surfaces soak up scattered light and look deeper, slightly cool.
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.74, 0.77, 0.82), wet);
// The grime coat is a thick film: only a hint of the paint colour reads through it.
diffuseColor.rgb = mix(diffuseColor.rgb, grimeCol * mix(1.0, 0.75, wet) * (0.75 + 0.5 * diffuseColor.rgb), cGrime * 0.92);
diffuseColor.rgb = mix(diffuseColor.rgb, mudCol * mix(1.0, 0.7, wet), cMud);
diffuseColor.rgb = mix(diffuseColor.rgb, tarCol, cTar);
float grimy = max(max(cGrime, cMud), cTar);
// Snow foam, as it looks on a real car: a thick creamy near-white blanket with a fine
// grain (no big bubbles), soft lumpy edges, sagging into vertical runs on the sides,
// and speckled where it's thin, the paint showing through tiny pores.
float fineFade = 1.0 - smoothstep(0.12, 0.35, 40.0 * px); // drop detail finer than ~3 px
float wallF = 1.0 - smoothstep(0.35, 0.8, abs(vWashNrm.y));
vec3 sag = vec3(0.0, time * 0.035, 0.0); // the whole layer creeps downhill
float lump = vnoise(sp * 2.6 + sag) * 0.6 + vnoise(sp * 6.0 + sag) * 0.4;
// Runs: thickness stretched into vertical streaks on walls.
float runs = mix(0.5, vnoise(vec3(sp.x * 11.0, sp.y * 0.8 + time * 0.05, sp.z * 11.0)), wallF * (1.0 - smoothstep(0.12, 0.35, 11.0 * px)));
float fgrain = mix(0.5, vnoise(sp * 40.0 + sag), fineFade);
float grain2 = mix(0.5, vnoise(sp * 26.0 + sag * 2.0) * 0.7 + vnoise(sp * 60.0) * 0.3, 1.0 - smoothstep(0.12, 0.35, 26.0 * px));
float foamH = lump * 0.55 + runs * 0.25 + fgrain * 0.2;
float thick = foamAmt * (0.75 + 0.5 * lump) * (0.8 + 0.45 * runs);
float foamS = smoothstep(${SOAP_STICK.toFixed(2)}, ${SOAP_COUNT.toFixed(2)}, thick);
// Pores: where the layer is thin it breaks into holes, the surface showing through.
float pore = smoothstep(0.66, 0.72, grain2 + 0.12 * (1.0 - foamS)); // always a few holes, more where thin
float cFoam = clamp((foamS * (1.0 - pore) - 0.5) * 3.2 + 0.5, 0.0, 1.0); // crisp-edged blobs, like the reference
// Off-white with a faint cool shadow in the thin, low parts; brighter on the thick lumps.
// Bright, flat white: reads at a glance against dirt and paint alike.
vec3 foamCol = mix(vec3(0.56, 0.6, 0.64), vec3(0.74, 0.75, 0.76), smoothstep(0.2, 0.6, foamH)); // albedo, not light: x3 sun still stays under the bloom threshold
foamCol *= 0.97 + 0.04 * fgrain;
diffuseColor.rgb = mix(diffuseColor.rgb, foamCol, cFoam);
// Parts you aren't working on step back.
bool unfocused = focusPart >= 0.0 && abs(vWashPart - focusPart) > 0.5;
if (unfocused) diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.4) * 0.45;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.04, wet);
roughnessFactor = mix(roughnessFactor, mix(0.9, 0.45, wet), grimy);
roughnessFactor = mix(roughnessFactor, 0.5, cTar);
roughnessFactor = mix(roughnessFactor, mix(0.9, 0.7, foamH), cFoam); // matte cream: no hot specular on the suds`
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `#include <metalnessmap_fragment>
metalnessFactor *= 1.0 - max(grimy, cFoam);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
{ // raise grime and foam off the surface
  float h = cGrime * (0.3 + 0.7 * grain) + cMud * (0.8 + 0.8 * grain) + cTar * 0.6 + cFoam * (0.3 + 0.4 * lump + 0.1 * fgrain);
  // Wet runoff: rivulets scroll down walls (not across flat tops) while wet,
  // fading out where they'd be finer than a few pixels.
  float wall = 1.0 - smoothstep(0.4, 0.8, abs(vWashNrm.y));
  float rivFade = 1.0 - smoothstep(0.12, 0.35, 10.0 * px);
  h += wet * wall * rivFade * (1.0 - grimy) * (1.0 - cFoam) * 0.45 * vnoise(vec3(sp.x * 10.0, sp.y * 2.0 + time * 1.6, sp.z * 10.0));
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  normal = normalize(abs(det) * normal - g * 0.01 / scale);
}`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
// Wet film: a mirror clear-coat over the clean surface that picks up the environment.
material.clearcoat = mix(material.clearcoat, 1.0, wet) * (1.0 - max(grimy, cFoam));
material.clearcoatRoughness = mix(material.clearcoatRoughness, min(material.clearcoatRoughness, 0.03), wet);
// Job done: a showroom polish, mirror clear-coat and glossier base.
float pol = polish * (1.0 - step(0.5, replay)); // the timelapse replays the dirty car: no showroom gloss
material.clearcoat = mix(material.clearcoat, 1.0, pol * (1.0 - max(grimy, cFoam)));
material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.02, pol);
material.roughness = mix(material.roughness, max(0.06, material.roughness * 0.45), pol);`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
totalEmissiveRadiance = vec3(0.0); // lamps stay off
float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 3.0);
// Freshly blasted surface: a brief bright sheen with a few glints right behind the jet.
totalEmissiveRadiance += vec3(0.8, 0.93, 1.0) * fresh * (1.0 - grimy) * (1.0 - cFoam) * (0.06 + 0.3 * fres); // smooth sheen, no speckle
// Suds scatter light inside: a touch of glow keeps them fluffy in shadow.
totalEmissiveRadiance += foamCol * cFoam * (unfocused ? 0.01 : 0.02);
// Dirt radar: I = DirtMask * gradient(t / T), a wave rising through leftover grime only.
if (highlight > 0.0) {
  float env = smoothstep(0.0, 0.08, highlight) * (1.0 - smoothstep(0.7, 1.0, highlight));
  float wave = smoothstep(0.25, 0.0, abs(fract(sp.y * 0.35 - highlight * 2.0) - 0.5));
  vec3 grad = mix(vec3(1.0, 0.45, 0.05), vec3(0.2, 0.85, 1.0), 0.5 + 0.5 * sin(highlight * 12.566));
  totalEmissiveRadiance += grad * grimy * env * (0.8 + 1.2 * wave);
}
// Completion gleam: white -> aqua -> gold sweep plus a Fresnel rim, t over the flash.
if (abs(vWashPart - flashPart) < 0.5 && flash > 0.0) {
  float ft = 1.0 - flash;
  vec3 fc = ft < 0.5 ? mix(vec3(1.0), vec3(0.3, 0.9, 1.0), ft * 2.0) : mix(vec3(0.3, 0.9, 1.0), vec3(1.0, 0.8, 0.3), ft * 2.0 - 1.0);
  float sweep = smoothstep(0.12, 0.0, abs(sp.y * 0.3 - (ft * 3.0 - 0.5)));
  // Emissive_flash = C_flash * (0.5 + 0.5 f_rim), plus the sweep band.
  totalEmissiveRadiance += fc * flash * (0.5 + 0.5 * fres) * 1.6 + fc * flash * sweep;
}
// Job done: a bright band of light wipes across the whole object, twice, with a rim glow.
if (shine > 0.0) {
  float st = 1.0 - shine;
  float u = dot(vWashPos - shineC, normalize(vec3(0.75, 1.0, 0.3))) / shineR;
  float p1 = st * 3.6 - 1.4, p2 = p1 - 0.9;
  float band = smoothstep(0.16, 0.0, abs(u - p1)) * 1.8 + smoothstep(0.05, 0.0, abs(u - p1 + 0.22)) * 1.2
             + smoothstep(0.08, 0.0, abs(u - p2)) * 0.9;
  vec3 bc = vec3(1.0, 0.95, 0.82);
  totalEmissiveRadiance += bc * band * (1.0 - max(grimy, cFoam)) + vec3(0.85, 0.95, 1.0) * fres * 0.7 * sin(st * 3.14159);
}
bool focused = focusPart >= 0.0 && abs(vWashPart - focusPart) < 0.5;
// Tracked part outline: Emissive_obj = C * h * (k_fill + k_rim * f_rim), k_fill 0.15, k_rim 0.85.
if (focused) totalEmissiveRadiance += vec3(0.15, 0.6, 1.0) * focusGlow * (0.15 + 0.85 * fres);
// Contour of what's left: a thin blue line where the foam / grime boundary is,
// so you can see the patches still to do. Anti-aliased ~2 px line from the
// distance to the 0.5 crossing in pixels. Texels at a UV island edge (islandCov
// dips below 1) are a seam, not a real edge, so no line there.
if (contourMode > 0.5 && (contourMode < 1.5 || focused || focusPart < 0.0)) {
  float v = contourMode < 1.5 ? foamS : max(foamS, grimy);
  float line = 1.0 - smoothstep(0.6, 1.4, abs(v - 0.5) / max(fwidth(v), 1e-4));
  line *= replay > 0.5 ? 1.0 : smoothstep(0.8, 0.95, islandCov);
  // Ink the albedo too (lighting runs after this chunk), so the line stays blue
  // on bright foam instead of clipping to white.
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.2, 0.55), line);
  totalEmissiveRadiance += vec3(0.05, 0.45, 1.0) * line * 1.2;
}`
        );
    };
    return out;
  }
}

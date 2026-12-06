// Town Square scene (shared/plaza.ts rules): a muddy tiled plaza out past the back of the
// bay, ringed by snowy houses and Christmas props. Two instanced meshes: the mural tiles
// (wet, glossy, colored from public/plaza/mural.png) and a mud crust over each, which
// erodes in a noisy pattern as its per-tile dirt drops from 1 to 0 under the jet.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PLAZA_N, isClean } from '../shared/plaza';

export const PLAZA_CENTER = new THREE.Vector3(0, 0, 60);
const TILE = 0.5;
const SIZE = PLAZA_N * TILE;
const TOP = 0.08; // tile top above the ground
const CRUST = 0.03; // mud on top of a tile


// One tile as a washable job mesh (wash.ts): only its top, a square laid flush on the mud
// crust (the sides would hide dirt you can't reach). The middle bulges a hair so the dirt
// generator has a height to work with; uv1 spans the whole mask; part 0 sits in the vertex
// color red channel, the way the Blender pipeline tags parts.
export const TILE_TOP = TOP + 0.063; // a hair over the tile under the mud (its own crust is hidden while you wash it)
export function tileGeometry() {
  const g = new THREE.PlaneGeometry(TILE * 0.86, TILE * 0.86, 2, 2).rotateX(-Math.PI / 2); // the tile's flat top, inside its rounded edge
  g.getAttribute('position').setY(4, 0.004);
  g.computeVertexNormals();
  const uv = g.getAttribute('uv');
  const uv1 = new Float32Array(uv.count * 2);
  for (let v = 0; v < uv.count; v++) {
    uv1[v * 2] = 0.02 + uv.getX(v) * 0.96;
    uv1[v * 2 + 1] = 0.02 + uv.getY(v) * 0.96;
  }
  g.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(uv.count * 3).map((_, k) => (k % 3 === 0 ? 0.5 / 16 : 0)), 3));
  g.clearGroups();
  g.addGroup(0, g.index!.count, 0);
  return g;
}

const mat = (c: number, r = 0.85, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, emissive: e ? c : 0, emissiveIntensity: e });
const M = {
  snow: mat(0xdde5ef, 1),
  stone: mat(0x6d6a66, 0.9),
  grout: mat(0x4a3322, 1),
  roof: mat(0xe6edf5, 0.9),
  trim: mat(0xf4efe4, 0.7),
  shutter: mat(0x2f5d46, 0.7),
  chimney: mat(0x7c4a3a),
  brick: mat(0xa9573f),
  stoneW: mat(0xcfc6b8),
  clock: mat(0xfff6dc, 0.5, 0.35),
  hand: mat(0x2a2522),
  pine: mat(0x2f6b43),
  trunk: mat(0x6a4529),
  wood: mat(0x9a6a40),
  red: mat(0xd23b34, 0.6),
  white: mat(0xf7f3ea, 0.7),
  wreath: mat(0x2f7a3c),
  door: mat(0x6b3f22),
  window: mat(0xffd27a, 0.6, 1.6),
  post: mat(0x2f3338, 0.5),
  bulb: mat(0xfff0b8, 0.4, 3),
};
const WALLS = [0xc8714a, 0xe3c48f, 0x9c5a3c, 0xd9a066, 0xb8b0a0, 0xa14b3b];

export class Plaza {
  readonly group = new THREE.Group();
  private art: THREE.InstancedMesh;
  private mud: THREE.InstancedMesh;
  private dirt: THREE.InstancedBufferAttribute;
  private c = new THREE.Color();

  constructor(scene: THREE.Scene, mudTex: THREE.Texture | null) {
    const g = this.group;
    g.position.copy(PLAZA_CENTER);
    const n = PLAZA_N * PLAZA_N;
    const tile = new RoundedBoxGeometry(TILE * 0.9, TOP + 0.04, TILE * 0.9, 1, 0.04).translate(0, TOP / 2 - 0.02, 0);
    // Rounded and a little narrower than the grid, so dark grout lines show between tiles.
    // A slab of mud a little narrower than the grid, so dark grout lines show between tiles.
    const crust = new RoundedBoxGeometry(TILE * 0.93, CRUST + 0.05, TILE * 0.93, 3, 0.03).translate(0, TOP + CRUST / 2 - 0.03, 0); // top stays under TILE_TOP, or it hides the close-up wash
    this.dirt = new THREE.InstancedBufferAttribute(new Float32Array(n).fill(1), 1); // caked solid until washed
    crust.setAttribute('dirt', this.dirt);
    void mudTex; // shortcut: the photo texture shrank to noise at tile size; mud is shaded procedurally below
    // Mud, not bread: a lumpy surface from bumped normals, matte where dry, glossy dark puddles where wet.
    const mudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
    mudMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float dirt;\nvarying float vDirt;\nvarying vec2 vWp;\nvarying float vUp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDirt = dirt;\nvUp = normal.y;\nvWp = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying float vDirt;
varying vec2 vWp;
varying float vUp;
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
float lumps(vec2 p) { return 0.6 * vn(p * 9.0) + 0.3 * vn(p * 23.0) + 0.1 * vn(p * 61.0); }
float wetAt(vec2 p) { return smoothstep(0.6, 0.72, vn(p * 4.0 + 3.0)); }`
        )
        .replace('void main() {', 'void main() {\n  if (0.65 * vn(vWp * 18.0) + 0.35 * vn(vWp * 47.0) > vDirt * 1.02) discard; // the jet eats the crust in blotches')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  float wet = wetAt(vWp);
  diffuseColor.rgb *= (0.7 + 0.45 * lumps(vWp)) * (1.0 - 0.35 * wet);`
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.5, wet);')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
  {
    float e = 0.01, h0 = lumps(vWp);
    vec2 g = vec2(lumps(vWp + vec2(e, 0.0)) - h0, lumps(vWp + vec2(0.0, e)) - h0) / e;
    vec3 nw = normalize(vec3(-g.x * 0.035, 1.0, -g.y * 0.035));
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(nw, 0.0)).xyz), smoothstep(0.6, 0.95, vUp) * (1.0 - wet)));
  }`
        );
    };
    const artMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.25, clearcoat: 0.7, clearcoatRoughness: 0.15 });
    this.art = new THREE.InstancedMesh(tile, artMat, n);
    this.mud = new THREE.InstancedMesh(crust, mudMat, n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      m.makeTranslation(((i % PLAZA_N) + 0.5) * TILE - SIZE / 2, 0.06, (Math.floor(i / PLAZA_N) + 0.5) * TILE - SIZE / 2);
      this.art.setMatrixAt(i, m);
      this.mud.setMatrixAt(i, m);
      this.art.setColorAt(i, this.c.set(0xd6c2a0));
      // Mud varies tile to tile so the grid doesn't read as one flat brown sheet.
      const k = ((i * 7919) % 23) / 22;
      this.mud.setColorAt(i, this.c.setHSL(0.07 + 0.02 * k, 0.36, 0.08 + 0.04 * k));
    }
    for (const im of [this.art, this.mud]) {
      im.receiveShadow = true;
      im.frustumCulled = false; // bounds would cover the whole square anyway
      g.add(im);
    }
    void this.loadMural();

    const add = (o: THREE.Object3D) => (g.add(o), o);
    add(new THREE.Mesh(new THREE.BoxGeometry(SIZE + 0.1, 0.06, SIZE + 0.1), M.grout)).position.y = 0.03;
    add(new THREE.Mesh(new THREE.BoxGeometry(SIZE + 1.6, 0.05, SIZE + 1.6), M.stone)).position.y = 0.02;
    const snow = add(new THREE.Mesh(new THREE.CircleGeometry(60, 48), M.snow));
    snow.rotation.x = -Math.PI / 2;
    snow.position.y = 0.012;
    snow.receiveShadow = true;

    // Houses on three sides, facing the square; the near side stays open for the camera.
    const R = SIZE / 2 + 4.5;
    let h = 0;
    for (const [side, rot] of [
      [0, 0],
      [1, Math.PI / 2],
      [2, -Math.PI / 2],
    ] as const) {
      for (let k = -2; k <= 2; k++) {
        const along = k * 5.2 + ((h * 37) % 5) * 0.2;
        const x = side === 0 ? along : side === 1 ? R : -R;
        const z = side === 0 ? R : along;
        if (side === 0 && k === 0) {
          g.add(clockTower(x, z + 0.6));
          continue;
        }
        g.add(house(x, z, rot, 4 + (h % 3) * 0.5, 3.4 + ((h * 5) % 3) * 0.9, WALLS[h % WALLS.length]!));
        h++;
      }
    }
    // A second, taller row behind, so the skyline is a town and not one strip of houses.
    for (let k = -3; k <= 3; k++) {
      const along = k * 5.6 + 2.6;
      g.add(house(along, R + 6.5, 0, 4.4, 6 + ((k * 7 + 9) % 3) * 1.2, WALLS[(k + 9) % WALLS.length]!));
      g.add(house(R + 6, along, Math.PI / 2, 4.4, 5.4 + ((k * 5 + 9) % 3), WALLS[(k + 4) % WALLS.length]!));
      g.add(house(-R - 6, along, -Math.PI / 2, 4.4, 5.4 + ((k * 3 + 9) % 3), WALLS[(k + 2) % WALLS.length]!));
    }
    // Snowy hills on the horizon and a sunset sky dome (unlit, no fog) around it all.
    for (let k = 0; k < 9; k++) {
      const a = (k / 8) * Math.PI * 1.2 - Math.PI * 0.1;
      const hill = add(new THREE.Mesh(new THREE.SphereGeometry(14 + (k % 3) * 4, 20, 10), M.snow));
      hill.position.set(Math.cos(a) * 48, -6 - (k % 2) * 3, Math.sin(a) * 48);
      hill.scale.y = 0.7;
    }
    const sky = new THREE.SphereGeometry(110, 24, 16);
    const pos = sky.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    const lo = new THREE.Color(0xffc08f), mid = new THREE.Color(0xf3a3a8), hi = new THREE.Color(0x5f75b8), c = new THREE.Color();
    for (let v = 0; v < pos.count; v++) {
      const t = Math.max(0, pos.getY(v) / 110);
      (t < 0.25 ? c.lerpColors(lo, mid, t / 0.25) : c.lerpColors(mid, hi, Math.min(1, (t - 0.25) / 0.5))).toArray(col, v * 3);
    }
    sky.setAttribute('color', new THREE.BufferAttribute(col, 3));
    add(new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));

    decorate(g, SIZE / 2);
    // Lamp posts at the corners.
    for (const [x, z] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const p = new THREE.Group();
      p.position.set((x * (SIZE + 1)) / 2, 0, (z * (SIZE + 1)) / 2);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.2, 8), M.post);
      pole.position.y = 1.6;
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), M.bulb);
      lamp.position.y = 3.3;
      p.add(pole, lamp);
      g.add(p);
    }
    bake(g, [this.art, this.mud]);
    scene.add(g);
  }

  // Christmas props from the job models, blown up to town size. Optional: the square works without them.
  async dress(load: (m: string) => Promise<GLTF>) {
    const put = async (model: string, scale: number, x: number, z: number, ry = 0) => {
      try {
        const o = (await load(model)).scene;
        o.scale.setScalar(scale);
        o.position.set(x, 0, z);
        o.rotation.y = ry;
        o.traverse((m) => {
          if (!(m instanceof THREE.Mesh)) return;
          m.castShadow = m.receiveShadow = true;
          for (const x of [m.material].flat()) x.vertexColors = false; // COLOR_0 is the job's dirt mask, not paint
        });
        const b = new THREE.Box3().setFromObject(o);
        o.position.y -= b.min.y - this.group.position.y; // stand on the ground
        this.group.add(o);
      } catch {
        /* a prop that fails to load just isn't there */
      }
    };
    const e = SIZE / 2 + 1.6;
    await Promise.all([
      put('obj_xmas_tree', 24, e - 1, e + 0.4),
      put('obj_snowman', 8, -e + 0.6, e - 0.2, 0.6),
      put('obj_gift_box', 4, e - 3, e + 1.6, 0.4),
      put('obj_gift_box', 3, e + 0.8, e - 2.2, 1.2),
      put('obj_lantern', 5, -e + 0.2, -e + 0.6),
    ]);
  }

  // The hidden picture. Image row 0 is the far side; the camera looks down +z, so +x is screen-left.
  private async loadMural() {
    try {
      const img = await new THREE.ImageLoader().loadAsync('/plaza/mural.png');
      const cv = document.createElement('canvas');
      cv.width = cv.height = PLAZA_N;
      const ctx = cv.getContext('2d')!;
      ctx.drawImage(img, 0, 0, PLAZA_N, PLAZA_N);
      const px = ctx.getImageData(0, 0, PLAZA_N, PLAZA_N).data;
      for (let i = 0; i < PLAZA_N * PLAZA_N; i++) {
        const o = ((PLAZA_N - 1 - Math.floor(i / PLAZA_N)) * PLAZA_N + (PLAZA_N - 1 - (i % PLAZA_N))) * 4;
        this.art.setColorAt(i, this.c.setRGB(px[o]! / 255, px[o + 1]! / 255, px[o + 2]! / 255, THREE.SRGBColorSpace));
      }
      this.art.instanceColor!.needsUpdate = true;
    } catch {
      /* no picture: clean tiles stay plain stone */
    }
  }

  // Server state in; tiles you're midway through keep their partial crust.
  // The tile being washed up close: its crust is hidden so the wash sits right on the tile.
  private held = -1;
  hold(i: number, clean = false) {
    const d = this.dirt.array as Float32Array;
    if (this.held >= 0 && i < 0) d[this.held] = clean ? 0 : 1; // left without finishing: the mud comes back
    if (i >= 0) d[i] = 0;
    this.held = i;
    this.dirt.needsUpdate = true;
  }

  sync(tiles: string) {
    const d = this.dirt.array as Float32Array;
    for (let i = 0; i < d.length; i++) if (i !== this.held) d[i] = isClean(tiles, i) ? 0 : d[i]! > 0 ? d[i]! : 1;
    this.dirt.needsUpdate = true;
  }

  // Blast a tile: returns its dirt left (0 = clean).
  scrub(i: number, amount: number) {
    const d = this.dirt.array as Float32Array;
    d[i] = Math.max(0, d[i]! - amount);
    this.dirt.needsUpdate = true;
    return d[i]!;
  }

  // Put the crust back (a wash the server refused).
  muddy(i: number) {
    (this.dirt.array as Float32Array)[i] = 1;
    this.dirt.needsUpdate = true;
  }

  // The mural color under tile i (linear), the paint for its close-up wash.
  colorOf(i: number) {
    return this.art.getColorAt(i, new THREE.Color());
  }

  // The tile under a ray, or -1.
  tileAt(r: THREE.Ray): number {
    const p = r.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -(TOP + 0.06)), new THREE.Vector3());
    if (!p) return -1;
    const x = Math.floor((p.x - PLAZA_CENTER.x + SIZE / 2) / TILE);
    const z = Math.floor((p.z - PLAZA_CENTER.z + SIZE / 2) / TILE);
    return x >= 0 && x < PLAZA_N && z >= 0 && z < PLAZA_N ? z * PLAZA_N + x : -1;
  }

  // World position of a tile's top.
  top(i: number): THREE.Vector3 {
    return new THREE.Vector3(((i % PLAZA_N) + 0.5) * TILE - SIZE / 2, TOP + 0.06, (Math.floor(i / PLAZA_N) + 0.5) * TILE - SIZE / 2).add(PLAZA_CENTER);
  }
}

// A snowy townhouse: walls, a white gable roof (a three-sided cylinder), lit windows, a door.
function house(x: number, z: number, ry: number, w: number, h: number, wall: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const d = 3.6;
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(wall));
  body.position.y = h / 2;
  const r = 2.25; // equilateral gable: bottom face covers the depth, a corner points up
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w + 0.4, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), M.roof);
  roof.scale.y = 0.6;
  roof.position.y = h + r * 0.5 * 0.6;
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.5, 0.08), M.door);
  door.position.set(0, 0.75, -d / 2 - 0.02);
  // Snow-capped chimney, a cream band under the eaves, a wreath and a step at the door.
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.4, 0.5), M.chimney);
  chimney.position.set(w * 0.28, h + 0.9, 0.6);
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.62), M.snow);
  cap.position.set(w * 0.28, h + 1.62, 0.6);
  const eave = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.2, d + 0.2), M.trim);
  eave.position.y = h - 0.05;
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 6, 14), M.wreath);
  wreath.position.set(0, 1.15, -d / 2 - 0.08);
  const step = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.5), M.trim);
  step.position.set(0, 0.08, -d / 2 - 0.25);
  g.add(body, roof, door, chimney, cap, eave, wreath, step);
  for (let f = 0; f < Math.floor(h / 1.6); f++)
    for (const s of [-1, 1]) {
      const x = s * w * 0.28;
      if (!f && Math.abs(x) <= 0.7) continue;
      const y = 1.1 + f * 1.5 + (f ? 0.4 : 0);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.06), M.window);
      win.position.set(x, y, -d / 2 - 0.02);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.86, 0.04), M.trim);
      frame.position.set(x, y, -d / 2 - 0.005);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.2), M.snow);
      sill.position.set(x, y - 0.44, -d / 2 - 0.08);
      g.add(win, frame, sill);
      for (const k of [-1, 1]) {
        const sh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.8, 0.04), M.shutter);
        sh.position.set(x + k * 0.5, y, -d / 2 - 0.02);
        g.add(sh);
      }
    }
  body.castShadow = roof.castShadow = chimney.castShadow = true;
  return g;
}

// A clock tower behind the middle of the far side: tall enough to read over the houses.
function clockTower(x: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(3.4, 10, 3.4), M.brick);
  shaft.position.y = 5;
  const band = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.4, 3.7), M.stoneW);
  band.position.y = 7.6;
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.3, 3.7), M.stoneW);
  top.position.y = 10.1;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 3.6, 4), M.roof);
  roof.position.y = 12;
  roof.rotation.y = Math.PI / 4;
  const face = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.12, 32), M.clock);
  face.rotation.x = Math.PI / 2;
  face.position.set(0, 8.9, -1.76);
  const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.65, 0.06), M.hand);
  h1.position.set(0, 9.15, -1.85);
  const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.06), M.hand);
  h2.position.set(0.22, 8.9, -1.85);
  const door = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2, 0.1), M.door);
  door.position.set(0, 1, -1.72);
  const wreath = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.16, 8, 20), M.wreath);
  wreath.position.set(0, 3, -1.78);
  for (const m of [shaft, roof]) m.castShadow = true;
  g.add(shaft, band, top, roof, face, h1, h2, door, wreath);
  for (const s of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.06), M.window);
    w.position.set(s * 0.9, 5, -1.73);
    g.add(w);
  }
  return g;
}

// A snowy pine: three stacked cones, each with a white cap.
function pine(x: number, z: number, s: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(s);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.8, 6), M.trunk);
  trunk.position.y = 0.4;
  g.add(trunk);
  for (let k = 0; k < 3; k++) {
    const r = 1.3 - k * 0.32;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, 1.5, 9), M.pine);
    cone.position.y = 1.2 + k * 0.85;
    cone.castShadow = true;
    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 0.55, 0.6, 9), M.snow);
    cap.position.y = 1.7 + k * 0.85;
    g.add(cone, cap);
  }
  return g;
}

// A market stall: a counter, posts and a red-and-white striped awning.
function stall(x: number, z: number, ry: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1, 1), M.wood);
  counter.position.y = 0.5;
  g.add(counter);
  for (const sx of [-1.2, 1.2])
    for (const sz of [-0.45, 0.45]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.1), M.wood);
      post.position.set(sx, 1.15, sz);
      g.add(post);
    }
  for (let k = 0; k < 6; k++) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 1.5), k % 2 ? M.white : M.red);
    stripe.position.set(-1.15 + k * 0.46, 2.4, -0.15);
    stripe.rotation.x = -0.25;
    g.add(stripe);
  }
  for (let k = 0; k < 4; k++) {
    const goods = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.4), [M.red, M.white, M.wreath, M.clock][k]!);
    goods.position.set(-0.9 + k * 0.6, 1.15, 0);
    g.add(goods);
  }
  return g;
}

function bench(x: number, z: number, ry: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.5), M.wood);
  seat.position.y = 0.45;
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 0.06), M.wood);
  back.position.set(0, 0.75, 0.24);
  const snow = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.05, 0.44), M.snow);
  snow.position.y = 0.51;
  g.add(seat, back, snow);
  for (const s of [-0.75, 0.75]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.45, 0.45), M.post);
    leg.position.set(s, 0.22, 0);
    g.add(leg);
  }
  return g;
}

// Around the square: pines, stalls, benches, and strings of colored bulbs that sag
// between the corners over the far and side edges.
function decorate(g: THREE.Group, e: number) {
  for (const [x, z, s] of [
    [e + 2.5, e + 2.5, 1.4],
    [-e - 2.5, e + 2.5, 1.5],
    [e + 3.5, -e + 2, 1.2],
    [-e - 3.5, -e + 2, 1.3],
    [e + 2.2, -e - 2.5, 1.1],
    [-e - 2.2, -e - 2.5, 1.2],
    [8, e + 7.5, 1.8],
    [-9, e + 7.5, 1.7],
  ] as const)
    g.add(pine(x, z, s));
  g.add(stall(e + 1.6, -4, -Math.PI / 2), stall(-e - 1.6, 4, Math.PI / 2));
  g.add(bench(e + 1.3, 5, -Math.PI / 2), bench(-e - 1.3, -5, Math.PI / 2), bench(-5, e + 1.3, 0), bench(5, e + 1.3, 0));
  const colors = [0xff5a4f, 0xffd24a, 0x5aa8ff, 0x6fe08a, 0xff8fd0];
  const pts: THREE.Vector3[] = [];
  const run = (a: THREE.Vector3, b: THREE.Vector3) => {
    const n = Math.round(a.distanceTo(b) / 0.7);
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      pts.push(a.clone().lerp(b, t).setY(THREE.MathUtils.lerp(a.y, b.y, t) - Math.sin(t * Math.PI) * 1.1));
    }
  };
  const c = (x: number, z: number) => new THREE.Vector3(x * (e + 0.5), 3.4, z * (e + 0.5));
  run(c(-1, 1), c(1, 1));
  run(c(1, 1), c(1, -1));
  run(c(-1, -1), c(-1, 1));
  const bulb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), pts.length);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  pts.forEach((p, k) => {
    bulb.setMatrixAt(k, m.makeTranslation(p.x, p.y, p.z));
    bulb.setColorAt(k, col.set(colors[k % colors.length]!));
  });
  g.add(bulb);
}

// The town is ~1,000 little static meshes: merge them into one mesh per material so a phone
// draws a few dozen batches instead. Instanced meshes (tiles, bulbs) are left as they are.
function bake(g: THREE.Group, keep: THREE.Object3D[]) {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const drop: THREE.Mesh[] = [];
  g.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o instanceof THREE.InstancedMesh || keep.includes(o) || Array.isArray(o.material)) return;
    const geo = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()).applyMatrix4(inv.clone().multiply(o.matrixWorld));
    for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
    if (o.material.vertexColors) return; // the sky keeps its own colours
    by.set(o.material, [...(by.get(o.material) ?? []), geo]);
    drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  for (const [m, geos] of by) {
    const merged = new THREE.Mesh(mergeGeometries(geos)!, m);
    merged.castShadow = merged.receiveShadow = true;
    g.add(merged);
  }
}

// Town Square scene (shared/plaza.ts rules): a muddy tiled plaza out past the back of the
// bay, ringed by snowy houses and Christmas props. Tiles are two instanced meshes, mud and
// washed paint; a tile moves from one to the other by scaling its slot to zero.
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { PAINTS, PLAZA_N, tileAt } from '../shared/plaza';

export const PLAZA_CENTER = new THREE.Vector3(0, 0, 60);
const TILE = 0.5;
const SIZE = PLAZA_N * TILE;
const TOP = 0.08; // tile top above the ground

const mat = (c: number, r = 0.85, e = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, emissive: e ? c : 0, emissiveIntensity: e });
const M = {
  snow: mat(0xeef3f8, 0.95),
  stone: mat(0x6d6a66, 0.9),
  grout: mat(0x3a3029, 1),
  roof: mat(0xf6f8fb, 0.8),
  door: mat(0x6b3f22),
  window: mat(0xffd27a, 0.6, 1.6),
  post: mat(0x2f3338, 0.5),
  bulb: mat(0xfff0b8, 0.4, 3),
};
const WALLS = [0xc8714a, 0xe3c48f, 0x9c5a3c, 0xd9a066, 0xb8b0a0, 0xa14b3b];

export class Plaza {
  readonly group = new THREE.Group();
  private mud: THREE.InstancedMesh;
  private clean: THREE.InstancedMesh;
  private sel: THREE.LineSegments;
  private tiles = '';
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(scene: THREE.Scene, mudTex: THREE.Texture | null) {
    const g = this.group;
    g.position.copy(PLAZA_CENTER);
    const n = PLAZA_N * PLAZA_N;
    const box = new THREE.BoxGeometry(TILE * 0.92, TOP, TILE * 0.92).translate(0, TOP / 2, 0);
    const mudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, map: mudTex });
    const cleanMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    this.mud = new THREE.InstancedMesh(box, mudMat, n);
    this.clean = new THREE.InstancedMesh(box, cleanMat, n);
    for (const im of [this.mud, this.clean]) {
      im.receiveShadow = true;
      im.frustumCulled = false; // bounds would cover the whole square anyway
      g.add(im);
    }
    // Mud varies tile to tile so the grid doesn't read as one flat brown sheet.
    for (let i = 0; i < n; i++) {
      const k = 0.8 + ((i * 7919) % 23) / 70;
      this.mud.setColorAt(i, this.c.setRGB(1.7 * k, 1.35 * k, 1.0 * k));
      this.clean.setColorAt(i, this.c.set(PAINTS[0]));
    }
    this.sync('');

    const add = (o: THREE.Object3D) => (g.add(o), o);
    add(new THREE.Mesh(new THREE.BoxGeometry(SIZE + 0.1, 0.06, SIZE + 0.1), M.grout)).position.y = 0.03;
    add(new THREE.Mesh(new THREE.BoxGeometry(SIZE + 1.6, 0.05, SIZE + 1.6), M.stone)).position.y = 0.02;
    const snow = add(new THREE.Mesh(new THREE.CircleGeometry(60, 48), M.snow));
    snow.rotation.x = -Math.PI / 2;
    snow.position.y = 0.012;
    snow.receiveShadow = true;

    // The tile you picked: a bright outline that breathes.
    this.sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(TILE, TOP * 1.6, TILE)), new THREE.LineBasicMaterial({ color: 0xffffff }));
    this.sel.visible = false;
    g.add(this.sel);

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
        g.add(house(x, z, rot, 4 + (h % 3) * 0.5, 3.4 + ((h * 5) % 3) * 0.9, WALLS[h % WALLS.length]!));
        h++;
      }
    }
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

  sync(tiles: string) {
    this.tiles = tiles;
    for (let i = 0; i < PLAZA_N * PLAZA_N; i++) this.place(i, tileAt(tiles, i));
    this.mud.instanceMatrix.needsUpdate = this.clean.instanceMatrix.needsUpdate = true;
    if (this.clean.instanceColor) this.clean.instanceColor.needsUpdate = true;
  }

  paint(i: number, c: number) {
    this.tiles = this.tiles.padEnd(PLAZA_N * PLAZA_N, '0');
    this.tiles = this.tiles.slice(0, i) + String(c + 1) + this.tiles.slice(i + 1);
    this.place(i, c);
    this.mud.instanceMatrix.needsUpdate = this.clean.instanceMatrix.needsUpdate = true;
    if (this.clean.instanceColor) this.clean.instanceColor.needsUpdate = true;
  }

  private place(i: number, c: number) {
    const x = ((i % PLAZA_N) + 0.5) * TILE - SIZE / 2;
    const z = (Math.floor(i / PLAZA_N) + 0.5) * TILE - SIZE / 2;
    const on = this.m.makeTranslation(x, 0.06, z);
    const off = new THREE.Matrix4().makeScale(0, 0, 0);
    this.mud.setMatrixAt(i, c < 0 ? on : off);
    this.clean.setMatrixAt(i, c < 0 ? off : on);
    if (c >= 0) this.clean.setColorAt(i, this.c.set(PAINTS[c]!));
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

  select(i: number) {
    this.sel.visible = i >= 0;
    if (i >= 0) this.sel.position.copy(this.top(i)).sub(PLAZA_CENTER).setY(0.1);
  }

  update(t: number) {
    if (this.sel.visible) this.sel.scale.setScalar(1 + Math.sin(t * 6) * 0.06);
  }

  washed() {
    let n = 0;
    for (let i = 0; i < PLAZA_N * PLAZA_N; i++) if (tileAt(this.tiles, i) >= 0) n++;
    return n;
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
  g.add(body, roof, door);
  for (let f = 0; f < Math.floor(h / 1.6); f++)
    for (const s of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.06), M.window);
      win.position.set(s * w * 0.28, 1.1 + f * 1.5 + (f ? 0.4 : 0), -d / 2 - 0.02);
      if (f || Math.abs(s * w * 0.28) > 0.7) g.add(win);
    }
  body.castShadow = roof.castShadow = true;
  return g;
}

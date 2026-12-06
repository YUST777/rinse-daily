// The garden beside the wash bay, drawn from the shared garden state (shared/garden.ts):
// a raised bed with four soil plots (dark while watered today), a plant per plot built
// from primitives for its seed and stage, and a pot on the bay wall for every flower
// you've harvested. Plants pop when they grow and sway with the trees.
import * as THREE from 'three';
import { RIPE, type Garden, type SeedKind } from '../shared/garden';

export const BED_CENTER = new THREE.Vector3(9.2, -0.04, 0.4); // sunk a hair so the frame sits in the ground, no seam
const PLOT_OFFSETS = [
  [-0.62, -0.62],
  [0.62, -0.62],
  [-0.62, 0.62],
  [0.62, 0.62],
] as const;
const SOIL_TOP = 0.2;
// Pots along the back wall of the bay, filled in order as flowers come home.
const POT_SPOTS = Array.from({ length: 10 }, (_, i) => new THREE.Vector3(-5.4 + i * 1.2, 0, 4.55));

const mat = (c: number, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
const M = {
  wood: mat(0x8a5a35),
  soil: mat(0x6b4a2f, 1),
  wet: mat(0x3b2716, 0.55),
  stem: mat(0x4f8f2f),
  leaf: mat(0x5fae3a),
  yellow: mat(0xffc93c, 0.7),
  disk: mat(0x5a3416),
  red: mat(0xe0453a, 0.5),
  green: mat(0x7cc24a),
  pot: mat(0xc8673f, 0.9),
  husk: mat(0x2e2a26, 0.6), // sunflower seed
  stripe: mat(0xe9e2d0, 0.6),
  bulb: mat(0xc99a62, 0.7), // tulip bulb
  pale: mat(0xead9a2, 0.5), // tomato seed
};

// A seed you can hold over the bed while dragging it to a plot (oversized so it reads).
function seedMesh(seed: SeedKind): THREE.Group {
  const g = new THREE.Group();
  g.scale.setScalar(2.2); // big enough to read from the garden camera
  if (seed === 'sunflower') {
    g.add(part(sphere, M.husk, [0, 0, 0], [0.05, 0.1, 0.03]));
    g.add(part(sphere, M.stripe, [0, 0, 0.012], [0.012, 0.085, 0.022]));
  } else if (seed === 'tulip') {
    g.add(part(sphere, M.bulb, [0, 0, 0], [0.075, 0.07, 0.075]));
    g.add(part(cylinder, M.bulb, [0, 0.08, 0], [0.02, 0.06, 0.02]));
    g.add(part(cylinder, M.leaf, [0, 0.13, 0], [0.012, 0.05, 0.012]));
  } else {
    g.add(part(sphere, M.pale, [0, 0, 0], [0.07, 0.025, 0.055]));
  }
  return g;
}

const sphere = new THREE.SphereGeometry(1, 14, 10);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 10);
function part(geo: THREE.BufferGeometry, m: THREE.Material, pos: [number, number, number], scale: [number, number, number], rot: [number, number, number] = [0, 0, 0]) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(...pos);
  o.scale.set(...scale);
  o.rotation.set(...rot);
  o.castShadow = true;
  return o;
}

// One plant at a growth stage (0 seed mound, 1 sprout, 2 young, RIPE in bloom / fruit).
export function plantMesh(seed: SeedKind, stage: number): THREE.Group {
  const g = new THREE.Group();
  if (stage <= 0) {
    g.add(part(sphere, M.soil, [0, 0, 0], [0.12, 0.05, 0.12]));
    g.add(part(sphere, M.leaf, [0, 0.05, 0], [0.012, 0.02, 0.012]));
    return g;
  }
  const h = stage === 1 ? 0.12 : { sunflower: 0.75, tulip: 0.32, tomato: 0.34 }[seed] * (stage >= RIPE ? 1 : 0.6);
  g.add(part(cylinder, M.stem, [0, h / 2, 0], [0.012, h, 0.012]));
  const leaves = stage === 1 ? 2 : 4;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2;
    const y = stage === 1 ? h : h * (0.25 + 0.2 * (i % 2));
    g.add(part(sphere, M.leaf, [Math.cos(a) * 0.05, y, Math.sin(a) * 0.05], [0.06, 0.008, 0.028], [0, -a, 0.35]));
  }
  if (stage === 1) return g;
  if (stage < RIPE) {
    if (seed === 'tomato') for (let i = 0; i < 3; i++) g.add(part(sphere, M.green, [Math.cos(i * 2.1) * 0.07, h * 0.8, Math.sin(i * 2.1) * 0.07], [0.022, 0.022, 0.022]));
    else g.add(part(sphere, M.green, [0, h + 0.02, 0], [0.03, 0.045, 0.03]));
    return g;
  }
  if (seed === 'sunflower') {
    const head = new THREE.Group();
    head.position.set(0, h, 0.02);
    head.rotation.x = 0.35; // nods toward the bay
    head.add(part(cylinder, M.disk, [0, 0, 0], [0.085, 0.03, 0.085], [Math.PI / 2, 0, 0]));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      head.add(part(sphere, M.yellow, [Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0], [0.05, 0.018, 0.008], [0, 0, a]));
    }
    g.add(head);
  } else if (seed === 'tulip') {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      g.add(part(sphere, M.red, [Math.cos(a) * 0.018, h + 0.05, Math.sin(a) * 0.018], [0.035, 0.07, 0.03], [Math.sin(a) * 0.25, a, Math.cos(a) * 0.25]));
    }
  } else {
    for (let i = 0; i < 3; i++) g.add(part(sphere, M.leaf, [Math.cos(i * 2.1) * 0.08, h * 0.7, Math.sin(i * 2.1) * 0.08], [0.12, 0.1, 0.12]));
    for (let i = 0; i < 6; i++) g.add(part(sphere, M.red, [Math.cos(i * 1.05) * 0.15, h * 0.55 + (i % 2) * 0.1, Math.sin(i * 1.05) * 0.15], [0.04, 0.04, 0.04]));
  }
  return g;
}

export class GardenBed {
  readonly group = new THREE.Group();
  private soils: THREE.Mesh[] = [];
  private plants: (THREE.Group | null)[] = [null, null, null, null];
  private shown: string[] = ['', '', '', ''];
  private pots = new THREE.Group();
  private potCount = -1;
  private pops: { o: THREE.Object3D; t: number }[] = [];
  private held: THREE.Group | null = null; // the 3D seed while dragging over the bed
  private heldKind: SeedKind | null = null;
  private dropT = -1; // >= 0 while the held seed falls into the soil
  // Drop target while dragging a seed: a glowing square on the plot (green = free, red = taken).
  private marker = new THREE.Mesh(
    new THREE.PlaneGeometry(1.12, 1.12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x7dffb0, transparent: true, opacity: 0.45, depthWrite: false })
  );

  constructor(scene: THREE.Scene) {
    this.group.position.copy(BED_CENTER);
    // Raised timber frame round a 2.6 m square of soil, split into four plots.
    for (const [x, z, w, d] of [
      [0, -1.3, 2.7, 0.1],
      [0, 1.3, 2.7, 0.1],
      [-1.3, 0, 0.1, 2.7],
      [1.3, 0, 0.1, 2.7],
      [0, 0, 2.6, 0.06],
      [0, 0, 0.06, 2.6],
    ] as const) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.26, d), M.wood);
      b.position.set(x, 0.13, z);
      b.castShadow = b.receiveShadow = true;
      this.group.add(b);
    }
    PLOT_OFFSETS.forEach(([x, z], i) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(1.16, SOIL_TOP, 1.16), M.soil);
      s.position.set(x, SOIL_TOP / 2, z);
      s.receiveShadow = true;
      s.userData.plot = i;
      this.soils.push(s);
      this.group.add(s);
    });
    this.marker.visible = false;
    this.group.add(this.marker);
    scene.add(this.group, this.pots);
  }

  // While dragging: the 3D seed floats over plot i (-1 hides it, back to the 2D icon).
  carry(seed: SeedKind | null, i: number) {
    if (this.dropT >= 0) return;
    if (seed !== this.heldKind) {
      if (this.held) this.group.remove(this.held);
      this.held = seed ? seedMesh(seed) : null;
      this.heldKind = seed;
      if (this.held) this.group.add(this.held);
    }
    if (!this.held) return;
    this.held.visible = i >= 0;
    if (i < 0) return;
    const [x, z] = PLOT_OFFSETS[i]!;
    this.held.position.x = x;
    this.held.position.z = z;
  }
  // Let go: the seed drops into the soil, then disappears (the plant pops up in its place).
  drop() {
    if (this.held?.visible) this.dropT = 0;
    else this.carry(null, -1);
  }

  // Show the drop square on plot i (-1 hides it).
  hover(i: number, free: boolean) {
    this.marker.visible = i >= 0;
    if (i < 0) return;
    const [x, z] = PLOT_OFFSETS[i]!;
    this.marker.position.set(x, SOIL_TOP + 0.012, z);
    (this.marker.material as THREE.MeshBasicMaterial).color.set(free ? 0x7dffb0 : 0xff5a4e);
  }

  // Top of a plot's soil in world space (where the watering jet lands).
  plotTop(i: number) {
    const [x, z] = PLOT_OFFSETS[i]!;
    return new THREE.Vector3(x, SOIL_TOP, z).add(BED_CENTER);
  }

  // Which plot a ray hits (soil or the plant on it), or -1.
  plotAt(ray: THREE.Ray) {
    const rc = new THREE.Raycaster(ray.origin, ray.direction, 0, 40);
    const targets = [...this.soils, ...this.plants.filter((p): p is THREE.Group => !!p)];
    const hit = rc.intersectObjects(targets, true)[0];
    if (!hit) return -1;
    let o: THREE.Object3D | null = hit.object;
    while (o && o.userData.plot === undefined) o = o.parent;
    return o ? (o.userData.plot as number) : -1;
  }

  // Wet look while you water (0..1), before the server confirms.
  soak(i: number, k: number) {
    const s = this.soils[i]!;
    s.material = k > 0.5 ? M.wet : M.soil;
  }

  sync(g: Garden, today: string, popPlot = -1) {
    g.plots.forEach((p, i) => {
      this.soils[i]!.material = p.seed && p.watered === today ? M.wet : M.soil;
      const key = p.seed ? `${p.seed}:${p.stage}` : '';
      if (key === this.shown[i]) return;
      this.shown[i] = key;
      if (this.plants[i]) this.group.remove(this.plants[i]!);
      this.plants[i] = null;
      if (!p.seed) return;
      const plant = plantMesh(p.seed, p.stage);
      const [x, z] = PLOT_OFFSETS[i]!;
      plant.position.set(x, SOIL_TOP, z);
      plant.userData.plot = i;
      this.plants[i] = plant;
      this.group.add(plant);
      if (i === popPlot) this.pops.push({ o: plant, t: 0 });
    });
    if (g.flowers.length !== this.potCount) {
      this.potCount = g.flowers.length;
      this.pots.clear();
      g.flowers.slice(-POT_SPOTS.length).forEach((seed, i) => {
        const pot = new THREE.Group();
        pot.position.copy(POT_SPOTS[i]!);
        pot.add(part(cylinder, M.pot, [0, 0.12, 0], [0.16, 0.24, 0.16]));
        const flower = plantMesh(seed, RIPE);
        flower.position.y = 0.24;
        flower.scale.setScalar(0.8);
        pot.add(flower);
        this.pots.add(pot);
      });
    }
  }

  update(dt: number, t: number) {
    this.pops = this.pops.filter((p) => {
      p.t += dt;
      const k = Math.min(1, p.t / 0.6);
      // Elastic pop: overshoot then settle.
      p.o.scale.setScalar(k >= 1 ? 1 : 1 - Math.cos(k * Math.PI * 3) * Math.exp(-k * 5) * 0.6);
      return k < 1;
    });
    this.plants.forEach((p, i) => p && (p.rotation.z = Math.sin(t * 1.3 + i) * 0.04));
    if (this.held && this.dropT < 0) {
      this.held.position.y = SOIL_TOP + 0.5 + Math.sin(t * 5) * 0.03; // hover and bob
      this.held.rotation.y += dt * 2.5;
    } else if (this.held) {
      this.dropT += dt;
      const k = Math.min(1, this.dropT / 0.22);
      this.held.position.y = SOIL_TOP + 0.5 * (1 - k * k) + 0.05; // falls, speeding up
      if (k >= 1) {
        this.dropT = -1;
        this.carry(null, -1);
      }
    }
  }
}

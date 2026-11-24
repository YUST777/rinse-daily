// Jet toys (WATER_PHYSICS §5): a beach ball, a duck, a bucket, two cones and a sponge
// the water can shove around. A tiny impulse sim: each toy is a few spheres on the
// y = 0 pad, with bounce, friction, spin from off-centre hits, and sleep once settled.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Ball = { c: THREE.Vector3; r: number };
type Spec = { geo: THREE.BufferGeometry; balls: Ball[]; mass: number; k: number; e: number; mu: number; roll: number; double?: boolean };
type Body = {
  mesh: THREE.Mesh;
  balls: Ball[];
  world: THREE.Vector3[]; // ball centres in world space, refreshed each tick
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  invM: number;
  invI: number; // scalar inertia: plenty for toys, and no tensor to rotate
  bound: number; // collision reach from the centre of mass
  reach: number; // mesh reach, for the ray pre-test
  rest: number; // centre height when sitting upright
  e: number;
  mu: number;
  roll: number; // spin damping while touching the ground (rolling resistance)
  asleep: boolean;
  still: number;
  grounded: boolean;
  bumpT: number;
  wetT: number; // time since the jet last pushed it
};

const TAU = Math.PI * 2;
const G = 9.8;
// The pad is 10 x 8 m; past these a spring herds toys back so they stay in shot.
const HX = 4.7;
const HZ = 3.7;
const HERD = 80;
const SLOP = 0.002; // allowed overlap, so resting contacts don't buzz
const MAX_V = 9;
const MAX_W = 30;
const UP = new THREE.Vector3(0, 1, 0);

// Scratch, so the sim allocates nothing per frame.
const RA = new THREE.Vector3();
const RB = new THREE.Vector3();
const VA = new THREE.Vector3();
const VB = new THREE.Vector3();
const J = new THREE.Vector3();
const T = new THREE.Vector3();
const C = new THREE.Vector3();
const D = new THREE.Vector3();
const P = new THREE.Vector3();
const N = new THREE.Vector3();
const Q = new THREE.Quaternion();
const SPH = new THREE.Sphere();

function paint(g: THREE.BufferGeometry, hex: number) {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

const ball = (x: number, y: number, z: number, r: number): Ball => ({ c: new THREE.Vector3(x, y, z), r });

// One merged, vertex-coloured mesh per toy: one draw call each.
function specs(low: boolean): Spec[] {
  const S = low ? 12 : 20;
  const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;

  const stripes = [0xff3b3b, 0xffffff, 0xffd23b, 0xffffff, 0x3b8bff, 0xffffff];
  const beach = merge([
    ...stripes.map((hex, i) => paint(new THREE.SphereGeometry(0.2, low ? 2 : 4, S - 4, (i * TAU) / 6, TAU / 6), hex)),
    paint(new THREE.SphereGeometry(0.04, 10, 6).scale(1, 0.4, 1).translate(0, 0.196, 0), 0xffffff),
    paint(new THREE.SphereGeometry(0.04, 10, 6).scale(1, 0.4, 1).translate(0, -0.196, 0), 0xffffff),
  ]);

  // Geometry sits 3 cm above the centre of mass, so the duck rights itself.
  const duck = merge([
    paint(new THREE.SphereGeometry(0.1, S, S - 6).scale(1.25, 0.8, 1).translate(0, 0.03, 0), 0xffd21f),
    paint(new THREE.SphereGeometry(0.065, S, S - 6).translate(0.07, 0.14, 0), 0xffd21f),
    paint(new THREE.SphereGeometry(0.03, 10, 6).scale(1.3, 0.45, 1.1).translate(0.135, 0.13, 0), 0xff8a1f),
    paint(new THREE.SphereGeometry(0.011, 6, 4).translate(0.112, 0.165, 0.03), 0x1a1a1a),
    paint(new THREE.SphereGeometry(0.011, 6, 4).translate(0.112, 0.165, -0.03), 0x1a1a1a),
    paint(new THREE.ConeGeometry(0.035, 0.07, 8).rotateZ(0.9).translate(-0.115, 0.07, 0), 0xffd21f),
    paint(new THREE.SphereGeometry(0.05, 10, 6).scale(1.2, 0.6, 0.4).translate(-0.01, 0.04, 0.095), 0xffc400),
    paint(new THREE.SphereGeometry(0.05, 10, 6).scale(1.2, 0.6, 0.4).translate(-0.01, 0.04, -0.095), 0xffc400),
  ]);

  const bucket = merge([
    paint(new THREE.CylinderGeometry(0.14, 0.11, 0.24, S, 1, true), 0xff7a1a),
    paint(new THREE.CylinderGeometry(0.11, 0.11, 0.012, S).translate(0, -0.114, 0), 0xff7a1a),
    paint(new THREE.TorusGeometry(0.14, 0.012, 6, S).rotateX(Math.PI / 2).translate(0, 0.12, 0), 0xff8f3a),
    paint(new THREE.TorusGeometry(0.135, 0.007, 4, S / 2, Math.PI).translate(0, 0.12, 0), 0xe8e8e8),
  ]);

  // Cone body starts 7 cm below the centre of mass; the heavy base sits under it.
  const rr = (h: number) => 0.11 * (1 - h / 0.42) + 0.003;
  const band = (h0: number, h1: number) =>
    paint(new THREE.CylinderGeometry(rr(h1), rr(h0), h1 - h0, S, 1, true).translate(0, -0.07 + (h0 + h1) / 2, 0), 0xffffff);
  const cone = () =>
    merge([
      paint(new THREE.BoxGeometry(0.28, 0.03, 0.28).translate(0, -0.085, 0), 0x2a2a2a),
      paint(new THREE.ConeGeometry(0.11, 0.42, S, 1, true).translate(0, 0.14, 0), 0xff5a1a),
      band(0.13, 0.19),
      band(0.25, 0.3),
    ]);
  const coneBalls = () => [
    ball(0.1, -0.06, 0.1, 0.04),
    ball(-0.1, -0.06, 0.1, 0.04),
    ball(0.1, -0.06, -0.1, 0.04),
    ball(-0.1, -0.06, -0.1, 0.04),
    ball(0, 0.08, 0, 0.07),
    ball(0, 0.29, 0, 0.03),
  ];

  const sponge = merge([
    paint(new THREE.BoxGeometry(0.2, 0.06, 0.12).translate(0, -0.01, 0), 0xffd84a),
    paint(new THREE.BoxGeometry(0.2, 0.02, 0.12).translate(0, 0.03, 0), 0x2fa84f),
  ]);

  return [
    { geo: beach, balls: [ball(0, 0, 0, 0.2)], mass: 0.25, k: 0.66, e: 0.65, mu: 0.5, roll: 0.6 },
    {
      geo: duck,
      // Level feet either side of the centre of mass, or it rocks between them.
      balls: [ball(0.04, 0.03, 0, 0.08), ball(-0.04, 0.03, 0, 0.08), ball(0.07, 0.14, 0, 0.065)],
      mass: 0.12,
      k: 0.4,
      e: 0.5,
      mu: 0.6,
      roll: 3,
    },
    {
      geo: bucket,
      balls: [
        ball(0.07, -0.07, 0, 0.05),
        ball(-0.07, -0.07, 0, 0.05),
        ball(0, -0.07, 0.07, 0.05),
        ball(0, -0.07, -0.07, 0.05),
        ball(0.1, 0.07, 0, 0.05),
        ball(-0.1, 0.07, 0, 0.05),
        ball(0, 0.07, 0.1, 0.05),
        ball(0, 0.07, -0.1, 0.05),
      ],
      mass: 0.35,
      k: 0.4,
      e: 0.3,
      mu: 0.6,
      roll: 2,
      double: true,
    },
    { geo: cone(), balls: coneBalls(), mass: 0.5, k: 0.25, e: 0.2, mu: 0.7, roll: 3 },
    { geo: cone(), balls: coneBalls(), mass: 0.5, k: 0.25, e: 0.2, mu: 0.7, roll: 3 },
    {
      geo: sponge,
      // Eight small corner balls: a flat-sided brick that can't roll like a log.
      balls: [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => ball(x * 0.08, y * 0.02, z * 0.04, 0.02)))),
      mass: 0.08,
      k: 0.4,
      e: 0.3,
      mu: 0.8,
      roll: 4,
    },
  ];
}

const velAt = (b: Body, r: THREE.Vector3, out: THREE.Vector3) => out.crossVectors(b.w, r).add(b.v);

function kick(b: Body, j: THREE.Vector3, r: THREE.Vector3) {
  b.v.addScaledVector(j, b.invM);
  b.w.addScaledVector(C.crossVectors(r, j), b.invI);
}

function wake(b: Body) {
  b.asleep = false;
  b.still = 0;
}

export class Props {
  onBump?: (speed: number) => void;
  // Solid boxes (the car, the dish table) toys bounce off instead of passing through.
  obstacles: THREE.Box3[] = [];
  private b: Body[] = [];
  private mats: THREE.Material[];
  private step: number;
  private acc = 0;
  private live = false;
  private rc = new THREE.Raycaster();

  constructor(
    private scene: THREE.Scene,
    low: boolean,
  ) {
    this.step = low ? 1 / 60 : 1 / 120;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0 });
    const dbl = mat.clone();
    dbl.side = THREE.DoubleSide; // the bucket is open: its inside must show
    this.mats = [mat, dbl];
    for (const s of specs(low)) {
      const mesh = new THREE.Mesh(s.geo, s.double ? dbl : mat);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      s.geo.computeBoundingSphere();
      const bs = s.geo.boundingSphere!;
      const bound = Math.max(...s.balls.map((x) => x.c.length() + x.r));
      this.b.push({
        mesh,
        balls: s.balls,
        world: s.balls.map(() => new THREE.Vector3()),
        p: new THREE.Vector3(),
        v: new THREE.Vector3(),
        q: new THREE.Quaternion(),
        w: new THREE.Vector3(),
        invM: 1 / s.mass,
        invI: 1 / (s.k * s.mass * bound * bound),
        bound,
        reach: bs.center.length() + bs.radius,
        rest: -Math.min(...s.balls.map((x) => x.c.y - x.r)),
        e: s.e,
        mu: s.mu,
        roll: s.roll,
        asleep: false,
        still: 0,
        grounded: false,
        bumpT: 0,
        wetT: 1,
      });
    }
  }

  /** Scatter the toys on a ring round `around`, upright, clamped onto the pad. */
  spawn(around: THREE.Vector3, radius: number) {
    const a0 = Math.random() * TAU;
    this.b.forEach((b, i) => {
      const a = a0 + (i / this.b.length) * TAU + (Math.random() - 0.5) * 0.4;
      b.p.set(
        THREE.MathUtils.clamp(around.x + Math.cos(a) * radius, -HX, HX),
        b.rest,
        THREE.MathUtils.clamp(around.z + Math.sin(a) * radius, -HZ, HZ),
      );
      b.q.setFromAxisAngle(UP, Math.random() * TAU);
      b.v.set(0, 0, 0);
      b.w.set(0, 0, 0);
      wake(b);
      b.mesh.visible = true;
    });
    this.live = true;
    this.acc = 0;
    this.sync();
  }

  raycast(ray: THREE.Ray, far: number) {
    let best: { point: THREE.Vector3; normal: THREE.Vector3; prop: number; distance: number } | null = null;
    for (let i = 0; i < this.b.length; i++) {
      const b = this.b[i]!;
      if (!b.mesh.visible || !ray.intersectsSphere(SPH.set(b.p, b.reach))) continue;
      this.rc.ray.copy(ray);
      this.rc.far = best ? best.distance : far;
      const h = this.rc.intersectObject(b.mesh, false)[0];
      if (!h) continue;
      const normal = h.face ? h.face.normal.clone().transformDirection(b.mesh.matrixWorld) : h.point.clone().sub(b.p).normalize();
      if (normal.dot(ray.direction) > 0) normal.negate(); // bucket inside: back face
      best = { point: h.point, normal, prop: i, distance: h.distance };
    }
    return best;
  }

  /** Water force at the hit point (§5.1): F = dir * power * dt, so off-centre hits spin. */
  push(prop: number, point: THREE.Vector3, dir: THREE.Vector3, power: number, dt: number) {
    const b = this.b[prop];
    if (!b) return;
    wake(b);
    b.wetT = 0;
    kick(b, J.copy(dir).normalize().multiplyScalar(power * dt), RA.subVectors(point, b.p));
  }

  update(dt: number) {
    if (!this.live) return;
    // Fixed steps keep bounces identical at any frame rate; a long hitch is dropped.
    this.acc = Math.min(this.acc + dt, this.step * 4);
    while (this.acc >= this.step) {
      this.acc -= this.step;
      this.tick(this.step);
    }
    this.sync();
  }

  dispose() {
    for (const b of this.b) {
      this.scene.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    for (const m of this.mats) m.dispose();
    this.b = [];
    this.live = false;
  }

  private sync() {
    for (const b of this.b) {
      b.mesh.position.copy(b.p);
      b.mesh.quaternion.copy(b.q);
      b.mesh.updateMatrixWorld(); // raycast() runs before the renderer would do this
    }
  }

  private centres(b: Body) {
    b.balls.forEach((x, i) => b.world[i]!.copy(x.c).applyQuaternion(b.q).add(b.p));
  }

  private bump(b: Body, speed: number) {
    if (speed > 1 && b.bumpT <= 0 && this.onBump) {
      this.onBump(speed);
      b.bumpT = 0.12;
    }
  }

  private tick(h: number) {
    const bs = this.b;
    for (const b of bs) {
      b.bumpT -= h;
      b.wetT += h;
      if (b.asleep) continue;
      b.v.y -= G * h;
      b.grounded = false;
      this.centres(b);
    }

    for (const b of bs) {
      if (b.asleep) continue;
      // Ground: one contact at the centre of the touching (or nearly touching) feet.
      // Solving each foot alone makes them fight and flat toys rock forever; the
      // centroid sits under the body when flat and on the edge when tipping.
      let deep = -1;
      let n = 0;
      P.set(0, 0, 0);
      b.balls.forEach((x, i) => {
        const c = b.world[i]!;
        const pen = x.r - c.y;
        deep = Math.max(deep, pen);
        // Weight fades over the last 6 mm of gap, so the centroid never jumps.
        const k = THREE.MathUtils.clamp(1 + pen / 0.006, 0, 1);
        P.x += c.x * k;
        P.z += c.z * k;
        n += k;
      });
      if (deep > 0) {
        b.grounded = true;
        this.bump(b, this.hit(b, null, P.divideScalar(n), UP));
        if (deep > SLOP) b.p.y += (deep - SLOP) * 0.5; // once, by the deepest; half, as full lifts pump rocking
      }

      for (const box of this.obstacles) {
        b.balls.forEach((x, i) => {
          const c = b.world[i]!;
          box.clampPoint(c, P);
          D.subVectors(c, P);
          const d = D.length();
          if (d >= x.r) return;
          N.copy(d > 1e-6 ? D.divideScalar(d) : UP);
          this.bump(b, this.hit(b, null, P, N));
          b.p.addScaledVector(N, (x.r - d) * 0.8);
        });
      }
    }

    for (let i = 0; i < bs.length; i++) {
      for (let k = i + 1; k < bs.length; k++) {
        const a = bs[i]!;
        const o = bs[k]!;
        if ((a.asleep && o.asleep) || a.p.distanceTo(o.p) > a.bound + o.bound) continue;
        a.balls.forEach((x, ia) => {
          o.balls.forEach((y, io) => {
            D.subVectors(a.world[ia]!, o.world[io]!);
            const d = D.length();
            const pen = x.r + y.r - d;
            if (pen <= 0) return;
            wake(a);
            wake(o);
            N.copy(d > 1e-6 ? D.divideScalar(d) : UP);
            P.copy(o.world[io]!).addScaledVector(N, y.r);
            this.bump(a, this.hit(a, o, P, N));
            const share = (pen * 0.8) / (a.invM + o.invM);
            a.p.addScaledVector(N, share * a.invM);
            o.p.addScaledVector(N, -share * o.invM);
          });
        });
      }
    }

    for (const b of bs) {
      if (b.asleep) continue;
      // Soft fence round the pad.
      const ex = Math.abs(b.p.x) - HX;
      const ez = Math.abs(b.p.z) - HZ;
      if (ex > 0) b.v.x -= Math.sign(b.p.x) * ex * HERD * h;
      if (ez > 0) b.v.z -= Math.sign(b.p.z) * ez * HERD * h;
      b.v.multiplyScalar(1 - 0.05 * h);
      if (b.grounded) {
        b.w.multiplyScalar(Math.max(0, 1 - b.roll * h));
        // Near rest, bleed hard: feet flickering in and out of contact otherwise keep
        // a toy wobbling on its side forever. Not under the jet, or it never starts moving.
        if (b.wetT > 0.2 && b.v.lengthSq() < 0.05 && b.w.lengthSq() < 1.5) {
          b.v.multiplyScalar(1 - 4 * h);
          b.w.multiplyScalar(1 - 4 * h);
        }
      }
      if (b.v.lengthSq() > MAX_V * MAX_V) b.v.setLength(MAX_V);
      if (b.w.lengthSq() > MAX_W * MAX_W) b.w.setLength(MAX_W);

      b.p.addScaledVector(b.v, h);
      // q += 0.5 * (w, 0) * q * h
      Q.set(b.w.x, b.w.y, b.w.z, 0).multiply(b.q);
      b.q.set(b.q.x + Q.x * h * 0.5, b.q.y + Q.y * h * 0.5, b.q.z + Q.z * h * 0.5, b.q.w + Q.w * h * 0.5).normalize();

      const calm = b.grounded && b.v.lengthSq() < 0.004 && b.w.lengthSq() < 0.03;
      b.still = calm ? b.still + h : 0;
      if (b.still > 0.5) {
        b.asleep = true;
        b.v.set(0, 0, 0);
        b.w.set(0, 0, 0);
      }
    }
  }

  // Sequential-impulse contact: bounce along n, Coulomb friction across it. Returns
  // the closing speed (for bump sounds); n points from `o` (or the world) into `a`.
  private hit(a: Body, o: Body | null, p: THREE.Vector3, n: THREE.Vector3) {
    const rel = () => {
      velAt(a, RA, VA);
      if (o) VA.sub(velAt(o, RB, VB));
      return VA;
    };
    const mass = (dir: THREE.Vector3) =>
      a.invM + a.invI * C.crossVectors(RA, dir).lengthSq() + (o ? o.invM + o.invI * C.crossVectors(RB, dir).lengthSq() : 0);
    RA.subVectors(p, a.p);
    if (o) RB.subVectors(p, o.p);
    const vn = rel().dot(n);
    if (vn >= 0) return 0;
    // No bounce on slow contacts, so resting toys settle instead of hopping.
    const e = vn < -0.8 ? (o ? (a.e + o.e) / 2 : a.e) : 0;
    const jn = (-(1 + e) * vn) / mass(n);
    J.copy(n).multiplyScalar(jn);
    kick(a, J, RA);
    if (o) kick(o, J.negate(), RB);

    rel();
    T.copy(VA).addScaledVector(n, -VA.dot(n));
    const vt = T.length();
    if (vt > 1e-5) {
      T.divideScalar(vt);
      const mu = o ? Math.sqrt(a.mu * o.mu) : a.mu;
      J.copy(T).multiplyScalar(-Math.min(vt / mass(T), mu * jn));
      kick(a, J, RA);
      if (o) kick(o, J.negate(), RB);
    }
    return -vn;
  }
}

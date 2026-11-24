// First-person walking for the pressure washer (doc 25, scaled to the wash bay):
//   - input axes ramp in/out (inertia) but snap to zero on reversal, so side-stepping
//     along a door in rhythm with the fan never overshoots
//   - speed = walk x crouch x look-down damping (slow down when aiming at your feet)
//   - the world is a height field: heightAt(x, z) is the ground under a point (pad,
//     table top, the car body from a down-ray). Anything up to STEP higher you step onto;
//     anything taller blocks you, and you slide along it axis by axis
//   - jump (with coyote time) to hop onto the hood, then the roof; gravity, landing
//   - stand / crouch eye heights ease toward their target (sharpness 10)
import * as THREE from 'three';

const WALK = 2.6; // m/s: the bay is ~13 m wide, so the doc's 5 m/s crosses it in 2 s
const CROUCH = 0.5;
const RAMP = 5; // axis units per second, in and out
const EYE_STAND = 1.62; // 0.9 x 1.8 m
const EYE_CROUCH = 0.99; // 0.9 x 1.1 m
const RADIUS = 0.32; // body samples sit this far out: the camera never pokes into the car
const STEP = 0.4;
const GRAVITY = 16; // snappier than 9.81: a hop, not a moon jump
const JUMP_H = 1.2; // ground -> hood (~0.9 m), hood -> roof (~1.5 m)
const COYOTE = 0.15;
const PITCH_MAX = 1.35;

const RIM = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4) * RADIUS, Math.sin((i * Math.PI) / 4) * RADIUS] as const);

export type HeightAt = (x: number, z: number) => number;

export class Walker {
  readonly pos = new THREE.Vector3(); // feet
  yaw = 0;
  pitch = 0;
  eye = EYE_STAND;
  crouch = false;
  ceiling = Infinity; // highest the eye may go (under the canopy roof)
  readonly keys = new Set<string>();
  readonly stick = new THREE.Vector2(); // touch joystick, -1..1 (y up = forward)
  private ax = new THREE.Vector2(); // processed input: x strafe, y forward
  private vy = 0;
  grounded = true;
  // Per-frame events for sound: distance walked on the ground, a jump, a landing speed.
  walked = 0;
  jumped = false;
  landed = 0;
  private airT = 0;
  private wantJump = false;
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();

  look(dx: number, dy: number) {
    this.yaw -= dx;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -PITCH_MAX, PITCH_MAX);
  }

  jump() {
    this.wantJump = true;
  }

  // Stand where the camera is (on the pad), looking where it looks.
  placeAt(eyePos: THREE.Vector3, lookAt: THREE.Vector3) {
    this.pos.set(eyePos.x, 0, eyePos.z);
    this.vy = 0;
    this.grounded = true;
    const d = lookAt.clone().sub(new THREE.Vector3(eyePos.x, this.eye, eyePos.z));
    this.yaw = Math.atan2(-d.x, -d.z);
    this.pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -PITCH_MAX, PITCH_MAX);
    this.ax.set(0, 0);
  }

  // Highest ground under the body: centre + 8 samples round its rim, so corners count too.
  private ground(h: HeightAt, x: number, z: number) {
    let g = h(x, z);
    for (let i = 0; i < 8; i++) g = Math.max(g, h(x + RIM[i]![0], z + RIM[i]![1]));
    return g;
  }

  update(dt: number, heightAt: HeightAt, bounds: THREE.Box3, camera: THREE.PerspectiveCamera) {
    const k = this.keys;
    const want = new THREE.Vector2(
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.stick.x,
      (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) + this.stick.y
    );
    if (want.lengthSq() > 1) want.normalize();
    for (const c of ['x', 'y'] as const) {
      // Zero-snap: pressing the other way kills the old momentum at once.
      if (want[c] !== 0 && Math.sign(want[c]) !== Math.sign(this.ax[c]) && this.ax[c] !== 0) this.ax[c] = 0;
      const step = RAMP * dt;
      this.ax[c] += THREE.MathUtils.clamp(want[c] - this.ax[c], -step, step);
    }
    // Look-down damping: full speed level, ~45% looking at your feet.
    const lookDown = Math.max(0, Math.sin(-this.pitch));
    const m = (this.crouch ? CROUCH : 1) * (1 - 0.55 * lookDown);
    this.fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.right.set(-this.fwd.z, 0, this.fwd.x);
    const mx = (this.fwd.x * this.ax.y + this.right.x * this.ax.x) * WALK * m * dt;
    const mz = (this.fwd.z * this.ax.y + this.right.z * this.ax.x) * WALK * m * dt;
    // Move, else slide along whichever axis is free.
    const p = this.pos;
    const x0 = p.x;
    const z0 = p.z;
    this.jumped = false;
    this.landed = 0;
    const free = (x: number, z: number) => this.ground(heightAt, x, z) <= p.y + STEP;
    if (free(p.x + mx, p.z + mz)) p.set(p.x + mx, p.y, p.z + mz);
    else if (free(p.x + mx, p.z)) p.x += mx;
    else if (free(p.x, p.z + mz)) p.z += mz;
    p.x = THREE.MathUtils.clamp(p.x, bounds.min.x, bounds.max.x);
    p.z = THREE.MathUtils.clamp(p.z, bounds.min.z, bounds.max.z);

    this.walked = this.grounded ? Math.hypot(p.x - x0, p.z - z0) : 0;
    // Vertical: step up / snap down onto ground within STEP, otherwise fall.
    const g = this.ground(heightAt, p.x, p.z);
    this.airT = this.grounded ? 0 : this.airT + dt;
    if (this.wantJump && (this.grounded || this.airT < COYOTE)) {
      this.vy = Math.sqrt(2 * GRAVITY * JUMP_H);
      this.grounded = false;
      this.jumped = true;
      this.airT = COYOTE;
    }
    this.wantJump = false;
    if (this.grounded && g >= p.y - STEP) p.y = g;
    else {
      this.grounded = false;
      this.vy = Math.max(this.vy - GRAVITY * dt, -15); // terminal fall speed
      p.y += this.vy * dt;
      if (p.y <= g) {
        p.y = g;
        this.landed = Math.max(0.01, -this.vy);
        this.vy = 0;
        this.grounded = true;
      }
    }
    this.eye = THREE.MathUtils.lerp(this.eye, this.crouch ? EYE_CROUCH : EYE_STAND, 1 - Math.exp(-10 * dt));
    if (p.y + this.eye > this.ceiling) {
      p.y = this.ceiling - this.eye; // head against the canopy
      this.vy = Math.min(this.vy, 0);
    }
    camera.position.set(p.x, p.y + this.eye, p.z);
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }
}

// Self-check (dev builds): a tall wall blocks, a 0.3 m kerb is stepped onto, a jump lands.
if (import.meta.env.DEV) {
  const cam = new THREE.PerspectiveCamera();
  const bounds = new THREE.Box3(new THREE.Vector3(-9, 0, -9), new THREE.Vector3(9, 0, 9));
  const wall: HeightAt = (_x, z) => (z < -2 ? 3 : 0);
  const kerb: HeightAt = (_x, z) => (z < -2 ? 0.3 : 0);
  const run = (h: HeightAt, jump = false) => {
    const w = new Walker();
    w.keys.add('KeyW');
    for (let i = 0; i < 200; i++) {
      if (jump && i === 1) w.jump();
      w.update(1 / 60, h, bounds, cam);
    }
    return w.pos;
  };
  console.assert(run(wall).z > -2 + 0.2, 'wall should block', run(wall).z);
  console.assert(run(kerb).z < -3 && Math.abs(run(kerb).y - 0.3) < 1e-6, 'kerb should be stepped onto');
  console.assert(run(() => 0, true).y === 0, 'a jump should land back on the ground');
}

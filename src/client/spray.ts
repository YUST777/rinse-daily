// Water you can see: a tapered jet of turbulent water from the nozzle wrapped in
// a mist sheath, a stream of droplets that actually fly to the target, splashes
// that bounce off, and fat soap blobs for the foam cannon. One particle pool per
// look; all CPU-simulated.
import * as THREE from 'three';

export type SprayKind = 'soap' | 'blast' | 'rinse';

const TAU = Math.PI * 2;

// Unit jet: ring coords in position.xy, 0..1 along the length in position.z.
// Two shells in one buffer (mist first so the core draws over it): one draw call.
const jetGeometry = (seg: number, rings: number) => {
  const pos: number[] = [];
  const shell: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s < 2; s++) {
    const base = pos.length / 3;
    for (let r = 0; r <= rings; r++)
      for (let k = 0; k <= seg; k++) {
        const a = (k / seg) * TAU;
        pos.push(Math.cos(a), Math.sin(a), r / rings);
        shell.push(1 - s);
      }
    for (let r = 0; r < rings; r++)
      for (let k = 0; k < seg; k++) {
        const a = base + r * (seg + 1) + k;
        const b = a + seg + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('shell', new THREE.Float32BufferAttribute(shell, 1));
  g.setIndex(idx);
  return g;
};

const JET_VERT = `
attribute float shell;
uniform vec3 uTip, uDir, uSide, uUp;
uniform float uLen, uR0, uR1, uFlat, uTime, uScale;
varying vec3 vWorld, vN;
varying vec2 vRing;
varying float vZ, vShell;
void main() {
  float z = position.z;
  // Thin at the nozzle, opening to the footprint; the mist hugs it a bit wider.
  float core = mix(uR0, uR1, pow(z, 1.4));
  float r = mix(core, mix(uR0 * 3.0, uR1 * 1.6, z), shell);
  // Pressure wobble: nothing at the nozzle, growing toward the target.
  float ph = z * uLen / uScale * 7.0 - uTime * 34.0;
  vec2 wob = vec2(sin(ph) + 0.5 * sin(ph * 2.3 + 1.7), cos(ph * 1.3) + 0.5 * sin(ph * 2.9)) * uR1 * 0.07 * z * z;
  vec3 w = uTip + uDir * (z * uLen) + uSide * (position.x * r + wob.x) + uUp * (position.y * r * uFlat + wob.y);
  vWorld = w;
  vN = normalize(uSide * position.x * uFlat + uUp * position.y); // ellipse normal
  vRing = position.xy;
  vZ = z;
  vShell = shell;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const JET_FRAG = `
uniform float uLen, uTime, uScale, uStrength, uMist;
varying vec3 vWorld, vN;
varying vec2 vRing;
varying float vZ, vShell;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y);
}
void main() {
  float facing = abs(dot(normalize(vN), normalize(cameraPosition - vWorld))); // 1 centre, 0 silhouette
  float along = vZ * uLen / uScale;
  // Ring coords (not the angle) so the noise has no seam around the tube.
  float n1 = vn(vec2(vRing.x * 2.0 + vRing.y * 1.3, along * 4.0 - uTime * 22.0));
  float n2 = vn(vec2(vRing.y * 5.0 - vRing.x * 3.1, along * 11.0 - uTime * 41.0));
  float turb = n1 * 0.6 + n2 * 0.4;
  if (vShell > 0.5) {
    float a = pow(facing, 1.5) * (0.4 + 0.6 * n1) * smoothstep(0.0, 0.35, vZ) * 0.14 * uMist;
    gl_FragColor = vec4(0.9, 0.95, 1.0, a);
    return;
  }
  float body = smoothstep(0.0, 0.6, facing);
  float core = pow(facing, 5.0);
  float rim = pow(1.0 - facing, 3.0) * 0.45; // fresnel: glassy edge
  float streak = smoothstep(0.4, 0.85, turb);
  // Near the target the column frays into streaks instead of ending in a flat cap.
  float fray = smoothstep(0.7, 1.0, vZ);
  float keep = mix(1.0, smoothstep(0.35, 0.7, turb), fray);
  float a = (0.22 * body + 0.4 * streak * body + 0.5 * core + rim) * keep * smoothstep(0.0, 0.02, vZ) * uStrength;
  vec3 c = mix(vec3(0.55, 0.75, 0.92), vec3(1.0), clamp(core * 0.9 + streak * 0.4, 0.0, 1.0));
  gl_FragColor = vec4(c * (1.0 + core * 0.6), clamp(a, 0.0, 1.0)); // >1 core feeds bloom
}`;

const softDot = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
};

class Pool {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private next = 0;

  constructor(
    readonly size: number,
    material: THREE.PointsMaterial,
    private gravity: number
  ) {
    this.pos = new Float32Array(size * 3).fill(-100);
    this.col = new Float32Array(size * 3).fill(1);
    this.vel = new Float32Array(size * 3);
    this.life = new Float32Array(size);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    material.vertexColors = true;
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, life: number, c?: THREE.Color) {
    const i = this.next;
    this.next = (this.next + 1) % this.size;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.col.set(c ? [c.r, c.g, c.b] : [1, 1, 1], i * 3);
    this.points.geometry.attributes.color!.needsUpdate = true;
    this.vel.set([v.x, v.y, v.z], i * 3);
    this.life[i] = life;
  }

  step(dt: number, floor: number) {
    const { pos, vel, life } = this;
    for (let i = 0; i < this.size; i++) {
      if (life[i]! <= 0) {
        pos[i * 3 + 1] = -100;
        continue;
      }
      life[i]! -= dt;
      vel[i * 3 + 1]! -= this.gravity * dt;
      for (let c = 0; c < 3; c++) pos[i * 3 + c]! += vel[i * 3 + c]! * dt;
      if (pos[i * 3 + 1]! < floor) life[i] = 0;
    }
    this.points.geometry.attributes.position!.needsUpdate = true;
  }
}

export class Spray {
  private drops: Pool;
  private splash: Pool;
  private blobs: Pool;
  private flakes: Pool; // coarse grime: heavy flakes popping off crust
  private mist: Pool; // fine grime aerosol that lingers
  private puff: Pool; // clean water mist where the jet lands
  private jet: THREE.Mesh;
  // Impact mark (doc 23 §1.3): a sheet of water on the surface with the exact
  // footprint the nozzle cleans, outlined so you can read it before you sweep.
  private mark: THREE.Mesh;
  private markMat: THREE.ShaderMaterial;
  private markFade = 0;
  private jetMat: THREE.ShaderMaterial;
  private carry: Record<string, number> = {};
  private turboAngle = 0;
  private turboRps = 0;
  private turboPhase = 0;
  private tmp = new THREE.Vector3();
  private side = new THREE.Vector3();
  private up = new THREE.Vector3();
  private scale = 1;
  private floor = 0; // what droplets land on: the pad, or the table for dishes
  private em: number; // emission multiplier from the quality tier
  private splashMat: THREE.PointsMaterial;

  // low: phones and weak GPUs get half the particles (VfxSettingsProfile 'Low').
  constructor(scene: THREE.Scene, low = false) {
    this.em = low ? 0.5 : 1;
    const dot = softDot();
    const water = (size: number, opacity: number, color: number) =>
      new THREE.PointsMaterial({ size, map: dot, color, transparent: true, opacity, depthWrite: false });
    this.drops = new Pool(2400, water(0.018, 0.85, 0xe6f6ff), 2);
    this.splashMat = water(0.02, 0.75, 0xf2faff);
    this.splash = new Pool(1200, this.splashMat, 9.8);
    this.blobs = new Pool(900, water(0.09, 0.95, 0xffffff), 5);
    this.flakes = new Pool(700, water(0.05, 1, 0xffffff), 9.8);
    this.mist = new Pool(500, water(0.07, 0.22, 0xffffff), 0.4);
    this.puff = new Pool(low ? 60 : 120, water(0.12, 0.09, 0xf4fbff), -0.15); // drifts up: a faint haze, never a curtain
    scene.add(this.drops.points, this.splash.points, this.blobs.points, this.flakes.points, this.mist.points, this.puff.points);

    // The jet is built in the vertex shader from these uniforms: no per-frame uploads.
    const u = (value: unknown) => ({ value });
    this.jetMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTip: u(new THREE.Vector3()),
        uDir: u(new THREE.Vector3(0, 0, -1)),
        uSide: u(new THREE.Vector3(1, 0, 0)),
        uUp: u(new THREE.Vector3(0, 1, 0)),
        uLen: u(1),
        uR0: u(0.004),
        uR1: u(0.05),
        uFlat: u(0.5),
        uTime: u(0),
        uScale: u(1),
        uStrength: u(1),
        uMist: u(1),
      },
      vertexShader: JET_VERT,
      fragmentShader: JET_FRAG,
    });
    this.jet = new THREE.Mesh(low ? jetGeometry(8, 14) : jetGeometry(12, 24), this.jetMat);
    this.jet.frustumCulled = false; // vertices move in the shader; the bounds are meaningless
    this.jet.visible = false;
    this.jet.renderOrder = 1; // after the droplets, so it reads as one body of water
    scene.add(this.jet);

    this.markMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color(0xdff6ff) } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
uniform float uTime;
uniform float uAlpha;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  // Rushing sheet: streaks running out along the blade, brightest in the core.
  float streak = 0.55 + 0.45 * sin(vUv.x * 18.0 - uTime * 40.0 + sin(vUv.y * 9.0) * 2.0);
  float sheet = smoothstep(1.0, 0.35, r) * (0.35 + 0.25 * streak);
  float rim = smoothstep(0.86, 0.94, r) * smoothstep(1.0, 0.95, r); // crisp footprint outline
  gl_FragColor = vec4(uColor * (sheet + rim * 0.9) * uAlpha, 1.0);
}`,
    });
    this.mark = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.markMat);
    this.mark.visible = false;
    this.mark.renderOrder = 2;
    this.mark.frustumCulled = false;
    scene.add(this.mark);
  }

  // Doc §3.1: fractional carry-over, so density is the same at 30 and 120 fps.
  private count(key: string, perSecond: number, dt: number) {
    const raw = perSecond * dt + (this.carry[key] ?? 0);
    const n = Math.floor(raw);
    this.carry[key] = raw - n;
    return n;
  }

  // Doc §4.1 turbo nozzle: the jet orbits a tight cone around the aim.
  // angleDeg = cone half-angle (0 turns it off), rps = revolutions per second.
  setTurbo(angleDeg: number, rps = 6) {
    this.turboAngle = THREE.MathUtils.degToRad(angleDeg);
    this.turboRps = rps;
  }

  // Bends an aim direction in place around its own axis and advances the orbit.
  // Call once per frame before raycasting, so cleaning and visuals agree.
  turboDir(dir: THREE.Vector3, dt: number) {
    if (this.turboAngle <= 0) return dir;
    this.turboPhase = (this.turboPhase + dt * this.turboRps * TAU) % TAU;
    const r = this.tmp.crossVectors(dir, THREE.Object3D.DEFAULT_UP);
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    r.normalize();
    const up = new THREE.Vector3().crossVectors(r, dir).normalize();
    const k = Math.tan(this.turboAngle);
    return dir
      .addScaledVector(r, k * Math.cos(this.turboPhase))
      .addScaledVector(up, k * Math.sin(this.turboPhase))
      .normalize();
  }

  // Droplet size follows the job: dishes are tiny next to a car.
  setScale(s: number, floor = 0) {
    this.scale = s;
    this.floor = floor;
    (this.drops.points.material as THREE.PointsMaterial).size = 0.018 * s;
    (this.splash.points.material as THREE.PointsMaterial).size = 0.02 * s;
    (this.blobs.points.material as THREE.PointsMaterial).size = 0.05 * s; // small suds, not ping-pong balls
    (this.flakes.points.material as THREE.PointsMaterial).size = 0.03 * s;
    (this.mist.points.material as THREE.PointsMaterial).size = 0.07 * s;
    (this.puff.points.material as THREE.PointsMaterial).size = 0.12 * s;
    this.jetMat.uniforms.uScale!.value = s;
  }

  // One frame of spraying from tip to target. radius = footprint at the target.
  // ramp: 0..1 beam ramp-up since the trigger was pulled (s = Easing(t / Duration));
  // the beam grows out of the nozzle instead of popping in at full length.
  // inherit: camera velocity, so a sweeping spray trails like real water.
  // fan: the nozzle's stripe axis (doc 23 fan nozzle) with aspect = thickness / width.
  stream(kind: SprayKind, tip: THREE.Vector3, target0: THREE.Vector3, radius: number, view: THREE.Vector3, dt: number, ramp = 1, inherit?: THREE.Vector3, fan?: THREE.Vector3, aspect = 1) {
    const target = tip.clone().lerp(target0, ramp);
    const d = this.tmp.subVectors(target, tip);
    const len = Math.max(d.length(), 1e-4);
    const dir = d.clone().divideScalar(len);
    if (fan) this.side.copy(fan).addScaledVector(dir, -fan.dot(dir));
    else this.side.crossVectors(dir, view);
    if (this.side.lengthSq() < 1e-8) this.side.set(1, 0, 0); // aiming straight along the view
    this.side.normalize();
    const up = this.up.crossVectors(this.side, dir);
    const speed = kind === 'soap' ? 9 : kind === 'rinse' ? 16 : 26;
    const pool = kind === 'soap' ? this.blobs : this.drops;
    // Elliptical fan (doc §3.3): blast is a flat blade, rinse a rounder shower.
    const flat = fan ? aspect : kind === 'blast' ? 0.3 : kind === 'rinse' ? 0.75 : 0.8;
    const n = this.count(kind, (kind === 'soap' ? 260 : 900) * this.em * ramp, dt);
    const aim = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const th = Math.random() * TAU;
      // A few strays break off the far end, slower and wider: the jet feathers out.
      const stray = kind !== 'soap' && Math.random() < 0.2;
      // Core-weighted radius: most water down the middle, soft taper to the rim.
      // A fan spreads its water evenly along the blade instead of bunching in the core.
      const rr = (fan ? Math.sqrt(Math.random()) : Math.pow(Math.random(), 1.6)) * radius * (stray ? 1.3 : 1);
      aim.copy(target).addScaledVector(this.side, Math.cos(th) * rr).addScaledVector(up, Math.sin(th) * rr * flat);
      const t = len / (speed * (stray ? 0.65 + Math.random() * 0.25 : 1));
      const v = aim.sub(tip).divideScalar(t);
      if (kind === 'soap') v.y += 2.5 * t; // lob a little against gravity
      if (inherit) v.addScaledVector(inherit, 0.3);
      const start = tip.clone().addScaledVector(v, Math.random() * dt);
      pool.emit(start, v, t * (stray ? 0.55 + Math.random() * 0.45 : 0.92 + Math.random() * 0.1));
    }
    this.jet.visible = false; // no solid beam: the water reads as droplets + the impact sheet
    if (!this.jet.visible) return;
    const u = this.jetMat.uniforms;
    (u.uTip!.value as THREE.Vector3).copy(tip);
    (u.uDir!.value as THREE.Vector3).copy(dir);
    (u.uSide!.value as THREE.Vector3).copy(this.side);
    (u.uUp!.value as THREE.Vector3).copy(up);
    u.uLen!.value = len;
    u.uR0!.value = Math.max(0.004 * this.scale, radius * 0.05);
    u.uR1!.value = radius * (kind === 'blast' ? 0.85 : 1);
    u.uFlat!.value = flat;
    u.uStrength!.value = (kind === 'rinse' ? 0.6 : 1) * (0.5 + 0.5 * ramp);
    u.uMist!.value = kind === 'rinse' ? 0.6 : 1;
  }

  // Bounce-off where the water lands, shaped by hit angle and distance:
  //   R = D - 2(D.N)N, rho = clamp(-D.N) (1 head-on, 0 grazing), delta = d / dmax.
  // Head-on and close: fast, tight spray-back. Far or grazing: a soft fan along R.
  // dirt: amount of each layer under the jet (coat, mud, tar) and their colours.
  // fanHalf: half the stripe (axis * half-width) so the splash comes off the whole blade line.
  hit(p: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3, kind: SprayKind, dt: number, delta: number, lifeScale: number, dirt?: { amt: [number, number, number]; colors: THREE.Color[] }, fanHalf?: THREE.Vector3) {
    if (kind === 'soap') {
      // Soft foam puffs that pile up where it lands.
      const n2 = this.count('foam', 120, dt);
      for (let k = 0; k < n2; k++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 0.6, Math.random() * 0.5, (Math.random() - 0.5) * 0.6)
          .add(n.clone().multiplyScalar(0.4))
          .multiplyScalar(this.scale);
        this.blobs.emit(p.clone().addScaledVector(n, 0.01 * this.scale), v, 0.25 + Math.random() * 0.3);
      }
      return;
    }
    // R = F - 2(N.F)N, with a NaN guard: a bad normal falls back to -F.
    let refl = dir.clone().reflect(n);
    if (!Number.isFinite(refl.x + refl.y + refl.z) || refl.lengthSq() < 1e-6) refl = dir.clone().negate();
    const rho = THREE.MathUtils.clamp(-dir.dot(n), 0, 1); // ReflectionDot: 1 head-on
    const r = 1 - rho; // r0: how grazing the hit is
    const bias = 0.6 + 0.4 * Math.abs(refl.y); // vertical orientation bias: splash reads best rising or falling
    const near = 1 - THREE.MathUtils.clamp(delta, 0, 1);
    const ease = (x: number) => 1 - (1 - x) * (1 - x);
    // Alpha, emission and size curves (VfxSplashAlpha/Emission/StartSizeReflection):
    this.splashMat.opacity = 0.75 * ease(0.45 + 0.55 * rho) * bias;
    this.splashMat.size = 0.02 * this.scale * (0.7 + 0.6 * near) * (0.8 + 0.4 * rho);
    const speed = (0.6 + 2.6 * near) * Math.sqrt(this.scale);
    const spread = THREE.MathUtils.lerp(0.8, 1.8, r); // grazing hits fan out wide
    const out = refl.clone().lerp(n, rho * 0.6).normalize();
    const count = this.count('splash', (kind === 'blast' ? 420 : 220) * ease(0.5 + 0.5 * rho) * this.em, dt);
    // Splashes start a hair off the surface (SplashOffset) and live only as long as
    // they have room: lifeScale = min(1, bounce distance / max), so no droplets
    // pass through the wall or table they bounce toward.
    const at = p.clone().addScaledVector(n, 0.01 * this.scale);
    const v = new THREE.Vector3();
    for (let k = 0; k < count; k++) {
      v.set(out.x + (Math.random() - 0.5) * spread, out.y + Math.random() * 0.6, out.z + (Math.random() - 0.5) * spread).multiplyScalar(speed * (0.6 + Math.random() * 0.8));
      const from = fanHalf ? at.clone().addScaledVector(fanHalf, Math.random() * 2 - 1) : at;
      this.splash.emit(from, v, (0.2 + Math.random() * 0.3) * lifeScale);
    }
    // Impact mist: the soft white cloud that sells the pressure.
    for (let k = 0, m = this.count('puff', (kind === 'blast' ? 14 : 6) * this.em, dt); k < m; k++) {
      v.set((Math.random() - 0.5) * 0.8, Math.random() * 0.4, (Math.random() - 0.5) * 0.8).addScaledVector(out, 0.5).multiplyScalar(Math.sqrt(this.scale));
      this.puff.emit(at, v, 0.4 + Math.random() * 0.5);
    }
    if (!dirt || kind !== 'blast') return;
    const [coat, mud, tar] = dirt.amt;
    const any = Math.max(coat, mud, tar);
    if (any < 0.25) return;
    const tint = mud > tar ? dirt.colors[1]! : tar > coat ? dirt.colors[2]! : dirt.colors[0]!;
    const s = Math.sqrt(this.scale);
    // Coarse: heavy flakes from crust and mud.
    for (let k = 0, m = this.count('flakes', 90 * (mud + tar), dt); k < m; k++) {
      v.copy(n).multiplyScalar(1.2 + Math.random() * 1.5).add(new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2)).multiplyScalar(s);
      this.flakes.emit(p, v, 0.5 + Math.random() * 0.5, tar > mud ? dirt.colors[2] : dirt.colors[1]);
    }
    // Fine: a lingering cloud in the colour of what's coming off.
    for (let k = 0, m = this.count('grime', 12 * any, dt); k < m; k++) {
      v.copy(n).multiplyScalar(0.3).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, Math.random() * 0.4, (Math.random() - 0.5) * 0.5)).multiplyScalar(s);
      this.mist.emit(p, v, 0.8 + Math.random() * 0.5, tint);
    }
    // Wet runoff: muddy drops thrown along the reflection, then falling.
    for (let k = 0, m = this.count('runoff', 120 * any, dt); k < m; k++) {
      v.copy(refl).multiplyScalar(0.8 + Math.random()).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8)).multiplyScalar(s * 2);
      this.splash.emit(p, v, 0.3 + Math.random() * 0.3, tint);
    }
  }

  // OnStartHitting: one punchy burst when the water first lands on something.
  burst(p: THREE.Vector3, n: THREE.Vector3, kind: SprayKind) {
    const pool = kind === 'soap' ? this.blobs : this.splash;
    const v = new THREE.Vector3();
    const s = Math.sqrt(this.scale);
    const soft = kind === 'soap' ? 0.4 : 1; // foam plops, it doesn't explode
    for (let k = 0; k < 60 * this.em * soft; k++) {
      v.set((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3).addScaledVector(n, 2).multiplyScalar(s * soft);
      pool.emit(p, v, 0.3 + Math.random() * 0.3);
    }
  }

  stop() {
    this.jet.visible = false;
  }

  // Lays the footprint on the surface at p (normal n): half-width `half` along `axis`,
  // `aspect` times that across. Call every frame the jet lands; it fades when not called.
  impact(p: THREE.Vector3, n: THREE.Vector3, axis: THREE.Vector3, half: number, aspect: number) {
    const x = axis.clone().addScaledVector(n, -axis.dot(n));
    if (x.lengthSq() < 1e-8) x.set(1, 0, 0).addScaledVector(n, -n.x);
    x.normalize();
    const y = new THREE.Vector3().crossVectors(n, x);
    this.mark.matrixAutoUpdate = false;
    this.mark.matrix.makeBasis(x.multiplyScalar(half), y.multiplyScalar(half * aspect), n.clone()).setPosition(p.clone().addScaledVector(n, 0.004 * this.scale));
    this.mark.matrixWorldNeedsUpdate = true;
    this.markFade = 1;
    this.mark.visible = true;
  }

  step(dt: number, t: number) {
    this.jetMat.uniforms.uTime!.value = t;
    this.markMat.uniforms.uTime!.value = t;
    this.markMat.uniforms.uAlpha!.value = this.markFade;
    this.markFade = Math.max(0, this.markFade - dt * 12); // gone ~0.1 s after the water leaves
    if (this.markFade <= 0) this.mark.visible = false;
    const f = this.floor + 0.01;
    this.drops.step(dt, f);
    this.splash.step(dt, f);
    this.blobs.step(dt, f);
    this.flakes.step(dt, f);
    this.mist.step(dt, -1);
    this.puff.step(dt, -1);
  }
}

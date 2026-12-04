import * as THREE from 'three';

// Fan nozzle that turns itself: the stripe stays across your sweep, so every pass cuts its
// widest path. Sweep sideways and the blade stands up; sweep up or down and it lies flat.
export class Fan {
  axis = new THREE.Vector3(0, 1, 0); // stripe long axis, unit, perpendicular to the jet
  private prev = new THREE.Vector3();
  private hasPrev = false;
  private move = new THREE.Vector3();

  // hit: where the jet lands this frame (null when it misses); jet: unit jet direction;
  // fallback: used only if the axis collapses onto the jet (screen up works).
  steer(hit: THREE.Vector3 | null, jet: THREE.Vector3, dt: number, fallback: THREE.Vector3) {
    if (!hit) {
      this.hasPrev = false;
      return;
    }
    const m = this.move;
    if (this.hasPrev) {
      m.subVectors(hit, this.prev);
      m.addScaledVector(jet, -m.dot(jet));
      const speed = m.length() / Math.max(dt, 1e-3);
      if (speed > 0.15) {
        m.crossVectors(jet, m).normalize(); // perpendicular to the motion, facing the jet
        if (m.dot(this.axis) < 0) m.negate();
        this.axis.lerp(m, 1 - Math.exp(-dt * Math.min(14, speed * 6))); // fast sweeps turn it quicker
      }
    }
    this.axis.addScaledVector(jet, -this.axis.dot(jet));
    if (this.axis.lengthSq() < 1e-6) this.axis.copy(fallback).addScaledVector(jet, -fallback.dot(jet));
    this.axis.normalize();
    this.prev.copy(hit);
    this.hasPrev = true;
  }
}

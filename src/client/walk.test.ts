import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Walker, type HeightAt } from './walk.ts';

test('walker: walls block, kerbs are stepped onto, jumps land', () => {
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
  assert.ok(run(wall).z > -2 + 0.2, 'wall should block');
  assert.ok(run(kerb).z < -3 && Math.abs(run(kerb).y - 0.3) < 1e-6, 'kerb should be stepped onto');
  assert.equal(run(() => 0, true).y, 0, 'a jump should land back on the ground');
});

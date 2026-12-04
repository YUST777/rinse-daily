import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Fan } from './fan.ts';

test('fan: stripe turns across the sweep', () => {
  const jet = new THREE.Vector3(0, 0, -1);
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(); // one continuous stroke
  const sweep = (fan: Fan, step: THREE.Vector3) => {
    for (let i = 0; i < 60; i++) fan.steer(p.add(step).clone(), jet, 1 / 60, up);
  };
  const fan = new Fan();
  sweep(fan, new THREE.Vector3(0.02, 0, 0)); // sideways: blade stands up
  assert.ok(Math.abs(fan.axis.y) > 0.98, `vertical, got ${fan.axis.toArray()}`);
  sweep(fan, new THREE.Vector3(0, 0.02, 0)); // up: blade lies flat
  assert.ok(Math.abs(fan.axis.x) > 0.98, `horizontal, got ${fan.axis.toArray()}`);
  const before = fan.axis.clone();
  sweep(fan, new THREE.Vector3(0.0001, 0, 0)); // holding still: no jitter
  assert.ok(fan.axis.distanceTo(before) < 1e-6);
  assert.ok(Math.abs(fan.axis.dot(jet)) < 1e-6 && Math.abs(fan.axis.length() - 1) < 1e-6);
});

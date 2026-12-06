import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAZA_N, hourRate, isClean, isTile, plazaWeek, washTile } from './plaza.ts';

test('wash cleans one tile, the rest stays mud', () => {
  const t = washTile('', 5);
  assert.equal(t.length, PLAZA_N * PLAZA_N);
  assert.ok(isClean(t, 5) && !isClean(t, 4));
  assert.ok(!isClean('\0\0', 1)); // redis pads a fresh key with NULs
});

test('weeks roll over on Monday UTC', () => {
  assert.equal(plazaWeek(Date.UTC(2026, 11, 7, 1)), plazaWeek(Date.UTC(2026, 11, 6, 23)) + 1);
});

test('hour rate blends the last hour out as this one fills', () => {
  assert.equal(hourRate(10, 60, 0), 70);
  assert.equal(hourRate(10, 60, 30), 40);
  assert.equal(hourRate(10, 60, 60), 10);
});

test('rejects bad tiles', () => {
  assert.ok(!isTile(-1) && !isTile(PLAZA_N * PLAZA_N) && !isTile(1.5) && !isTile('3'));
});

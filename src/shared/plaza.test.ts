import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAZA_N, REFILL_S, TANK, isClean, isTile, plazaWeek, tankNow, washTile } from './plaza.ts';

test('wash cleans one tile, the rest stays mud', () => {
  const t = washTile('', 5);
  assert.equal(t.length, PLAZA_N * PLAZA_N);
  assert.ok(isClean(t, 5) && !isClean(t, 4));
  assert.ok(!isClean('\0\0', 1)); // redis pads a fresh key with NULs
});

test('weeks roll over on Monday UTC', () => {
  assert.equal(plazaWeek(Date.UTC(2026, 11, 7, 1)), plazaWeek(Date.UTC(2026, 11, 6, 23)) + 1);
});

test('tank refills over time and caps', () => {
  assert.equal(tankNow(null), TANK);
  assert.equal(tankNow(`0,1000`, 1000 + REFILL_S * 3000), 3);
  assert.equal(tankNow(`5,0`, 1e12), TANK);
  assert.equal(tankNow('junk'), TANK);
});

test('rejects bad tiles', () => {
  assert.ok(!isTile(-1) && !isTile(PLAZA_N * PLAZA_N) && !isTile(1.5) && !isTile('3'));
});

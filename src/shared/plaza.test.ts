import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAZA_N, isPaint, isTile, plazaWeek, tileAt, washTile } from './plaza.ts';

test('wash paints one tile, the rest stays mud', () => {
  const t = washTile('', 5, 2);
  assert.equal(t.length, PLAZA_N * PLAZA_N);
  assert.equal(tileAt(t, 5), 2);
  assert.equal(tileAt(t, 4), -1);
  assert.equal(tileAt('\0\0', 1), -1); // redis pads a fresh key with NULs
});

test('weeks roll over on Monday UTC', () => {
  const sun = Date.UTC(2026, 11, 6, 23);
  const mon = Date.UTC(2026, 11, 7, 1);
  assert.equal(plazaWeek(mon), plazaWeek(sun) + 1);
});

test('rejects bad input', () => {
  assert.ok(!isTile(-1) && !isTile(PLAZA_N * PLAZA_N) && !isTile(1.5) && !isTile('3'));
  assert.ok(!isPaint(8) && isPaint(0));
});

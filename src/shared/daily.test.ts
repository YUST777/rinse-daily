import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shiftFor } from './daily.ts';

test('no job or colour repeats on two days in a row, for a year', () => {
  const day = (i: number) => shiftFor(new Date(Date.UTC(2026, 10, 23) + i * 86400000).toISOString().slice(0, 10));
  for (let i = 1; i < 366; i++) {
    const [a, b] = [day(i - 1), day(i)];
    a.rounds.forEach((r, k) => {
      if (r.model === 'car_sleigh.glb' && b.rounds[k]!.model === r.model) return; // Christmas Eve onward: sleigh every day
      assert.notEqual(r.model, b.rounds[k]!.model, `${b.date} slot ${k} model`);
      assert.notDeepEqual(r.paint, b.rounds[k]!.paint, `${b.date} slot ${k} colour`);
    });
  }
});

test('December: every Christmas job shows up, and the sleigh closes Christmas Eve and Day', () => {
  const dec = Array.from({ length: 31 }, (_, i) => shiftFor(`2026-12-${String(i + 1).padStart(2, '0')}`));
  const small = new Set(dec.flatMap((s) => s.rounds.slice(0, 2).map((r) => r.model)));
  assert.equal(small.size, 14);
  assert.ok([...small].every((m) => m.startsWith('obj_')));
  for (const d of [23, 24]) assert.equal(dec[d]!.rounds[2]!.model, 'car_sleigh.glb');
  assert.notEqual(shiftFor('2027-01-01').rounds[0]!.model.startsWith('obj_'), true);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shiftFor } from './daily.ts';

test('no job or colour repeats on two days in a row, for a year', () => {
  const day = (i: number) => shiftFor(new Date(Date.UTC(2026, 10, 23) + i * 86400000).toISOString().slice(0, 10));
  for (let i = 1; i < 366; i++) {
    const [a, b] = [day(i - 1), day(i)];
    a.rounds.forEach((r, k) => {
      assert.notEqual(r.model, b.rounds[k]!.model, `${b.date} slot ${k} model`);
      assert.notDeepEqual(r.paint, b.rounds[k]!.paint, `${b.date} slot ${k} colour`);
    });
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScore } from './daily.ts';

test('runScore: percent first, leftover water only breaks ties at 100%', () => {
  assert.ok(runScore(100, 0) > runScore(99.9, 0));
  assert.ok(runScore(100, 12) > runScore(100, 3));
  assert.equal(runScore(80, 30), runScore(80, 0)); // water doesn't count below 100%
});

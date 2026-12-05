import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSkin, ownedSkins } from './skins.ts';

test('ownedSkins always has classic, drops junk and repeats', () => {
  assert.deepEqual(ownedSkins(undefined), ['classic']);
  assert.deepEqual(ownedSkins('gold,nope,classic,'), ['classic', 'gold']);
  assert.equal(isSkin('neon'), true);
  assert.equal(isSkin('toString'), false);
});

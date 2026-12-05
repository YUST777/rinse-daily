import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTitle, styleOf } from './titles.ts';

test('style input: real tool times only, none longer than the shift', () => {
  assert.deepEqual(styleOf({ jet: 60.04, soap: 20, rinse: 15 }, 180), { jet: 60, soap: 20, rinse: 15 });
  assert.equal(styleOf({ jet: 400, soap: 0, rinse: 0 }, 180), null);
  assert.equal(styleOf({ jet: -1, soap: 0, rinse: 0 }, 180), null);
  assert.equal(styleOf({ jet: 10, soap: 'x', rinse: 0 }, 180), null);
  assert.equal(styleOf({ jet: 10, soap: 0 }, 180), null);
  assert.equal(styleOf(null, 180), null);
});

test('titles: speed first, then foam, then how much jet', () => {
  const calm = { jet: 50, soap: 10, rinse: 20 };
  assert.equal(pickTitle(calm, 180, 1, 20).name, 'Speed Demon');
  assert.equal(pickTitle(calm, 180, 1, 3).name, 'Sharpshooter'); // too few washers to call it top 10%
  assert.equal(pickTitle({ jet: 50, soap: 40, rinse: 20 }, 180, 4, 20).name, 'Foam Lord');
  assert.equal(pickTitle({ jet: 120, soap: 10, rinse: 20 }, 180, 4, 20).name, 'Firehose');
  assert.equal(pickTitle(calm, 180, 0, 0).sub, 'only 0:50 on the jet');
});

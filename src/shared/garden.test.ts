import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyGarden, newGarden, readGarden, RIPE, type GardenResult } from './garden.ts';

const ok = (r: GardenResult) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

test('plant, water once a day, harvest', () => {
  let g = newGarden();
  g = ok(applyGarden(g, { act: 'plant', plot: 0, seed: 'tomato' }, 'd1')).garden;
  assert.equal(g.seeds.tomato, 0);
  assert.equal(applyGarden(g, { act: 'plant', plot: 0, seed: 'tulip' }, 'd1').ok, false, 'plot taken');
  assert.equal(applyGarden(g, { act: 'harvest', plot: 0 }, 'd1').ok, false, 'not ripe');
  for (let day = 1; day <= RIPE; day++) {
    g = ok(applyGarden(g, { act: 'water', plot: 0 }, `d${day}`)).garden;
    assert.equal(applyGarden(g, { act: 'water', plot: 0 }, `d${day}`).ok, false, 'once a day');
  }
  const h = ok(applyGarden(g, { act: 'harvest', plot: 0 }, 'd9'));
  assert.equal(h.coins, 15);
  assert.equal(h.garden.plots[0]!.seed, null);
});

test('flowers are kept, bad input is refused', () => {
  let g = newGarden();
  g = ok(applyGarden(g, { act: 'plant', plot: 1, seed: 'sunflower' }, 'd1')).garden;
  for (let d = 1; d <= RIPE; d++) g = ok(applyGarden(g, { act: 'water', plot: 1 }, `d${d}`)).garden;
  const h = ok(applyGarden(g, { act: 'harvest', plot: 1 }, 'd5'));
  assert.deepEqual(h.garden.flowers, ['sunflower']);
  assert.equal(h.coins, 0);
  assert.equal(applyGarden(g, { act: 'water', plot: 9 }, 'd1').ok, false);
  assert.equal(applyGarden(newGarden(), { act: 'plant', plot: 2, seed: 'cactus' as never }, 'd1').ok, false);
  assert.equal(readGarden('{oops').plots.length, 4);
});

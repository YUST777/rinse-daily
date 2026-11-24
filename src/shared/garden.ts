// The garden beside the wash bay: cleaning earns seeds, you plant them in four plots,
// water each plot once a day with the washer and it grows a stage; at RIPE you
// harvest. Flowers go on display around the bay, tomatoes sell for coins.
// One pure rule set, run by the server (and by the offline preview).

export type SeedKind = 'sunflower' | 'tulip' | 'tomato';
export const SEED_KINDS: SeedKind[] = ['sunflower', 'tulip', 'tomato'];
export const SEEDS: Record<SeedKind, { label: string; coins: number }> = {
  sunflower: { label: 'Sunflower', coins: 0 }, // flowers: kept for the bay
  tulip: { label: 'Tulip', coins: 0 },
  tomato: { label: 'Tomato', coins: 15 }, // sold at harvest
};
export const PLOTS = 4;
export const RIPE = 3; // waterings (one per day) from seed to harvest

export type Plot = { seed: SeedKind | null; stage: number; watered: string | null };
export type Garden = { plots: Plot[]; seeds: Record<SeedKind, number>; flowers: SeedKind[] };
export type GardenAction = { act: 'plant'; plot: number; seed: SeedKind } | { act: 'water'; plot: number } | { act: 'harvest'; plot: number };
export type GardenResult = { ok: true; garden: Garden; coins: number; note: string } | { ok: false; error: string };

// Everyone starts with one of each, so the first day already has something to plant.
export const newGarden = (): Garden => ({
  plots: Array.from({ length: PLOTS }, () => ({ seed: null, stage: 0, watered: null })),
  seeds: { sunflower: 1, tulip: 1, tomato: 1 },
  flowers: [],
});

// Parses stored JSON, falling back to a fresh garden on anything malformed.
export function readGarden(raw: string | null | undefined): Garden {
  try {
    const g = JSON.parse(raw ?? '') as Garden;
    if (Array.isArray(g.plots) && g.plots.length === PLOTS && g.seeds && Array.isArray(g.flowers)) return g;
  } catch {
    // fall through
  }
  return newGarden();
}

export function applyGarden(g0: Garden, a: GardenAction, today: string): GardenResult {
  const g: Garden = structuredClone(g0);
  const p = g.plots[a.plot];
  if (!p || !Number.isInteger(a.plot)) return { ok: false, error: 'no such plot' };
  if (a.act === 'plant') {
    if (!SEED_KINDS.includes(a.seed)) return { ok: false, error: 'unknown seed' };
    if (p.seed) return { ok: false, error: 'something is already growing there' };
    if ((g.seeds[a.seed] ?? 0) < 1) return { ok: false, error: `no ${SEEDS[a.seed].label.toLowerCase()} seeds` };
    g.seeds[a.seed]--;
    g.plots[a.plot] = { seed: a.seed, stage: 0, watered: null };
    return { ok: true, garden: g, coins: 0, note: `${SEEDS[a.seed].label} planted` };
  }
  if (!p.seed) return { ok: false, error: 'plant a seed first' };
  if (a.act === 'water') {
    if (p.stage >= RIPE) return { ok: false, error: 'ready to harvest' };
    if (p.watered === today) return { ok: false, error: 'already watered today' };
    p.stage++;
    p.watered = today;
    return { ok: true, garden: g, coins: 0, note: p.stage >= RIPE ? `${SEEDS[p.seed].label} is ready!` : 'It grew!' };
  }
  if (p.stage < RIPE) return { ok: false, error: 'not ripe yet' };
  const seed = p.seed;
  const coins = SEEDS[seed].coins;
  if (!coins) g.flowers.push(seed);
  g.plots[a.plot] = { seed: null, stage: 0, watered: null };
  return { ok: true, garden: g, coins, note: coins ? `Sold your tomatoes +${coins}` : `A ${SEEDS[seed].label.toLowerCase()} for the bay!` };
}

// A seed from finishing work (r in [0, 1)).
export const seedDrop = (r: number): SeedKind => SEED_KINDS[Math.floor(r * SEED_KINDS.length) % SEED_KINDS.length]!;

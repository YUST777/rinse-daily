// Everyone gets the same shift each day: the UTC date picks a dish, then the teddy
// bear, then a vehicle, plus their colors and dirt. Rounds run smallest to biggest.

export type Round = {
  kind: 'dish' | 'car';
  model: string; // file in public/models
  title: string;
  paint: [number, number, number]; // linear RGB for "Paint" materials
  seed: number;
  grime: [number, number, number]; // amount of each dirt layer
  coins: number; // pay for finishing it (part micro-cash + the rest on completion)
};

export type Shift = { day: number; date: string; rounds: Round[] };

const LAUNCH = Date.UTC(2026, 10, 23);

const DISHES = [
  { model: 'dish_plate.glb', title: 'Dinner Plate' },
  { model: 'dish_bowl.glb', title: 'Soup Bowl' },
  { model: 'dish_mug.glb', title: 'Coffee Mug' },
];
const BEAR = { model: 'toy_bear.glb', title: 'Teddy Bear' }; // muddy toy: plays like a dish (table, close-up)
// The second job takes turns through these (Kenney Food Kit, CC0; tools/make_items.py).
// item_* get food grime, veg_* and toy_* get mud.
const ITEMS = [
  BEAR,
  { model: 'item_frying_pan.glb', title: 'Frying Pan' },
  { model: 'item_pot.glb', title: 'Cooking Pot' },
  { model: 'item_tajine.glb', title: 'Tajine' },
  { model: 'item_barrel.glb', title: 'Little Barrel' },
  { model: 'item_cutting_board.glb', title: 'Cutting Board' },
  { model: 'item_knife_block.glb', title: 'Knife Block' },
  { model: 'item_mortar.glb', title: 'Mortar' },
  { model: 'item_steamer.glb', title: 'Steamer Basket' },
  { model: 'item_pepper_mill.glb', title: 'Pepper Mill' },
  { model: 'item_cup_saucer.glb', title: 'Cup and Saucer' },
  { model: 'item_deep_plate.glb', title: 'Deep Plate' },
  { model: 'item_pizza_box.glb', title: 'Pizza Box' },
  { model: 'veg_watermelon.glb', title: 'Watermelon' },
  { model: 'veg_pumpkin.glb', title: 'Pumpkin' },
  { model: 'veg_pineapple.glb', title: 'Pineapple' },
];
const CARS = [
  { model: 'car_sedan.glb', title: 'Family Sedan' },
  { model: 'car_suv.glb', title: 'Weekend SUV' },
  { model: 'car_coupe.glb', title: 'Sport Coupe' },
  { model: 'car_compact.glb', title: 'City Compact' },
  { model: 'car_gt.glb', title: 'Street GT' },
];
const PAINTS = [0x1f6fb2, 0xc8302b, 0xf2b705, 0x2e8b57, 0xf5f1e8, 0xe46a1f, 0x5b3fa8, 0x20b2aa];
const GLAZES = [0x2f6fd6, 0xd94f3d, 0x2e9e6a, 0xe0a72e, 0x7a4fc9];

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const rgb = (hex: number): [number, number, number] => [toLinear(hex >> 16), toLinear((hex >> 8) & 255), toLinear(hex & 255)];

// mulberry32: small seeded PRNG so client and server agree on the shift.
export const rng = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export const shiftFor = (date: string): Shift => {
  const t = Date.parse(date + 'T00:00:00Z');
  const n = t / 86400000;
  const r = rng(Math.imul(n, 0x9e3779b1) ^ 0x5bd1e995); // hashed: neighbouring days share nothing
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
  const dishes = [DISHES[Math.floor(r() * DISHES.length)]!, ITEMS[n % ITEMS.length]!]; // takes turns, like the cars
  const car = CARS[n % CARS.length]!; // vehicles take turns, so tomorrow is always a different one
  const grime = (): [number, number, number] => [0.8 + r() * 0.2, 0.4 + r() * 0.5, 0.2 + r() * 0.6];
  return {
    day: Math.floor((t - LAUNCH) / 86400000) + 1,
    date,
    rounds: [
      ...dishes.map((d) => ({ kind: 'dish' as const, ...d, paint: rgb(pick(GLAZES)), seed: Math.floor(r() * 1000), grime: grime(), coins: 15 })),
      { kind: 'car' as const, ...car, paint: rgb(pick(PAINTS)), seed: Math.floor(r() * 1000), grime: grime(), coins: 60 },
    ],
  };
};

// Overtime: an endless queue of random jobs after the shift (not shared by everyone,
// so no ranking). Cars come up one time in three; pay is per job, capped per day.
export const OVERTIME_CAP = 15;
export const overtimePay = (model: string) => (model.startsWith('car_') ? 20 : 8);
export const OVERTIME_MODELS = [...DISHES, ...ITEMS, ...CARS].map((j) => j.model);
export const overtimeRound = (seed: number): Round => {
  const r = rng(seed);
  const job = r() < 1 / 3 ? CARS[Math.floor(r() * CARS.length)]! : [...DISHES, ...ITEMS][Math.floor(r() * (DISHES.length + ITEMS.length))]!;
  const car = job.model.startsWith('car_');
  return {
    kind: car ? 'car' : 'dish',
    ...job,
    paint: rgb(car ? PAINTS[Math.floor(r() * PAINTS.length)]! : GLAZES[Math.floor(r() * GLAZES.length)]!),
    seed: Math.floor(r() * 1000),
    grime: [0.8 + r() * 0.2, 0.4 + r() * 0.5, 0.2 + r() * 0.6],
    coins: overtimePay(job.model),
  };
};

// Upgrades bought with coins. Each level: cost grows, effect stacks.
export const UPGRADES = {
  pressure: { label: 'Pressure', max: 5, cost: (lvl: number) => 40 + lvl * 40, effect: (lvl: number) => 1 + lvl * 0.25 },
  nozzle: { label: 'Wide nozzle', max: 5, cost: (lvl: number) => 30 + lvl * 35, effect: (lvl: number) => 1 + lvl * 0.12 },
} as const;
export type UpgradeKind = keyof typeof UPGRADES;

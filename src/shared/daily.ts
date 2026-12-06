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
// The second job takes turns through these small objects (Kenney Furniture Kit and
// Survival Kit, CC0; tools/make_items.py). toy_* and obj_* get mud.
const ITEMS = [
  BEAR,
  { model: 'obj_toaster.glb', title: 'Toaster' },
  { model: 'obj_radio.glb', title: 'Old Radio' },
  { model: 'obj_blender.glb', title: 'Blender' },
  { model: 'obj_coffee_machine.glb', title: 'Coffee Machine' },
  { model: 'obj_microwave.glb', title: 'Microwave' },
  { model: 'obj_lamp.glb', title: 'Table Lamp' },
  { model: 'obj_trash_can.glb', title: 'Trash Can' },
  { model: 'obj_plant_pot.glb', title: 'Plant Pot' },
  { model: 'obj_tv.glb', title: 'Old TV' },
  { model: 'obj_laptop.glb', title: 'Laptop' },
  { model: 'obj_speaker.glb', title: 'Speaker' },
  { model: 'obj_chest.glb', title: 'Treasure Chest' },
  { model: 'obj_crate.glb', title: 'Wooden Crate' },
  { model: 'obj_anvil.glb', title: 'Anvil' },
  { model: 'obj_barrel.glb', title: 'Barrel' },
];
const CARS = [
  { model: 'car_sedan.glb', title: 'Family Sedan' },
  { model: 'car_suv.glb', title: 'Weekend SUV' },
  { model: 'car_coupe.glb', title: 'Sport Coupe' },
  { model: 'car_compact.glb', title: 'City Compact' },
  { model: 'car_gt.glb', title: 'Street GT' },
];
// December: both small jobs come from the Christmas set (tools/make_xmas.py), and Santa's
// sleigh is the car every other day and every day from the 24th.
const XMAS = [
  { model: 'obj_gingerbread_house.glb', title: 'Gingerbread House' },
  { model: 'obj_candy_cane.glb', title: 'Candy Cane' },
  { model: 'obj_snow_globe.glb', title: 'Snow Globe' },
  { model: 'obj_ornament.glb', title: 'Ornament' },
  { model: 'obj_gift_box.glb', title: 'Gift Box' },
  { model: 'obj_gingerbread_man.glb', title: 'Gingerbread Man' },
  { model: 'obj_stocking.glb', title: 'Stocking' },
  { model: 'obj_snowman.glb', title: 'Snowman' },
  { model: 'obj_bell.glb', title: 'Sleigh Bell' },
  { model: 'obj_cocoa_mug.glb', title: 'Cocoa Mug' },
  { model: 'obj_xmas_tree.glb', title: 'Christmas Tree' },
  { model: 'obj_nutcracker.glb', title: 'Nutcracker' },
  { model: 'obj_wreath.glb', title: 'Wreath' },
  { model: 'obj_lantern.glb', title: 'Lantern' },
];
const SLEIGH = { model: 'car_sleigh.glb', title: 'Santa’s Sleigh' };
const SLEIGH_RED = 0xb81e25; // the sleigh has no Paint material; this only names its splash picture
export const PAINTS = [0x1f6fb2, 0xc8302b, 0xf2b705, 0x2e8b57, 0xf5f1e8, 0xe46a1f, 0x5b3fa8, 0x20b2aa];
export const GLAZES = [0x2f6fd6, 0xd94f3d, 0x2e9e6a, 0xe0a72e, 0x7a4fc9];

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

// A round's paint as sRGB hex ('c8302b'): names the colour-matched splash pictures (tools/thumbs.py).
export const paintHex = (p: [number, number, number]) =>
  p.map((c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')).join('');

export const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export const shiftFor = (date: string): Shift => {
  const t = Date.parse(date + 'T00:00:00Z');
  const n = t / 86400000;
  const r = rng(Math.imul(n, 0x9e3779b1) ^ 0x5bd1e995); // hashed: neighbouring days share nothing
  // Every slot takes turns by day number, so nothing repeats on two days in a row.
  const dec = date.slice(5, 7) === '12';
  const dishes = dec ? [XMAS[(n * 2) % XMAS.length]!, XMAS[(n * 2 + 1) % XMAS.length]!] : [DISHES[n % DISHES.length]!, ITEMS[n % ITEMS.length]!];
  const sleigh = dec && (n % 2 === 0 || Number(date.slice(8)) >= 24);
  const car = sleigh ? SLEIGH : CARS[n % CARS.length]!; // vehicles take turns, so tomorrow is always a different one
  const grime = (): [number, number, number] => [0.8 + r() * 0.2, 0.4 + r() * 0.5, 0.2 + r() * 0.6];
  return {
    day: Math.floor((t - LAUNCH) / 86400000) + 1,
    date,
    rounds: [
      ...dishes.map((d) => ({ kind: 'dish' as const, ...d, paint: rgb(GLAZES[(n * 2) % GLAZES.length]!), seed: Math.floor(r() * 1000), grime: grime(), coins: 15 })),
      // Colour steps of 2 and 3 never land on the same colour two days running.
      { kind: 'car' as const, ...car, paint: rgb(sleigh ? SLEIGH_RED : PAINTS[(n * 3) % PAINTS.length]!), seed: Math.floor(r() * 1000), grime: grime(), coins: 60 },
    ],
  };
};

// Overtime: more random shifts after the daily one (not shared by everyone, so no
// ranking). Pay is per job, capped per day.
export const OVERTIME_CAP = 15;
// Coins for posting your time card: once per shift (daily or overtime), so it can't be farmed.
export const SHARE_BONUS = 10;
export const overtimePay = (model: string) => (model.startsWith('car_') ? 20 : 8);
export const OVERTIME_MODELS = [...DISHES, ...ITEMS, ...CARS].map((j) => j.model);
// Overtime shift: a full day's set (a dish, an object, then a car), rolled at random.
export const overtimeShift = (seed: number): Round[] => {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
  const job = (j: { model: string; title: string }, car: boolean): Round => ({
    kind: car ? 'car' : 'dish',
    ...j,
    paint: rgb(car ? pick(PAINTS) : pick(GLAZES)),
    seed: Math.floor(r() * 1000),
    grime: [0.8 + r() * 0.2, 0.4 + r() * 0.5, 0.2 + r() * 0.6],
    coins: overtimePay(j.model),
  });
  return [job(pick(DISHES), false), job(pick(ITEMS), false), job(pick(CARS), true)];
};

// Daily crew goal, like a stream goal: milestones of today's finishers. Each one reached
// takes 5% more off gear for everyone today (up to 25%).
export function crewGoal(n: number) {
  const steps = [10, 25, 50, 100, 250, 500];
  const goal = steps.find((g) => g > n) ?? Math.ceil((n + 1) / 1000) * 1000;
  const reached = steps.filter((g) => g <= n).length + Math.floor(n / 1000);
  return { goal, off: Math.min(25, reached * 5), next: Math.min(25, (reached + 1) * 5) };
}
export const saleCost = (cost: number, off: number) => Math.round((cost * (100 - off)) / 100);

// Upgrades bought with coins. Each level: cost grows, effect stacks.
export const UPGRADES = {
  pressure: { label: 'Pressure', max: 5, cost: (lvl: number) => 40 + lvl * 40, effect: (lvl: number) => 1 + lvl * 0.25 },
  nozzle: { label: 'Wide nozzle', max: 5, cost: (lvl: number) => 30 + lvl * 35, effect: (lvl: number) => 1 + lvl * 0.12 },
} as const;
export type UpgradeKind = keyof typeof UPGRADES;

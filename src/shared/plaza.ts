// Town Square: one muddy plaza shared by the whole subreddit for a week, with a picture
// (public/plaza/mural.png) hidden under the mud. Everyone washes tiles; together they
// reveal it. Tiles are one string, a char per tile: '1' (or any '1'..'9') = washed,
// anything else is still mud. Washing draws on a water tank that refills over time.
export const PLAZA_N = 48; // tiles per side
export const TANK = 40; // tiles per full tank
export const REFILL_S = 3; // seconds per tile of water

// Weeks start Monday (UTC); day 0 of the epoch was a Thursday.
export const plazaWeek = (ms = Date.now()) => Math.floor((Math.floor(ms / 86400_000) + 3) / 7);

export const isTile = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < PLAZA_N * PLAZA_N;

export const isClean = (tiles: string, i: number) => {
  const c = tiles.charCodeAt(i);
  return c >= 49 && c <= 57;
};

export function washTile(tiles: string, i: number): string {
  const t = tiles.padEnd(PLAZA_N * PLAZA_N, '0');
  return t.slice(0, i) + '1' + t.slice(i + 1);
}

// Tank level now, from the level saved at time t (ms). Stored as "level,t".
export function tankNow(saved: string | null | undefined, now = Date.now()): number {
  if (!saved) return TANK;
  const [lvl, t] = saved.split(',').map(Number);
  if (!Number.isFinite(lvl) || !Number.isFinite(t)) return TANK;
  return Math.min(TANK, lvl! + Math.max(0, now - t!) / 1000 / REFILL_S);
}

// Town Square: one muddy plaza shared by the whole subreddit for a week, with a picture
// (public/plaza/mural.png) hidden under the mud. Everyone washes tiles; together they
// reveal it. Tiles are one string, a char per tile: '1' (or any '1'..'9') = washed,
// anything else is still mud. Each tile is a little job of its own: soap, blast, rinse.
export const PLAZA_N = 48; // tiles per side
export const TILE_PAY = 4; // coins per tile washed
export const MIN_TILE_S = 8; // a real wash takes longer; faster claims are refused
export const ONLINE_S = 60; // "cleaning now": seen in the square this recently

// Tiles an hour, from this hour's count and the last hour's, weighted by how far into
// this hour we are (a rolling 60-minute window, near enough).
export const hourRate = (thisHour: number, lastHour: number, minutesIn: number) => thisHour + lastHour * Math.max(0, 1 - minutesIn / 60);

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

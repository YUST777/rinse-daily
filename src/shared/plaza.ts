// Town Square: one muddy plaza shared by the whole subreddit for a week. Each tile is a
// pixel; washing a tile cleans it to the soap color you picked (reverse graffiti, r/place
// style). Tiles are one string, a char per tile: '1'..'8' = PAINTS index + 1, anything
// else is still mud.
export const PLAZA_N = 48; // tiles per side
export const PLAZA_COOLDOWN_S = 20; // between washes, per player
export const PAINTS = [0xe0453a, 0xffc93c, 0x3f8ff0, 0x4fae4a, 0xf28cc0, 0xf4f1ea, 0xf08a2c, 0x8a5cf0] as const;

// Weeks start Monday (UTC); day 0 of the epoch was a Thursday.
export const plazaWeek = (ms = Date.now()) => Math.floor((Math.floor(ms / 86400_000) + 3) / 7);

export const isTile = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < PLAZA_N * PLAZA_N;
export const isPaint = (c: unknown): c is number => Number.isInteger(c) && (c as number) >= 0 && (c as number) < PAINTS.length;

// The paint on tile i, or -1 for mud.
export function tileAt(tiles: string, i: number): number {
  const c = tiles.charCodeAt(i) - 49;
  return c >= 0 && c < PAINTS.length ? c : -1;
}

export function washTile(tiles: string, i: number, c: number): string {
  return tiles.padEnd(PLAZA_N * PLAZA_N, '0').slice(0, i) + String(c + 1) + tiles.padEnd(PLAZA_N * PLAZA_N, '0').slice(i + 1);
}

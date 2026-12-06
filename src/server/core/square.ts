import { redis } from '@devvit/web/server';
import { PLAZA_N, plazaWeek } from '../../shared/plaza';

export const plazaKey = (w: number) => `plaza:${w}`;
const N = PLAZA_N * PLAZA_N;
const fmt = (n: number) => n.toLocaleString('en-US');

// One line on the square for a thread comment: progress, who's on it, the top washer, and you.
// It never says "!square" or "tiles left", so the comment trigger can't answer itself.
export async function squareLine(username?: string) {
  const k = plazaKey(plazaWeek());
  const [n, online, by] = await Promise.all([redis.get(`${k}:n`), redis.zCard('plaza:online'), redis.hGetAll(`${k}:by`)]);
  const done = Number(n ?? 0);
  const top = Object.entries(by ?? {}).sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  const mine = username ? Number(by?.[username] ?? 0) : 0;
  return [
    `Town Square this week: ${fmt(done)} / ${fmt(N)} tiles washed (${Math.floor((done * 100) / N)}%), ${fmt(N - done)} still muddy.`,
    online ? `${online} washing right now.` : '',
    top ? `Top washer: u/${top[0]} with ${top[1]}.` : '',
    username ? (mine ? `u/${username}, you've washed ${mine}.` : `u/${username}, you haven't washed one yet: open the game and tap Square.`) : '',
  ]
    .filter(Boolean)
    .join(' ');
}

// Reveal milestones (% of the square): the wash that crosses one gets a thread comment, once a week.
const MILESTONES = [10, 25, 50, 75, 100];
export function crossed(n: number) {
  return MILESTONES.find((p) => Math.floor(((n - 1) * 100) / N) < p && Math.floor((n * 100) / N) >= p);
}
export const milestoneLine = (p: number, username: string, n: number) =>
  p === 100
    ? `The Town Square is fully clean: the whole mural is out. u/${username} washed the last tile. Thanks, everyone.`
    : `The Town Square just hit ${p}% clean. u/${username} washed the tile that tipped it. ${fmt(N - n)} tiles to go.`;

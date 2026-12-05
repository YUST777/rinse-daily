// Wash style: seconds spent on each tool over a shift, from the game's stroke log.
export type Style = { jet: number; soap: number; rinse: number };
export type Title = { name: string; sub: string; icon: string }; // icon: public/icons/<icon>.webp

const clock = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, '0')}`;

// Untrusted client numbers: each tool time is real and no tool ran longer than the shift.
export function styleOf(v: unknown, seconds: number): Style | null {
  if (!v || typeof v !== 'object') return null;
  const ok = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= seconds + 5;
  const jet: unknown = 'jet' in v ? v.jet : undefined;
  const soap: unknown = 'soap' in v ? v.soap : undefined;
  const rinse: unknown = 'rinse' in v ? v.rinse : undefined;
  if (!ok(jet) || !ok(soap) || !ok(rinse)) return null;
  const r = (x: number) => Math.round(x * 10) / 10;
  return { jet: r(jet), soap: r(soap), rinse: r(rinse) };
}

// One title per shift, from the strongest trait. rank 0: unranked (offline, overtime).
// The cut-offs are first guesses; tune them once real shifts come in.
export function pickTitle(s: Style, seconds: number, rank: number, finishers: number): Title {
  if (rank > 0 && finishers >= 5 && rank <= Math.ceil(finishers * 0.1)) return { name: 'Speed Demon', sub: 'top 10% today', icon: 'stopwatch' };
  const spray = s.jet + s.soap + s.rinse;
  if (spray > 0 && s.soap >= spray * 0.3) return { name: 'Foam Lord', sub: `${clock(s.soap)} of foam`, icon: 'soap' };
  if (s.jet <= seconds * 0.5) return { name: 'Sharpshooter', sub: `only ${clock(s.jet)} on the jet`, icon: 'nozzle' };
  return { name: 'Firehose', sub: `${clock(s.jet)} on the jet`, icon: 'blast' };
}

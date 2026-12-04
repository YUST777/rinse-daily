// Writes docs/schedule.json: every day's shift (date -> jobs and colours) for a year from
// launch, straight from shiftFor, so the table is exactly what players get.
// Run: node --experimental-strip-types tools/schedule.ts
import { writeFileSync } from 'node:fs';
import { shiftFor } from '../src/shared/daily.ts';

const toHex = (lin: number[]) =>
  '#' + lin.map((c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')).join('');
const start = Date.UTC(2026, 10, 23); // LAUNCH in daily.ts
const out: Record<string, unknown> = {};
for (let i = 0; i < 365; i++) {
  const date = new Date(start + i * 86400000).toISOString().slice(0, 10);
  const s = shiftFor(date);
  out[date] = { day: s.day, jobs: s.rounds.map((r) => ({ title: r.title, model: r.model, ...(/^(dish|car)_/.test(r.model) && { colour: toHex(r.paint) }) })) };
}
writeFileSync(new URL('../docs/schedule.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log(Object.keys(out).length, 'days');

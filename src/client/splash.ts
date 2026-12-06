import { context, requestExpandedMode } from '@devvit/web/client';
import { dayKey, paintHex, shiftFor } from '../shared/daily';
import { PLAZA_N } from '../shared/plaza';
import type { InitResponse } from '../shared/api';

const $ = (id: string) => document.getElementById(id)!;

$('start').addEventListener('click', (e) => requestExpandedMode(e, 'game'));

function render(date: string, d: InitResponse | null) {
  const shift = shiftFor(date);
  $('day').textContent = `Shift #${shift.day}`;
  $('date').textContent = new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const name = (m: string) => m.replace('.glb', '');
  // Real in-game shots of this day's car in this day's paint, dirty and spotless (tools/thumbs.py).
  const car = shift.rounds.find((r) => r.kind === 'car');
  if (car) {
    ($('dirty') as HTMLImageElement).src = `/thumbs/bay_${name(car.model)}-${paintHex(car.paint)}.webp`;
    ($('clean') as HTMLImageElement).src = `/thumbs/bay_${name(car.model)}-${paintHex(car.paint)}-clean.webp`;
  }
  // Dishes come in the day's glaze; the other objects keep their own colours.
  // The car chip reuses its spotless bay shot (cropped round), so it's the day's paint too.
  const thumb = (m: string, hex: string) => (m.startsWith('car_') ? `bay_${name(m)}-${hex}` : m.startsWith('dish_') ? `${name(m)}-${hex}` : name(m));
  $('jobs').innerHTML = shift.rounds
    .map((r, i) => `<li style="--i:${i}"><img src="/thumbs/${thumb(r.model, paintHex(r.paint))}-clean.webp" alt="">${r.title}</li>`)
    .join('');
  if (!d) return;
  $('stats').textContent = d.result
    ? `Done in ${Math.floor(d.result.seconds / 60)}:${String(Math.floor(d.result.seconds % 60)).padStart(2, '0')} · #${d.result.rank} of ${d.finishers}`
    : d.finishers
      ? `${d.finishers} washer${d.finishers === 1 ? '' : 's'} finished today${d.streak ? ` · your streak ${d.streak}` : ''}`
      : 'Be the first to finish today';
  const best = d.top[0];
  $('best').textContent = best ? `Fastest today: ${Math.floor(best.seconds / 60)}:${String(Math.floor(best.seconds % 60)).padStart(2, '0')} by ${best.user}` : '';
  const pct = Math.min(100, Math.round((d.plaza.count / (PLAZA_N * PLAZA_N)) * 100));
  $('square').lastElementChild!.textContent = `Town Square ${pct}% revealed · ${d.plaza.online} washing now`;
  $('square').classList.remove('is-off');
  $('start').textContent = d.result ? 'See your shift' : 'Start shift';
}

// The post's own day (set when it was posted), so an older post never shows today's jobs.
let postDay: string | undefined;
try {
  const d = (context.postData as { date?: unknown } | undefined)?.date;
  if (typeof d === 'string') postDay = d;
} catch {
  // outside Reddit (static preview): today
}
// Posts made before postData carried the date wait for the server's day instead of
// flashing today's car first.
if (postDay) render(postDay, null);
void fetch('/api/init')
  .then((r) => (r.ok ? (r.json() as Promise<InitResponse>) : null))
  .catch(() => null)
  .then((d) => (d ? render(d.date, d) : !postDay && render(dayKey(), null)));

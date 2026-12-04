import { requestExpandedMode } from '@devvit/web/client';
import { dayKey, shiftFor } from '../shared/daily';
import type { InitResponse } from '../shared/api';

const $ = (id: string) => document.getElementById(id)!;

$('start').addEventListener('click', (e) => requestExpandedMode(e, 'game'));

function render(date: string, d: InitResponse | null) {
  const shift = shiftFor(date);
  $('day').textContent = `Shift #${shift.day}`;
  $('date').textContent = new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const name = (m: string) => m.replace('.glb', '');
  const car = shift.rounds.find((r) => r.kind === 'car');
  // Real in-game shot of today's car in the wash bay (tools/thumbs.py renders them).
  if (car) $('bg').style.backgroundImage = `url(/thumbs/bay_${name(car.model)}.webp)`;
  $('jobs').innerHTML = shift.rounds
    .map(
      (r, i) => `<li style="--i:${i}"><span class="thumb"><img src="/thumbs/${name(r.model)}-dirty.webp" alt=""><img class="clean" src="/thumbs/${name(r.model)}-clean.webp" alt="${r.title}"><i class="jet"></i><i class="shine"></i></span>${r.title}</li>`
    )
    .join('');
  if (!d) return;
  $('stats').textContent = d.result
    ? `Done in ${Math.floor(d.result.seconds / 60)}:${String(Math.floor(d.result.seconds % 60)).padStart(2, '0')} · #${d.result.rank} of ${d.finishers}`
    : d.finishers
      ? `${d.finishers} washer${d.finishers === 1 ? '' : 's'} finished today${d.streak ? ` · your streak ${d.streak}` : ''}`
      : 'Be the first to finish today';
  const best = d.top[0];
  $('best').textContent = best ? `Fastest today: ${Math.floor(best.seconds / 60)}:${String(Math.floor(best.seconds % 60)).padStart(2, '0')} by ${best.user}` : '';
  $('start').textContent = d.result ? 'See your shift' : 'Start shift';
}

render(dayKey(), null);
fetch('/api/init')
  .then((r) => (r.ok ? (r.json() as Promise<InitResponse>) : null))
  .then((d) => d && render(d.date, d))
  .catch(() => {});

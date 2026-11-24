import { requestExpandedMode } from '@devvit/web/client';
import { dayKey, shiftFor } from '../shared/daily';
import type { InitResponse } from '../shared/api';

const $ = (id: string) => document.getElementById(id)!;

$('start').addEventListener('click', (e) => requestExpandedMode(e, 'game'));

function render(date: string, d: InitResponse | null) {
  const shift = shiftFor(date);
  $('day').textContent = `Shift #${shift.day}`;
  $('date').textContent = new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('jobs').innerHTML = shift.rounds.map((r, i) => `<li><span>${i + 1}</span>${r.title}</li>`).join('');
  if (!d) return;
  $('stats').textContent = d.result
    ? `Done in ${Math.floor(d.result.seconds / 60)}:${String(Math.floor(d.result.seconds % 60)).padStart(2, '0')} · #${d.result.rank} of ${d.finishers}`
    : d.finishers
      ? `${d.finishers} washer${d.finishers === 1 ? '' : 's'} finished today${d.streak ? ` · your streak ${d.streak}` : ''}`
      : 'Be the first to finish today';
  $('start').textContent = d.result ? 'See your shift' : 'Start shift';
}

render(dayKey(), null);
fetch('/api/init')
  .then((r) => (r.ok ? (r.json() as Promise<InitResponse>) : null))
  .then((d) => d && render(d.date, d))
  .catch(() => {});

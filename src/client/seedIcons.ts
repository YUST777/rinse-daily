// Flat icons for the garden's seeds (chips, seed picker). Same palette as the 3D plants.
import type { SeedKind } from '../shared/garden';

const petals = Array.from({ length: 12 }, (_, i) => `<ellipse cx="20" cy="8.5" rx="3.4" ry="7" transform="rotate(${i * 30} 20 20)"/>`).join('');
const seeds = [
  [20, 20],
  [17, 17.5],
  [23, 17.5],
  [17, 22.5],
  [23, 22.5],
]
  .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.1"/>`)
  .join('');

export const SEED_ICON: Record<SeedKind, string> = {
  sunflower: `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="#ffc93c">${petals}</g><g fill="#f5a623" transform="rotate(15 20 20)">${petals}</g><circle cx="20" cy="20" r="7.5" fill="#7a4a1e"/><g fill="#4a2b10">${seeds}</g></svg>`,
  tulip: `<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 22V37" stroke="#2f9e50" stroke-width="2.6" stroke-linecap="round"/><path d="M20 32c-6.5-.6-9.5-5-9.8-9.5 5 .8 8.2 4.4 9.8 9.5z" fill="#4fd67a"/><path d="M20 30c5-.4 7.6-3.6 8-7.2-4 .6-6.6 3.3-8 7.2z" fill="#3fbf68"/><path d="M10.5 8l5 5.2L20 5.5l4.5 7.7 5-5.2v8.5c0 6-4.2 9.5-9.5 9.5s-9.5-3.5-9.5-9.5z" fill="#e0453a"/><path d="M20 5.5l4.5 7.7L20 26c-3.4-3.4-4.6-11 0-20.5z" fill="#ff7466" opacity=".75"/></svg>`,
  tomato: `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="23.5" r="13" fill="#ff5a3d"/><path d="M8.6 27.5A13 13 0 0 0 31.4 27.5 13 13 0 0 1 8.6 27.5z" fill="#c43a1e" opacity=".55"/><ellipse cx="14.5" cy="19" rx="3.6" ry="2.2" fill="#fff" opacity=".4" transform="rotate(-35 14.5 19)"/><path d="M20 15.5l2.6-5.5 1.4 4.6 5.6-1.6-4 4.2-5.6.4-5.6-.4-4-4.2 5.6 1.6 1.4-4.6z" fill="#3fae5a"/><path d="M20 12V5.5" stroke="#2f9e50" stroke-width="2.4" stroke-linecap="round"/></svg>`,
};

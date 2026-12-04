// Icons for the garden's seeds (seed bar, drag ghost): public/icons, cut from the icon sheets by tools/cut_icons.py.
import type { SeedKind } from '../shared/garden';

const icon = (name: string) => `<img class="ic" src="/icons/${name}.webp" width="48" height="48" alt="" draggable="false" />`;

export const SEED_ICON: Record<SeedKind, string> = {
  sunflower: icon('sunflower'),
  tulip: icon('tulip'),
  tomato: icon('tomato'),
};

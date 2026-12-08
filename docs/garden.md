# Garden

A raised bed with four plots sits beside the wash bay. The rules are in `src/shared/garden.ts`; the server runs them. The 3D bed is in `src/client/gardenbed.ts`.

## Seeds

| Seed | At harvest |
|---|---|
| Sunflower | A flower pot on the bay wall |
| Tulip | A flower pot on the bay wall |
| Tomato | Sold for 15 coins |

- Everyone starts with one of each.
- Every first finish of a day's shift gives one random seed.
- One paid overtime job in four gives one random seed.

## Growing

1. **Plant**: drag a seed from the seed bar onto an empty plot. Its icon follows your finger.
2. **Water**: mist the plot with the washer. Hold the water on it long enough and it counts.
   - Each plot can be watered once a day (UTC).
   - Soil watered today looks dark.
3. Each watering grows the plant one stage: seed mound, sprout, young plant, ripe.
4. It's ripe after **3 waterings**, so 3 days at the earliest.
5. **Harvest**: tap the ripe plant.
   - A flower goes into the next free pot along the back wall of the bay. There are 10 pots.
   - A tomato pays 15 coins.

Plants pop when they grow and sway in the wind with the trees.

## Getting there

- Use the **Garden** button on the result screen or in the side drawer.
- Visiting mid-shift pauses the clock, and **Back** resumes it.
- The first visit runs a short guided tour (driver.js, loaded only then).
- The garden HUD shows your coins, what the bed needs today and your seeds.

## Errors the server can return

- no such plot
- unknown seed
- something is already growing there
- no tulip seeds (or sunflower, or tomato)
- plant a seed first
- ready to harvest
- already watered today
- not ripe yet

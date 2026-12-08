# Economy and progression

Coins are the only currency. The server holds every balance (`user:<name>` hash, `coins` field). Coins move only by atomic increments. A spend that would go below zero is put back.

## Earning

| Source | Coins | Limit |
|---|---|---|
| Daily shift, first finish | 90 (15 + 15 + 60) | Once per day's shift |
| Streak bonus | +5 per streak day, up to +35 | Today's post only |
| Older day's post, first finish | That day's 90, no streak | Only within 30 days of that day |
| Overtime dish or object | 8 | 15 paid jobs a day |
| Overtime car | 20 | Same cap |
| Town Square tile | 4 | One tile every 8 seconds |
| Tomato harvest | 15 | One plot per 3 days of watering |

No coins are paid for commenting (Devvit Rules).

During a shift the HUD shows part pay as it happens: half the job's pay split across its parts. This is only a preview. The server pays the real total at the finish.

## Streak

- Finish today's shift on consecutive UTC days to grow it.
- It stays alive if your last finish was today or yesterday; otherwise it resets to 1.
- The bonus is capped at 7 days (+35).
- Only today's post builds the streak.

## Gear upgrades

Buy them in the **Gear shop**. Each level stacks, and each upgrade appears on the gun model once bought.

| Upgrade | Levels | Cost at level 0→5 | Effect |
|---|---|---|---|
| Pressure | 5 | 40, 80, 120, 160, 200 | Cleaning speed ×(1 + 0.25 × level), up to ×2.25 |
| Wide nozzle | 5 | 30, 65, 100, 135, 170 | Spray radius ×(1 + 0.12 × level), up to ×1.6 |

## Crew goal sale

Today's finishers are counted against milestones: **10, 25, 50, 100, 250, 500**, then every 1,000. Each milestone reached takes **5%** off all gear for everyone that day, up to **25%**.

- The intro sheet shows the goal.
- A toast and a once-a-day nudge announce a new discount.
- The server applies the same price (`crewGoal`, `saleCost` in `daily.ts`).

## Washer skins

Skins are bought once with coins and then equipped from the shop (`src/shared/skins.ts`). They recolour the gun's shell, side panels and trim.

| Skin | Cost | Look |
|---|---|---|
| Classic | Free | Blue and white |
| Forest | 120 | Olive and sand |
| Candy Cane | 180 | Red, white and green |
| Frost | 240 | Ice blue and white |
| Neon | 320 | Dark with pink and mint |
| Gold Rush | 500 | Metallic gold |

## Overtime

Overtime is another full shift after the daily one: a dish, an object, then a car, rolled at random.

- Each job is paid as soon as it's done: 8 for a dish or object, 20 for a car.
- Pay stops after 15 jobs a day. The game warns when 3 or fewer are left. Unpaid jobs can still be played.
- One paid job in four drops a garden seed.
- The end replays all three jobs and makes a new time card, which you can post too (one per overtime shift).
- Overtime is not ranked.

Fake-time checks: a job must take at least 6 seconds, or 20 for a car, and under an hour.

## Offline preview

Outside Reddit (a local Vite preview) the wallet, levels, skins and garden are kept in `localStorage`. Nothing is ranked.

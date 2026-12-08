# Rinse docs

Everything in the game, one page per area. The [main README](../README.md) is the short pitch; these pages are the full reference.

| Page | What it covers |
|---|---|
| [Gameplay](gameplay.md) | A shift from start to finish: the three jobs, Soap / Blast / Rinse, stars, controls (fixed and walk), the end replay, results and titles |
| [Content and daily rotation](content.md) | Every job in the game, how each day's shift is picked, December, paint colours, the year schedule |
| [Economy and progression](economy.md) | Coins, streaks, gear upgrades, washer skins, the crew goal sale, overtime |
| [Garden](garden.md) | Seeds, plots, watering, harvest, flowers in the bay |
| [Town Square](town-square.md) | The weekly shared mural everyone washes tile by tile |
| [Reddit integration](reddit.md) | Daily posts, the pinned leaderboard, time-card comments, `!square`, mod tools, triggers, Devvit Rules |
| [Server API and data](api.md) | Every endpoint, every Redis key, validation and data retention |
| [Client engine](client.md) | Rendering, the GPU wash system, water, toys, walking, camera, audio, performance |
| [Assets and tools](assets.md) | Where every model, icon and sound comes from and the scripts that build them |
| [Development](development.md) | Setup, commands, tests, CI, deploying, project layout |

Data files:

- [screenshots/](screenshots/): framed shots of every screen, used by the main README.
- [schedule.json](schedule.json): every day's jobs and colours for a year from launch (`tools/schedule.ts`).
- [banner.webp](banner.webp), [time-card.jpg](time-card.jpg): images used by the README.

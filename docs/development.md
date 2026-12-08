# Development

## Setup

You need:

- Node 24 or newer.
- A Reddit account connected to [Reddit for Developers](https://developers.reddit.com/).

```sh
npm install
npm run login   # once
npm run dev     # live playtest in the dev subreddit from devvit.json
```

## Commands

| Command | Does |
|---|---|
| `npm run dev` | `devvit playtest`: live reload on Reddit |
| `npm run build` | Vite build of the client and server into `dist/` |
| `npm run build:tools` | Build with the `?debug` test hooks, for the `tools/*.py` render scripts |
| `npm run test:types` | `tsc --build` |
| `npm run lint` | ESLint over `src/` |
| `npm run test:unit` | Node test runner over `src/**/*.test.ts` |
| `npm run deploy` | Types, lint, then `devvit upload` |

To install on the game's subreddit:

```sh
npx devvit install RinseGame playrinse
```

## Tests

Unit tests sit next to the code they cover:

| Test | Covers |
|---|---|
| `src/shared/daily.test.ts` | Shift rotation, no repeats day to day, crew goal |
| `src/shared/garden.test.ts` | Plant, water and harvest rules |
| `src/shared/plaza.test.ts` | Tiles, weeks, rates |
| `src/shared/skins.test.ts` | Skin parsing |
| `src/shared/titles.test.ts` | Wash-style titles and style validation |
| `src/client/fan.test.ts` | Fan nozzle orientation |
| `src/client/walk.test.ts` | Walk movement |

CI (`.github/workflows/ci.yaml`) runs types, lint, unit tests and the build on every push and PR to `main`.

## Layout

```
devvit.json        app config: entry points, menu, triggers, scheduler, permissions
src/
  client/          game and splash (Three.js) — see client.md
  server/
    index.ts       Hono app: /api and /internal
    core/post.ts   createPost, postDate
    core/square.ts Town Square comment lines and milestones
    routes/        api, menu, triggers, scheduler
  shared/          code both sides run: daily, garden, plaza, skins, titles, api types
public/            shipped static files: models, thumbs, icons, sfx, plaza, legal pages
tools/             asset and audio build scripts (Blender, Python, Node, shell)
brand/             icon sheets, app icon
sfx_src/, sfx_raw/ audio originals (not shipped)
vendor/            third-party model packs (sources)
site/              landing page source (rinse-game.pages.dev)
docs/              these docs
```

## Adding things

- **A new job**:
  1. Build or convert the model so it has parts, the second UV set and the part-15 tag.
  2. Pack it into `public/models`.
  3. Add it to `DISHES`, `ITEMS`, `CARS` or `XMAS` in `src/shared/daily.ts`.
  4. Render its thumbs (`tools/thumbs.py`) and its reach (`public/models/reach.json`).
  5. Regenerate `docs/schedule.json`.
- **A new skin**: add it to `SKINS` in `src/shared/skins.ts`. The shop picks it up.
- **A new upgrade**: add it to `UPGRADES` in `src/shared/daily.ts`, and update the `/upgrade` kind check and the gun gear in `make_assets.py`.
- **A new seed**: add it to `SEED_KINDS` and `SEEDS` in `src/shared/garden.ts`, plus `plantMesh` in `gardenbed.ts` and an icon.

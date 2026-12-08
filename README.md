![Rinse: a muddy car, bear and toaster on the left, blasted spotless on the right](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/banner.webp)

**A daily pressure-washing game that lives in a Reddit post.** Everyone gets the same filthy jobs each day. Blast them clean, beat the clock, post your time card.

[Play on r/RinseGame](https://www.reddit.com/r/RinseGame/) · [App page](https://developers.reddit.com/apps/playrinse) · [Privacy](https://rinse-game.pages.dev/privacy.html) · [Terms](https://rinse-game.pages.dev/terms.html) · [Credits](https://github.com/YUST777/rinse-daily/blob/main/CREDITS.md)

---

## A look around

![Rinse on a phone: the post in the feed, foaming a Christmas tree, the car round](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/phone.webp)

*On a phone: the post in the feed, the first job, the car.*

| | |
|---|---|
| ![Crew goal sheet: 0 of 10 cleaners, gear 5% off at the goal](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/crew-goal.webp)<br>**Crew goal.** Today's finishers unlock a gear sale for everyone. | ![Today's shift: Christmas Tree, Nutcracker, Family Sedan](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/shift-intro.webp)<br>**Today's shift.** Three jobs, the same for everyone, with their pay. |
| ![Foaming a muddy Christmas tree on the table](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/soap.webp)<br>**Soap.** Foam the whole job; the blue rim shows what's missing. | ![Blasting the dirt off the foamed tree](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/blast.webp)<br>**Blast.** Soaped dirt strips fast; the ring shows progress. |
| ![Spotless Christmas tree with the job-done card, +15 coins](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/job-done.webp)<br>**Job done.** Rinse the suds off, collect the pay, next job. | ![Blasting a clean stripe through the foam on a red sedan](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/car-fixed.webp)<br>**The car.** Pick a part and cut clean stripes through the foam. |
| ![Walk mode: fan nozzle spraying a muddy sedan](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/car-walk.webp)<br>**Walk mode.** WASD and mouse, or thumbs: walk around, jump on the roof, crouch for wheels. | ![End-of-shift timelapse replaying the wash](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/replay.webp)<br>**Timelapse.** Every job goes filthy to spotless again in fast-forward. |
| ![Shift done screen with time, pay, time card and next steps](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/result.webp)<br>**Shift done.** Time, rank, streak, pay and your time card. | ![Today's fastest panel](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/leaderboard.webp)<br>**Today's fastest.** The day's top ten, also pinned as a comment. |
| ![Gear shop with Pressure, Wide nozzle and six washer skins](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/gear-shop.webp)<br>**Gear shop.** Pressure and nozzle upgrades, six washer skins. | ![Overtime round: a muddy soup bowl](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/overtime.webp)<br>**Overtime.** More random jobs after the daily shift, paid up to a cap. |
| ![Garden bed with three seeds planted](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/garden.webp)<br>**Garden.** Drag seeds from your bar onto a plot. | ![Watering a plot; a sprout appears and the toast says It grew](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/garden-water.webp)<br>**Water it.** Mist a plot once a day; three waterings to harvest. |
| ![Town Square from above, the mural 40% revealed](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/town-square.webp)<br>**Town Square.** One muddy plaza for the whole subreddit; wash tiles to reveal the mural. | ![Washing one Town Square tile up close](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/screenshots/square-tile.webp)<br>**One tile.** Each tile is a tiny Soap, Blast, Rinse job. |

More on every system in [docs/](docs/README.md).

## How to play

1. Open today's **Rinse #N** post in [r/RinseGame](https://www.reddit.com/r/RinseGame/) and tap **Start shift**.
2. **Fixed camera** (default, and on a phone held upright): tap a part, then hold on the dirt to spray. Drag to look around, pinch or scroll to zoom.
3. **Walk mode** (the walker button in the HUD, or turn your phone sideways on the car): WASD or the left thumb stick to walk, mouse or right side to look, hold click or **Spray** to spray, Space or **Jump** to hop onto the car, Shift or **Crouch** for the wheels.
4. Each job is **Soap → Blast → Rinse**. Finish all three jobs to clock out.
5. Use the **Garden** and **Square** tabs at the top any time; the shift clock pauses while you're there.

## How a shift works

Every day at 00:00 UTC the app posts a new shift, **Rinse #N**: three jobs, the same for everyone.

1. **A dish:** a plate, a bowl or a mug.
2. **An object:** one of 16, from a teddy bear to an anvil.
3. **A car:** one of five, a different one each day, and the finale.

In December the jobs turn into a holiday event: sleigh bells, cocoa mugs and Santa's sleigh.

Each job goes **Soap → Blast → Rinse**. Foam it, tap a part (hood, roof, wheels…) and blast it until it chimes, then rinse the suds off. The timer runs for the whole shift.

When you clock out, the game replays your wash in fast-forward and makes your **time card**.

![A time card: the car half washed on the left of a diagonal wipe and spotless on the right, with the shift time 3:42, rank #1 of 12, the title Speed Demon and a 4-day streak](https://raw.githubusercontent.com/YUST777/rinse-daily/main/docs/time-card.jpg)

The card is built from your own wash. The left of the wipe is your car at the moment it was half clean, and the right is the finish. Under it sit your time, your rank and a **style title** picked from how you washed:

| Title | Earned by |
|---|---|
| Speed Demon | a top 10% time (5 or more washers that day) |
| Foam Lord | 30% or more of your spraying was soap |
| Sharpshooter | the jet ran for less than half the shift |
| Firehose | everyone else: lots of jet |

Tap **Comment it as you** and the card goes up as your own comment, as a reply under the pinned leaderboard. The button names your account, it only fires when you tap it, and it pays nothing: playing never needs a comment.

## Made for Reddit

- **One post a day, one shared puzzle:** the app posts **Rinse #N** at 00:00 UTC, so the whole subreddit washes the same three jobs and compares in the thread.
- **Leaderboard in the comments:** a pinned comment from the app holds the day's ten fastest, and time cards reply under it.
- **Town Square:** a shared square of dirty tiles the whole subreddit scrubs clean together over the week. Milestones are announced in the thread, and you can comment which tile you cleaned.
- **Plays in the feed:** the splash card shows today's three jobs, and the game opens inside the post on phone and desktop.

## Why come back tomorrow

- **Leaderboard:** the app keeps a pinned comment with the day's ten fastest washers.
- **Streaks:** every day in a row adds to the shift's pay, up to a week.
- **Upgrades:** spend coins on **Pressure** and a **Wide nozzle**, five levels each.
- **Overtime:** after the daily shift, keep washing random jobs. They're paid up to a daily cap and get their own time card.
- **Garden:** every shift brings a seed. Plant it next to the bay, water it once a day, and after three days it's ready. Flowers stay on show around the bay, and tomatoes sell for coins.

## Built during the hackathon

Rinse was started from scratch for Reddit's Game of the Day hackathon. The first commit is from 24 November 2026, after the submission period opened. The code (wash shaders, replay, time cards, garden, Town Square) and the asset and sound pipelines were written in that window. Third-party and AI-generated assets are listed in [CREDITS.md](CREDITS.md).

## Built with

- [Devvit Web](https://developers.reddit.com/): the game runs inside the post. Redis holds times, coins, gardens and wash styles.
- [three.js](https://threejs.org/) with [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) and N8AO ambient occlusion, bundled by [Vite](https://vite.dev/).
- [Hono](https://hono.dev/) for the server routes, in TypeScript end to end.

The dirt is real texture data on the GPU. Each job has a dirt mask, a foam layer and a wetness layer that the jet paints into, so a part is clean when its texels are, not when a timer says so. Every stroke is recorded, which is what makes the replay and the time card possible.

## Project layout

```
src/
  client/   game.html (the game), splash.html (the feed card), three.js scene, wash shaders, time card
  server/   Hono routes: shift results, leaderboard, time card upload, overtime, garden, daily post
  shared/   rules both sides use: the daily schedule, prices, garden, style titles
tools/      asset and sound pipelines (Blender, Python, ElevenLabs)
public/     models, textures, icons, sounds, splash thumbnails
```

## Running it

You need Node 24 or newer and a Reddit account connected to [Reddit for Developers](https://developers.reddit.com/).

```sh
npm install
npm run login     # once: connect the Devvit CLI to your Reddit account
npm run dev       # live playtest in the dev subreddit from devvit.json
```

| Command | What it does |
|---|---|
| `npm run dev` | Playtest on Reddit while you edit |
| `npm run build` | Build the client and server |
| `npm run test:types` | Type-check |
| `npm run lint` | Lint |
| `npm run test:unit` | Unit tests |
| `npm run deploy` | Type-check, lint and upload a new version |
| `npm run launch` | Deploy, then publish for review |

Moderators get two menu items: **Post today's Rinse job** (on the subreddit) and **Reset this Rinse day** (on a post).

Time cards are stored with Reddit's own media upload. The app makes no requests outside Reddit.

## Docs

The full reference for every system is in [docs/](docs/README.md): gameplay, content, economy, garden, Town Square, Reddit integration, server API and data, client engine, assets and development.

## Credits

3D assets come from Kenney (CC0), Quaternius (CC0), Jaks and korveen (CC BY 4.0). Sound effects were made with [ElevenLabs](https://elevenlabs.io) and the music with [Suno](https://suno.com), both on free plans (non-commercial terms) and credited as those terms require, and the icons with ChatGPT image generation. Rinse is free, with no ads or purchases. See [CREDITS.md](CREDITS.md) for each source and its license.

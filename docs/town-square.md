# Town Square

The Town Square is one muddy plaza shared by the whole subreddit for a week. A pixel-art mural (`public/plaza/mural.png`, made by `tools/make_mural.py`) is hidden under the mud. Every tile anyone washes reveals a bit more of it.

| Setting | Value |
|---|---|
| Size | 48 × 48 = 2,304 tiles |
| Pay | 4 coins per tile |
| Pace limit | One tile per player every 8 seconds |
| Week | Starts Monday 00:00 UTC; each week is a fresh, muddy square |
| "Washing now" | Seen in the square in the last 60 seconds |

## Playing

1. Open it from the result screen, the side drawer or the nudge. Mid-shift, the clock pauses.
2. The overview shows the whole square from above. Drag to pan; tap a tile to glide to it.
3. Picking works like a map pin: a frame sits on the tile at the centre of the view, with guide lines along its row and column.
4. On a **muddy** tile, **Wash** dives in. The tile becomes a small job of its own: Soap, Blast, Rinse.
5. On a **clean** tile, **Info** shows who washed it, when, their tile count this week and their public Reddit avatar.
6. When the tile is spotless you're paid, and the view pulls back out.

The header shows the % revealed, how many people are washing now, the tiles washed in the last hour and your time per tile.

## The scene

- The plaza sits out past the back of the bay.
- Around it: snowy townhouses, a clock tower, pines, market stalls, benches and strings of coloured bulbs.
- The light is a low golden-hour sun.
- The town's roughly 1,000 small meshes are merged into one mesh per material, so a phone draws a few dozen batches.

## Reddit side

- **Milestones**: the wash that crosses 10%, 25%, 50%, 75% or 100% posts one app comment on today's post, naming the washer, once per milestone per week.
- **"I washed this tile"**: after washing a tile you can post a comment, as yourself, under the pinned leaderboard. Allowed only for your own tile, at most once an hour.
- **`!square`**: comment `!square` in any Rinse post and the app replies with the square's progress, who's washing, the top washer and your own count. One reply per person per 10 minutes.

## Fairness

- Two players can't claim the same tile: the claim is a `hSetNX` on the tile index.
- Tiles are written in place with `setRange`, so two washes at once never overwrite each other.
- Claims faster than 8 seconds apart are ignored.

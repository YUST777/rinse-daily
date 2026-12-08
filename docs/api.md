# Server API and data

The server is a Hono app (`src/server/index.ts`) on Devvit's Node runtime. Shared request and response types are in `src/shared/api.ts`.

The username always comes from `reddit.getCurrentUsername()`, never from the client. Every number the client sends is treated as untrusted.

## Player endpoints (`/api`)

| Method and path | Body | Does |
|---|---|---|
| `GET /init` | none | Everything the game needs on open: the post's date, whether it's today, username, streak, coins, levels, skins, your result, top ten, share state, saved card URL, a link to today's post (from old posts), garden, square count and who's online |
| `POST /finish` | `{date, seconds, style?}` | Saves the shift. The first finish pays and ranks; replays don't. Gives a seed. Updates the pinned board |
| `POST /recap-part` | `{id, i, data}` | One base64 piece of the time-card JPEG (512 KB each, up to 24 pieces, kept 1 hour) |
| `POST /recap` | `{upload, parts}` | Joins the pieces, checks they make a JPEG, uploads it to Reddit media, saves the URL (7 days) |
| `POST /share` | `{upload?, parts?, overtime?, seconds?}` | Posts the time card as the player's comment under the board, once per shift |
| `POST /overtime` | `{model, seconds}` | Pays one overtime job (capped), sometimes with a seed |
| `POST /garden` | `{act, plot, seed?}` | Plant, water or harvest |
| `POST /upgrade` | `{kind}` | Buys the next Pressure or Wide nozzle level at today's sale price |
| `POST /skin` | `{skin}` | Buys a skin if you don't have it, then equips it |
| `GET /plaza?who=i` | none | Square state: tiles, count, online, rate per hour, your tiles; optionally who washed tile `i` |
| `GET /plaza/tile?i=` | none | Info card: washer, time, their tiles this week, public avatar |
| `POST /plaza` | `{i}` | Claims and pays one tile, and posts a milestone comment if one is crossed |
| `POST /plaza/comment` | `{i}` | "I washed tile x, y" as the player's comment |

## Validation

| Check | Rule |
|---|---|
| Shift time | 15 s ≤ seconds < 2 h, and the date must equal the post's day |
| Shift pay | Paid once: a `SET NX` on the result key decides the first finish, so two racing finishes can't both pay |
| Wash style | Each tool time must be finite and ≥ 0, and no longer than the shift + 5 s. It only picks the title |
| Overtime | Known model only; at least 6 s (20 s for a car) and under 1 h; at most 15 paid jobs a day |
| Upload | id `[a-z0-9]{8,32}`; base64 charset only; ≤ 24 pieces; must start with the JPEG magic number; under 4 MB |
| Share and plaza comment | Locked before posting, unlocked on failure |
| Square tile | Integer from 0 to 2303; 8 s since your last tile; still muddy; claimed with `hSetNX` |
| Spending | Atomic `hIncrBy` that is refunded if the balance goes negative |

## Internal endpoints (`/internal`)

| Path | Called by |
|---|---|
| `/menu/post-create` | Mod menu "Post today's Rinse job" |
| `/menu/reset-day` | Mod menu "Reset this Rinse day" |
| `/triggers/on-app-install` | Install |
| `/triggers/on-comment-create` | Every new comment (`!square`) |
| `/triggers/on-post-delete` | Post deleted |
| `/triggers/on-comment-delete` | Comment deleted |
| `/scheduler/daily-post` | Cron, 00:00 UTC |

## Redis keys

| Key | Type | Holds | Expires |
|---|---|---|---|
| `user:<name>` | hash | `coins`, `last` (last finish date), `streak`, `pressure`, `nozzle`, `skins` (CSV), `skin` | 30 days after the last visit |
| `garden:<name>` | string (JSON) | Plots, seeds, flowers | 30 days after the last visit |
| `day:<date>:times` | zset | username → seconds | 30 days |
| `day:<date>:result:<name>` | string (JSON) | `{seconds, earned}` | 30 days |
| `day:<date>:style:<name>` | string (JSON) | Seconds on jet / soap / rinse | 8 days |
| `day:<date>:recap:<name>` | string | Time-card media URL | 7 days |
| `day:<date>:shared:<name>[:otN]` | string | Share lock | 3 days |
| `day:<date>:ot:<name>` | counter | Overtime jobs today | 2 days |
| `day:<date>:post` | string | Permalink of that day's post | none (dropped with the post) |
| `post:<id>:date` | string | The post's date | none (dropped with the post) |
| `post:<id>:board` | string | Pinned board comment id | none (dropped with the post or comment) |
| `cmt:<commentId>` | string (JSON) | Keys to delete if the comment is deleted | 30 days |
| `up:<name>:<id>:<i>` | string | Upload piece | 1 hour |
| `plaza:<week>` | string | 2,304 chars, `'1'` = washed | 30 days |
| `plaza:<week>:n` | counter | Tiles washed | 30 days |
| `plaza:<week>:who` / `:at` | hash | Tile → washer / time | 30 days |
| `plaza:<week>:by` | hash | Washer → tiles | 30 days |
| `plaza:<week>:m:<p>` | string | Milestone posted | 8 days |
| `plaza:<week>:said:<name>` | string | Tile-comment cooldown | 1 hour |
| `plaza:last:<name>` | string | Last tile time | 1 day |
| `plaza:online` | zset | name → last seen (pruned to 60 s) | rolling |
| `plaza:h:<hour>` | counter | Tiles in that hour | 3 hours |
| `squareReply:<name>` | string | `!square` cooldown | 10 minutes |

## Data retention

- Every profile read refreshes `user:` and `garden:` to 30 days.
- A player who stops visiting is forgotten about 30 days later.
- Day boards and results last 30 days. Cards and styles last about a week.
- Deleting a post or a comment deletes the data tied to it.
- The terms and privacy pages say the same (`public/terms.html`, `public/privacy.html`).

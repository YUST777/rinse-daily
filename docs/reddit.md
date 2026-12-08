# Reddit integration

Rinse is built on Devvit Web 0.15 (`devvit.json`). Its permissions are:

- `redis`
- `media`, used to upload time cards to Reddit's own hosting
- `reddit.asUser: SUBMIT_COMMENT`, used to post comments as the player when they press a button

It has no outside HTTP access.

## Daily posts

- The scheduler task `daily-post` runs at **00:00 UTC** (cron `0 0 * * *`) and posts **"Rinse #N: Job, Job, Car"**.
  - If today's post already exists, the run is skipped, so retries never double-post.
- Installing the app also makes a post (`onAppInstall`).
- Each post stores its date in `postData` and in Redis. An old post always shows its own day.
- The new post is pinned in sticky slot 2, replacing yesterday's (slot 1 is kept for a welcome post). Pinning needs the app to have mod rights; if it fails, it's only logged.

## Pinned leaderboard comment

- The app keeps one comment per post: **Fastest washers: Rinse #N**, a top-ten table and the finisher count.
- It is rewritten on every first finish and distinguished (pinned) when the app can.
- Names are plain text with no `u/`, so edits never ping anyone.

## Time-card comments

**Comment it as you** posts the player's time card as **their own comment** (`runAs: 'USER'`), as a reply under the pinned board:

- A photo (uploaded to Reddit media), then one line, for example: `Rinse #2 · 1:42 · #3 of 25 today · Foam Lord · 4-day streak`.
- If there's no photo, text only.
- One card per day's shift, plus one per overtime shift actually worked.
- It's never automatic and pays nothing.
- If posting fails, the lock is released so the player can retry.
- If the player deletes the comment, the stored card and share lock go with it.

## Other comments

| Comment | By | When |
|---|---|---|
| Leaderboard | App | On every first finish |
| Town Square milestone | App | 10/25/50/75/100% of the week's square |
| `!square` reply | App | When someone comments `!square` (one reply per author per 10 minutes) |
| "I washed tile x, y" | The player | When they press the button (at most once an hour) |

## Moderator menu

| Item | Where | Does |
|---|---|---|
| Post today's Rinse job | Subreddit | Makes today's post now and opens it |
| Reset this Rinse day | A Rinse post | Clears that day's times, cards, recaps and styles; rewrites the board empty. Coins, streaks and gardens stay |

## Triggers

| Trigger | Does |
|---|---|
| `onAppInstall` | Makes the first post |
| `onCommentCreate` | Answers `!square` |
| `onPostDelete` | If it was the day's own post, deletes that day's times, results, cards and styles; always drops the post's date and board keys |
| `onCommentDelete` | Drops the time card and share lock tied to that comment; forgets the board comment if it was deleted |

## Devvit Rules checklist

- Comments as the user only on an explicit button press. No rewards for commenting.
- All media stays on Reddit (`media.upload`). The app makes no outside requests.
- Deleted posts and comments take their stored data with them.
- Player data expires about 30 days after the last visit (see [API and data](api.md#data-retention)).
- Terms, Privacy, Report a problem (modmail to r/RinseGame) and Credits links are in the game footer. They open with `navigateTo`, because the frame blocks plain links.
- `devvit publish` is not run for the hackathon. The app is installed on r/RinseGame.

## Links

- App: <https://developers.reddit.com/apps/playrinse>
- Subreddit: <https://www.reddit.com/r/RinseGame/>
- Terms: <https://rinse-game.pages.dev/terms.html>
- Privacy: <https://rinse-game.pages.dev/privacy.html>

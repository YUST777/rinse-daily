# Gameplay

Rinse is a daily pressure-washing game. Every day at 00:00 UTC a new post goes up with that day's **shift**: three dirty jobs, the same for everyone. You clean them as fast as you can, your time goes on the post's leaderboard, and you can post a time card as your own comment.

## The post (splash)

The post in the feed is a light inline view (`src/client/splash.*`). It shows:

- **Shift #N** and the date.
- Today's car, dirty and spotless, in today's paint (real in-game shots from `public/thumbs`).
- The three jobs as chips.
- Your result if you've played ("Done in 1:42 · #3 of 25"), or how many have finished, or "Be the first to finish today".
- The fastest time today and who set it.
- Town Square progress: "% revealed · N washing now".
- **Start shift** (or **See your shift**) opens the full game.

An older post shows its own day, never today's. The day comes from `postData.date`, set when the post was made.

## The intro sheet

Before the shift starts:

- **Crew goal**: how many people finished today and the next milestone. Each milestone puts gear on sale for everyone (see [economy](economy.md#crew-goal-sale)).
- **Today's shift**: the day number and the three jobs.
- **Go** starts the clock.
- Footer: Terms, Privacy, Report a problem, Credits.

## A shift

Three rounds, smallest to biggest:

1. A **dish** (or a December object): on the table by the sink.
2. A **small object**: toaster, radio, teddy bear, anvil and so on.
3. A **vehicle** on the wash pad.

The timer runs across the whole shift. It stops while you visit the garden or the square mid-shift.

### Three steps per job

Each job goes **Soap → Blast → Rinse**. The nozzle colour shows the tool: blue soap, red blast, green rinse.

| Step | What you do | Done when |
|---|---|---|
| **Soap** | Foam the whole job | 75% of the surface has foam |
| **Blast** | Pressure-wash the dirt off, part by part | Every part is clean (a part snaps to 100% with 8% dirt left, so there's no pixel hunting) |
| **Rinse** | Wash the soap off | Under 10% foam is left |

- Soap makes blasting much faster. Foamed areas strip dirt 16× faster than bare water.
- A blue outline marks the work left: missing foam in Soap, dirt in Blast, leftover foam in Rinse.
- Dirt has three layers: a grime coat, mud (or sauce on dishes) and tar (or burnt crust on dishes). Each comes off at its own speed.
- Tiny leftover specks melt by themselves for 5 seconds after you spray.

### Parts

Jobs are split into parts (doors, hood, roof, wheels, windows; a dish's rim and bowl). The **Parts** panel lists each part's progress. Tap a part to fly the camera to it. Each finished part gives a chime and a small coin pop. That coin pop is a preview: the server pays the real total at the end.

### Stars

Each job gives five stars, one per 20% of progress. Soap counts for the first 20%, Blast for the next 70% and Rinse for the last 10%.

## Controls

There are two modes. The toggle sits in the HUD and is remembered on the device.

**Fixed camera** (default for dishes and objects, and on a phone held upright):

- Tap or click a part, then hold on the dirt to spray.
- Drag off the job to orbit. Pinch or scroll to zoom.
- When a part is spotless and you let go, the camera flies to the next unfinished part.

**Walk mode** (the car round):

| Desktop | Phone (landscape) |
|---|---|
| WASD: walk | Left thumb joystick |
| Mouse or drag: look | Drag the right side |
| Hold click: spray | Hold **Spray** |
| Space: jump (onto the hood, then the roof) | **Jump** |
| Shift (hold) or C: crouch, for the wheels | **Crouch** |

- The first car you ever wash shows a one-time card explaining the walk controls.
- Spraying only starts on the job or a toy. Aiming at the ground or the sky gives a "wrong" buzz, shakes the reticle and shows a hint. Once the water runs it stays on, even past an edge.
- Reddit's frame can refuse pointer lock. The cursor then hides, mouse movement turns the view, and resting the mouse near an edge keeps turning.

The **fan nozzle** turns itself: the spray stripe stays across your sweep, so every pass cuts the widest path.

### Toys

A beach ball, a rubber duck, a bucket, two cones and a sponge sit on the pad. The jet can knock them around. They are only for fun and don't count towards progress.

## End of shift

1. **Replay**: every job goes from filthy to spotless again in fast-forward while the camera circles it. You can skip it.
2. **Time card**: a 1200×758 photo of your car, half mid-wash and half spotless, over a band with your time, rank, title and streak. It is made during the replay; skipping still makes it.
3. **Result**: time, rank among today's finishers, streak and coins earned.

From the result screen:

- **Comment it as you** posts the time card as your own comment (once per shift; see [Reddit](reddit.md#time-card-comments)).
- **Today's fastest**: the top ten.
- **Gear shop**, **Garden**, **Town Square**.
- **Overtime**: another shift for coins (see [economy](economy.md#overtime)).
- On an older post, a link to today's post.

### Wash-style titles

The game logs the seconds you spent on each tool. One title is picked per shift (`src/shared/titles.ts`):

| Title | When |
|---|---|
| Speed Demon | Top 10% today (at least 5 finishers) |
| Foam Lord | Soap was 30% or more of your spray time |
| Sharpshooter | The jet ran for half the shift or less |
| Firehose | Anything else |

## Replays and older posts

- Your first finish of a day's shift is the one that counts: time, rank and pay.
- Replaying the same post is allowed but changes nothing.
- An older day's post still ranks you on that day's board and pays that day's coins (with no streak). It pays nothing once its results are older than 30 days.

## Nudges and hints

- Slide-in nudges appear only between jobs, never mid-wash, and each shows once a day: the crew goal sale and the Town Square.
- A tour of the garden runs the first time you walk over.

## Sound button

Always on screen: full, low, off. Audio pauses when the app goes to the background.

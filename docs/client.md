# Client engine

The client is Three.js, built by Vite. There are two entry points (`devvit.json`):

- `splash.html` / `splash.ts`: the inline post view. It is light, with no 3D.
- `game.html` / `game.ts`: the full game, opened with `requestExpandedMode`.

## Files

| File | Role |
|---|---|
| `game.ts` | The game: loading, rounds, stages, camera director, input, walk mode, garden and square scenes, overtime, shop, end replay, main loop |
| `ui.ts` | Every DOM change: HUD, toasts, panels (board, shop, garden, parts), result screen, nudges |
| `wash.ts` | `Washable`: the GPU dirt, foam and wet system on a model |
| `spray.ts` | The visible water: jet, mist, droplets, splashes, soap blobs |
| `fan.ts` | The fan nozzle that turns its stripe across your sweep |
| `walk.ts` | `Walker`: first-person movement over a height field |
| `props.ts` | Pad toys and their small impulse physics |
| `scenery.ts` | Sky shader, lawn, wash bay, street, scattered nature |
| `gardenbed.ts` | Garden bed, plants per stage, flower pots |
| `plaza.ts` | Town Square: instanced tiles and mud, houses, decorations |
| `card.ts` | Builds the time-card photo |
| `sfx.ts` | All audio |
| `seedIcons.ts` | Seed icon HTML |
| `game.css`, `splash.css` | Styles |

## Wash system (`wash.ts`)

All dirt state lives in textures in the model's second UV set:

| Texture | Format | Channels |
|---|---|---|
| mask | RGBA8, 512² (the car gets more) | R grime coat, G mud or sauce, B tar or crust, A part id |
| foam | RGBA8 | R foam amount |
| wet | half float, 256² | R time each spot was last sprayed (wet sheen) |

1. **Initial dirt** is generated on the GPU from noise. Cars get road film, mud low down and tar splats. Dishes get grease, sauce on the eating side and burnt crust.
2. **Spraying** is a GPU pass. It draws the mesh flat in UV space and edits every texel near the jet in 3D, so strokes cross UV seams.
3. **Soap** sets per-layer strength in a 32 : 16 : 8 ratio (coat : mud : tar). Bare water is 2 : 1 : 0.5.
4. **Dilate passes** fill texels just outside UV islands, so edges never show dirty or half-foamed seams.
5. **Auto dirt removal**: dirt islands smaller than 16 texels erode for 5 s after spraying.
6. **Progress** comes from reading the textures back a few times a second, per part.
   - A texel is dirty above 0.25.
   - A part snaps clean at 8% dirt left.
   - Faces no camera can see (part id 15) are ignored.

`public/models/reach.json` holds the share of each part a jet can actually reach, so progress is fair on awkward parts.

## Spraying

- **Hit test**: five rays (the centre plus four around it) give a hit rate. A Schmitt trigger with 0.1 jitter stops the beam flickering at edges.
- **Strength** fades with distance: full up close, nothing at the edge of the range.
- **Footprint**: the radius comes from the nozzle (Wide nozzle upgrade). The fan stripe is aligned to your sweep.
- **Water** (`spray.ts`): a tapered turbulent jet inside a mist sheath, droplets that fly to the target, splashes that bounce off, and soap blobs. Each look has one CPU-simulated particle pool.
- **Particle tint** follows the dirt layer being removed.
- **Toys** (`props.ts`): each toy is a few spheres on the pad, with bounce, friction, spin from off-centre hits and sleep once settled. A spring herds strays back into shot.

## Camera and movement

- **Fixed mode**: `OrbitControls` with a camera director. It frames one whole part, flies between parts, and gives a fixed close-up for dishes.
- **Walk mode** (`walk.ts`):
  - Walk speed 2.6 m/s; crouch halves it.
  - Eye height 1.62 m standing, 0.99 m crouched.
  - Steps up to 0.4 m; jumps 1.2 m (with coyote time) onto the hood, then the roof.
  - The ground is a height field: the pad, the table top and the car's body from a down-ray.
  - Taller things block you and you slide along them.
- **Scene swaps** (garden, square) fly up into the sky behind a warm fade.

## Rendering

**Desktop pipeline:**

1. N8AO ambient occlusion. It is loaded separately, so phones never download it.
2. Blue outline on the current job.
3. Light bloom.
4. Colour grade.
5. SMAA antialiasing.

**Low tier** (phones, 4 or fewer cores, no GPU): one 4× MSAA render plus the colour grade only, fewer particles and a lower pixel ratio.

**Software rendering** (no GPU): pixel ratio 0.75.

**Dynamic resolution**: under about 42 fps over 2 s, the pixel ratio drops in 0.25 steps.

Reflections come from the game's own sky shader, not a downloaded HDR. One sun casts shadows.

**Models** ship meshopt-compressed, quantized and gzipped (`.glb.gz`). They are unzipped in the browser unless the CDN already decoded them.

If the GPU context is lost (common when a phone switches apps), the game reloads.

## Audio (`sfx.ts`)

A spray moment plays three layers:

1. A nozzle loop for the tool: `soap_loop`, `blast_loop` or `rinse_loop`.
2. A material loop for what's being hit: `hit_ceramic`, `hit_metal`, `hit_glass`, `hit_rubber` or `hit_plush`.
   - Dishes sound ceramic.
   - On cars it depends on the part: body is metal, windows are glass, tyres are rubber.
3. Accents from one sprite file (`oneshots.mp3` + `oneshots.json`):
   - bubble, button, chunk_pop, clean_squeak, coin, drips, foam_attack
   - footstep, grime_crackle, invalid, jump, land, land_metal, milestone
   - part_done, popup, purchase, round_done, rustle, shift_done, shine_sweep
   - soap_dissolve, sparkle, spray_start, spray_stop, star, start_job, step_metal, tick

Other audio rules:

- Part chimes climb a pentatonic scale.
- The music loops under everything and ducks while spraying. A quiet ambience bed plays too.
- Audio starts on the first tap (a browser rule) and pauses in the background.
- If a sample fails to load, a synthesized fallback plays.

## Local storage keys

| Key | Holds |
|---|---|
| `rinse-wallet` | Offline wallet |
| `rinse.controls2` | Walk or fixed preference |
| `rinse.walkHelp` | Walk card seen |
| `rinse.nudge.<id>.<date>` | Nudge shown today |
| `rinse.crewOff.<date>` | Last sale toast shown |
| Time card | Kept for one day, so it survives closing the post |

## Test hooks

`?debug` hooks (skip-ahead, thumbnail renders) exist only in `npm run build:tools` builds, which the `tools/*.py` scripts use. The shipped build has none.

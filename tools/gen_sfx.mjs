// Generates Rinse's sound effects with the ElevenLabs Sound Effects API.
// Run: node tools/gen_sfx.mjs ../.env          (key line: elevenlabs=...)
// Writes public/sfx/<name>.mp3 and skips files that already exist, so re-runs
// only fill gaps. Delete a file to regenerate it.
import fs from 'node:fs';
import path from 'node:path';

const LOOP = 'seamless loop, constant steady energy, no fade-in or fade-out, dry close recording, no music';
const SOFT = 'warm and rounded, rolled-off soft top end, no harsh hiss, no white noise, relaxing ASMR';

// name, prompt, seconds, loop. `name_N` files are variants the engine picks at random.
const v = (name, n, prompt, seconds) => Array.from({ length: n }, (_, i) => [`${name}_${i + 1}`, prompt, seconds, false]);
const SOUNDS = [
  // Spray: long loops so the repeat point is hard to hear; low-mid body, not hiss.
  ['blast_loop', `Close-up pressure washer jet blasting a wet surface, deep full-bodied rushing water with chunky low-mid splatter and drumming droplets, ${SOFT}, ${LOOP}`, 10, true],
  ['rinse_loop', `Close-up heavy rain shower of water from a garden hose splashing onto a car roof, full wet splashing and dense water drumming, ${LOOP}`, 10, true],
  ['soap_loop', `Close-up thick wet shaving foam being sprayed out of a can, dense creamy squishing, fizzing bubbles and wet squelch, ${LOOP}`, 10, true],
  // Water hitting materials (quiet bed under the nozzle loop)
  ['hit_ceramic', `Close-up kitchen tap water splashing loudly onto a ceramic plate in a sink, wet splashing and dripping, ${LOOP}`, 8, true],
  ['hit_metal', `Water jet drumming on a car door panel, soft hollow drumming patter and sheeting water, ${SOFT}, ${LOOP}`, 8, true],
  ['hit_glass', `Close-up water hose spraying onto a glass window, wet splashing and water sheeting down the glass, ${LOOP}`, 8, true],
  ['hit_rubber', `Water spraying a rubber tyre, dull damp thuds and muffled splash with runoff, ${SOFT}, ${LOOP}`, 8, true],
  // Trigger
  ...v('spray_start', 3, 'Soft click of a spray gun trigger and water whooshing on, rounded gentle onset, no hiss, one-shot', 0.6),
  ...v('spray_stop', 3, 'Spray gun trigger released, water cuts off with a soft puff and a couple of drips, gentle, one-shot', 0.6),
  // Foam
  ['foam_attack', 'Soft juicy burst of thick foam out of a foam cannon, creamy pfff-blup, rounded, one-shot', 0.5, false],
  ...v('soap_dissolve', 3, 'Soap suds gently fizzing and melting away under water, soft micro-bubble crackle, calm short decay', 1.2),
  ...v('bubble', 6, 'One soft wet soap bubble pop, tiny round liquid bloop, cute and gentle, ultra clean micro sound', 0.5),
  // Satisfying cleaning cues
  ...v('grime_crackle', 4, 'Short wet crackle of caked mud flaking off under a water jet, satisfying chunky gritty splatter, close-up ASMR, one-shot', 0.6),
  ...v('clean_squeak', 4, 'Short squeaky-clean squeak of a finger on wet glossy clean paint, bright satisfying, ASMR, one-shot', 0.5),
  // World and body: the bay around you, your feet, your landing, the water you leave behind.
  ['ambience', 'Calm sunny suburban backyard daytime ambience, gentle songbirds, soft breeze in leaves, very distant light traffic hum, no voices, no music, seamless loop, constant level', 20, true],
  ['hit_plush', `Water spraying onto a soaked plush teddy bear, soft fabric soaking squish and muffled wet splashes, ${SOFT}, ${LOOP}`, 8, true],
  ...v('footstep', 4, 'Single sneaker footstep on wet concrete, soft scuff with a tiny splash, close, one-shot', 0.5),
  ...v('step_metal', 3, 'Single sneaker footstep on a car roof, soft hollow metallic thump, close, one-shot', 0.5),
  ...v('jump', 2, 'Quick sneaker push-off scuff and a light body whoosh for a small jump, no voice, one-shot', 0.5),
  ...v('land', 2, 'Landing from a small jump onto wet concrete, two sneakers thud with a little splash, one-shot', 0.5),
  ...v('land_metal', 2, 'Landing from a small jump onto a car roof, hollow metal thump with a soft flex pop, one-shot', 0.6),
  ...v('drips', 3, 'A few water drips falling off a freshly washed surface onto wet concrete, gentle trickle and drops, one-shot', 1.5),
  ...v('rustle', 2, 'Short soft clothing rustle of a person crouching down, fabric movement, close, one-shot', 0.5),
  ...v('coin', 3, 'Bright little coin clink pickup, cheerful and satisfying, UI one-shot', 0.5),
  ...v('chunk_pop', 4, 'Juicy wet thwip of a thick layer of mud peeling off and popping away under a water jet, satisfying sticky release, close-up ASMR, one-shot', 0.5),
  ...v('sparkle', 3, 'Tiny bright glint twinkle, short crystalline shimmer ting, clean shiny sparkle, gentle, one-shot', 0.7),
  ['milestone', 'Short bright ascending three-note marimba run with a soft sparkle, playful progress reward, UI one-shot', 0.9, false],
  ['shine_sweep', 'Glossy shimmering whoosh of light gliding across polished chrome, rising sparkling sheen with soft chimes, satisfying reveal', 1.8, false],
  // Rewards
  ...v('part_done', 3, 'Soft satisfying kalimba and marimba ding, single warm bell-like note with short sparkle, gentle UI reward', 0.9),
  ['round_done', 'Rich uplifting completion chime, two-note ascending warm crystal bell chord with gentle sparkle, gratifying reward stinger', 1.3, false],
  ['shift_done', 'Grand satisfying job-finished celebratory chime chord, warm resonant marimba, shimmering bells and gentle uplifting swell, payoff stinger', 2.5, false],
  ['purchase', 'Satisfying digital checkout chime, crisp coin clink blended with warm positive confirmation ding, UI reward', 0.7, false],
  // UI
  ...v('button', 2, 'Clean modern UI button click, soft rounded woody pop tap, gentle', 0.5),
  ['start_job', 'Confident affirmative start button press, deeper tactile click layered with a warm subtle water-drop whoosh, UI one-shot', 0.6, false],
  ['popup', 'Friendly soft UI popup bubble whoosh, gentle upward pitch pop with airy tail', 0.5, false],
  ['invalid', 'Soft muted low double thud UI error sound, polite dull wooden bonk-bonk, non-jarring', 0.5, false],
  ...v('tick', 2, 'Tiny soft wooden click for selecting an item, tactile detent, gentle', 0.5),
  ['star', 'Bright glockenspiel star reward chime, three quick ascending notes with sparkle, clear, game UI reward sound', 0.8, false],
];

const envFile = process.argv[2] ?? '../.env';
const key = fs
  .readFileSync(envFile, 'utf8')
  .split('\n')
  .map((l) => l.match(/^\s*elevenlabs\s*=\s*"?([^"\s]+)"?/))
  .find(Boolean)?.[1];
if (!key) throw new Error(`no "elevenlabs=" line in ${envFile}`);

const out = path.resolve('public/sfx');
fs.mkdirSync(out, { recursive: true });

async function gen(name, text, seconds, loop) {
  const file = path.join(out, `${name}.mp3`);
  if (fs.existsSync(file) || fs.existsSync(path.resolve('sfx_src', `${name}.mp3`))) return `skip ${name}`; // sfx_src holds the originals
  const body = { text, duration_seconds: seconds, prompt_influence: 0.5, model_id: 'eleven_text_to_sound_v2', ...(loop ? { loop: true } : {}) };
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (r.ok) {
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
      return `ok   ${name} (${fs.statSync(file).size} B)`;
    }
    const msg = (await r.text()).slice(0, 300);
    if (r.status === 429 || r.status >= 500) {
      await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
      continue;
    }
    return `FAIL ${name}: ${r.status} ${msg}`;
  }
  return `FAIL ${name}: retries exhausted`;
}

// A few at a time: polite to the API, still quick.
for (let i = 0; i < SOUNDS.length; i += 3) {
  const batch = await Promise.all(SOUNDS.slice(i, i + 3).map((s) => gen(...s)));
  batch.forEach((l) => console.log(l));
}

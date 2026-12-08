import { Hono } from 'hono';
import { context, media, redis, reddit, settings } from '@devvit/web/server';
import type { FinishRequest, FinishResponse, RecapResponse, ShareResponse, Top, GardenRequest, GardenResponse, InitResponse, Levels, OvertimeRequest, OvertimeResponse, Result, UpgradeRequest, UpgradeResponse, SkinRequest, SkinResponse, PlazaRequest, PlazaResponse, TileInfo } from '../../shared/api';
import { MIN_TILE_S, ONLINE_S, PLAZA_N, TILE_PAY, hourRate, isClean, isTile, plazaWeek } from '../../shared/plaza';
import { applyGarden, readGarden, seedDrop, type SeedKind } from '../../shared/garden';
import { OVERTIME_CAP, OVERTIME_MODELS, UPGRADES, crewGoal, dayKey, saleCost, overtimePay, shiftFor } from '../../shared/daily';
import { postDate } from '../core/post';
import { crossed, milestoneLine, plazaKey, squareLine } from '../core/square';
import { pickTitle, styleOf } from '../../shared/titles';
import { SKINS, isSkin, ownedSkins } from '../../shared/skins';

type ErrorResponse = { status: 'error'; message: string };

export const api = new Hono();

const timesKey = (date: string) => `day:${date}:times`; // zset: username -> seconds
const resultKey = (date: string, user: string) => `day:${date}:result:${user}`;
const userKey = (user: string) => `user:${user}`; // hash: last, streak, coins, pressure, nozzle

const gardenKey = (user: string) => `garden:${user}`;
// Coins only ever move by atomic deltas (several routes pay at once); a spend that would go
// below zero is put back. Returns the new balance, or null if they couldn't afford it.
async function spend(user: string, cost: number) {
  const left = await redis.hIncrBy(userKey(user), 'coins', -cost);
  if (left >= 0) return left;
  await redis.hIncrBy(userKey(user), 'coins', cost);
  return null;
}
async function giveSeed(user: string): Promise<SeedKind> {
  const g = readGarden(await redis.get(gardenKey(user)));
  const seed = seedDrop(Math.random());
  g.seeds[seed] = (g.seeds[seed] ?? 0) + 1;
  await redis.set(gardenKey(user), JSON.stringify(g));
  return seed;
}

const sharedKey = (date: string, user: string) => `day:${date}:shared:${user}`;
const recapKey = (date: string, user: string) => `day:${date}:recap:${user}`; // public URL of the time card photo
const styleKey = (date: string, user: string) => `day:${date}:style:${user}`; // JSON Style: seconds on each tool (shared/titles.ts)
// A recap saved before the photo card (a .gif) can't go in an image comment: treat it as missing.
const photoUrl = (u: string | undefined) => (u && !/\.gif(\?|$)/i.test(u) ? u : undefined);
const boardKey = (postId: string) => `post:${postId}:board`; // id of the app's pinned leaderboard comment
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function topTen(date: string): Promise<Top[]> {
  const rows = await redis.zRange(timesKey(date), 0, 9, { by: 'rank' });
  return rows.map((r) => ({ user: r.member, seconds: r.score }));
}

// The app's own comment on the post: today's top ten, pinned, rewritten on every finish.
// Names are plain text (no u/ prefix) so edits never ping anyone.
async function updateBoard(postId: string, date: string) {
  const [top, n] = await Promise.all([topTen(date), redis.zCard(timesKey(date))]);
  const rows = top.map((t, i) => `| ${i + 1} | ${t.user} | ${clock(t.seconds)} |`).join('\n');
  const text = `**Fastest washers: Rinse #${shiftFor(date).day}**\n\n| # | Washer | Time |\n|--:|:--|--:|\n${rows}\n\n*${n} washer${n === 1 ? '' : 's'} clocked out. Play the post, then share your time card in the comments.*`;
  const id = await redis.get(boardKey(postId));
  if (id) {
    const comment = await reddit.getCommentById(id as `t1_${string}`);
    await comment.edit({ text });
    return;
  }
  const comment = await reddit.submitComment({ id: postId as `t3_${string}`, text, runAs: 'APP' });
  await redis.set(boardKey(postId), comment.id);
  await comment.distinguish(true).catch(() => {}); // pinning needs mod rights; the board still works unpinned
}

// Moderator tool (post menu): wipe a day's times, cards and recaps so it can be played
// fresh. Coins, streaks and gardens stay; the pinned board is rewritten empty.
export async function resetDay(postId: string) {
  const date = await postDate(postId);
  const users = (await redis.zRange(timesKey(date), 0, -1, { by: 'rank' })).map((r) => r.member);
  await Promise.all(users.flatMap((u) => [redis.del(resultKey(date, u)), redis.del(sharedKey(date, u)), redis.del(recapKey(date, u)), redis.del(styleKey(date, u))]));
  await redis.del(timesKey(date));
  await updateBoard(postId, date);
  return { date, users: users.length };
}

const yesterday = (date: string) => dayKey(Date.parse(date + 'T00:00:00Z') - 86400000);

async function profile(user: string, today: string) {
  const h = await redis.hGetAll(userKey(user));
  const alive = h.last === today || h.last === yesterday(today);
  const levels: Levels = { pressure: Number(h.pressure ?? 0), nozzle: Number(h.nozzle ?? 0) };
  const skins = ownedSkins(h.skins);
  const skin = isSkin(h.skin) && skins.includes(h.skin) ? h.skin : 'classic';
  return { streak: alive ? Number(h.streak ?? 0) : 0, coins: Number(h.coins ?? 0), levels, skins, skin, last: h.last };
}

api.get('/init', async (c) => {
  const { postId } = context;
  if (!postId) return c.json<ErrorResponse>({ status: 'error', message: 'postId missing' }, 400);
  const [date, username] = await Promise.all([postDate(postId), reddit.getCurrentUsername()]);
  const today = dayKey();
  const [finishers, saved, me, garden, top, shared, recap, todayPost, plazaN, plazaOnline] = await Promise.all([
    redis.zCard(timesKey(date)),
    username ? redis.get(resultKey(date, username)) : Promise.resolve(undefined),
    username ? profile(username, today) : Promise.resolve(null),
    username ? redis.get(gardenKey(username)) : Promise.resolve(undefined),
    topTen(date),
    username ? redis.get(sharedKey(date, username)) : Promise.resolve(undefined),
    username ? redis.get(recapKey(date, username)).then(photoUrl) : Promise.resolve(undefined),
    redis.get(`day:${today}:post`),
    redis.get(`${plazaKey(plazaWeek())}:n`),
    redis.zCard('plaza:online'),
  ]);
  // Posts made before the link was saved: today's post records itself the first time it's opened.
  if (date === today && !todayPost) void reddit.getPostById(postId).then((p) => redis.set(`day:${today}:post`, p.permalink)).catch(() => {});
  let result: Result | null = null;
  if (saved && username) {
    const rank = await redis.zRank(timesKey(date), username);
    const s = JSON.parse(saved) as { seconds: number; earned: number };
    result = { ...s, rank: (rank ?? 0) + 1, finishers, streak: me?.streak ?? 0 };
  }
  return c.json<InitResponse>({
    type: 'init',
    date,
    today: date === today,
    username: username ?? null,
    streak: me?.streak ?? 0,
    finishers,
    coins: me?.coins ?? 0,
    levels: me?.levels ?? { pressure: 0, nozzle: 0 },
    skins: me?.skins ?? ['classic'],
    skin: me?.skin ?? 'classic',
    result,
    garden: readGarden(garden),
    top,
    shared: !!shared,
    recap: recap ?? null,
    todayPost: date === today ? null : (todayPost ?? null),
    plaza: { count: Number(plazaN ?? 0), online: plazaOnline },
  });
});

api.post('/finish', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to save your shift' }, 401);
  const body = await c.req.json<FinishRequest>();
  const today = dayKey();
  const { postId } = context;
  // Any Rinse post counts on its own day's board; only today's builds the streak.
  const day = postId ? await postDate(postId) : today;
  const seconds = Number(body.seconds);
  // Untrusted client numbers: reject impossible shifts.
  if (body.date !== day || !(seconds >= 15 && seconds < 7200)) {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid shift' }, 400);
  }
  const key = timesKey(day);
  // The result key is the gate: two finishes racing can't both pay.
  const first = await redis.set(resultKey(day, username), JSON.stringify({ seconds, earned: 0 }), { nx: true });
  const existing = first ? null : await redis.get(resultKey(day, username));
  const me = await profile(username, today);
  let earned = 0;
  let coins = me.coins;
  let seed: SeedKind | null = null;
  if (first) {
    seed = await giveSeed(username); // every finished shift brings a seed for the garden
    // First finish of each day's shift counts and pays; replays don't.
    const pay = shiftFor(day).rounds.reduce((s, r) => s + r.coins, 0);
    if (day === today) {
      const streak = me.last === yesterday(today) ? me.streak + 1 : me.last === today ? me.streak : 1;
      earned = pay + Math.min(streak, 7) * 5; // streak bonus, capped at a week
      await redis.hSet(userKey(username), { last: today, streak: String(streak) });
    } else earned = pay; // a past day: its pay, no streak
    coins = await redis.hIncrBy(userKey(username), 'coins', earned);
    await redis.zAdd(key, { member: username, score: seconds });
    await redis.set(resultKey(day, username), JSON.stringify({ seconds, earned }));
    const style = styleOf(body.style, seconds); // untrusted and cosmetic: only the title reads it
    if (style) await redis.set(styleKey(day, username), JSON.stringify(style), { expiration: new Date(Date.now() + 8 * 86400_000) });
  }
  const saved = JSON.parse(existing ?? JSON.stringify({ seconds, earned })) as { seconds: number; earned: number };
  const [rank, finishers, after] = await Promise.all([redis.zRank(key, username), redis.zCard(key), profile(username, today)]);
  if (first && postId) await updateBoard(postId, day).catch((e: unknown) => console.error('board', e)); // never blocks the result
  return c.json<FinishResponse>({
    type: 'finish',
    coins,
    seed,
    result: { ...saved, rank: (rank ?? 0) + 1, finishers, streak: after.streak },
    top: await topTen(day),
  });
});

const IMAGE_MAX = 4 * 1024 * 1024; // data-URL characters; a card is ~200 KB, media.upload takes up to 20 MB
// ---- Time card transfer. Big requests may never reach the server, so the game sends the
// photo in pieces; the server joins them, keeps the file in a public
// Supabase Storage bucket, and Reddit imports it from there for the comment. With no bucket
// configured (settings below) it falls back to Reddit's own upload.
const PART = 512 * 1024; // base64 characters per piece
const MAX_PARTS = 24;
const partKey = (user: string, id: string, i: number) => `up:${user}:${id}:${i}`;
api.post('/recap-part', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to save your recap' }, 401);
  const { id, i, data } = await c.req.json<{ id?: unknown; i?: unknown; data?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  if (typeof id !== 'string' || !/^[a-z0-9]{8,32}$/.test(id) || typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= MAX_PARTS || typeof data !== 'string' || data.length > PART || !/^[A-Za-z0-9+/=]*$/.test(data)) {
    return c.json<ErrorResponse>({ status: 'error', message: 'bad piece' }, 400);
  }
  await redis.set(partKey(username, id, i), data, { expiration: new Date(Date.now() + 3600_000) });
  return c.json({ type: 'part', ok: true });
});
// The joined photo as a data URL, or null if a piece is missing or it isn't a JPEG.
async function takeUpload(user: string, id: unknown, n: unknown): Promise<string | null> {
  if (typeof id !== 'string' || typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_PARTS) return null;
  const keys = Array.from({ length: n }, (_, i) => partKey(user, id, i));
  const parts = await redis.mGet(keys);
  if (parts.some((p) => p === null || p === undefined)) return null;
  await Promise.all(keys.map((k) => redis.del(k)));
  const b64 = parts.join('');
  return b64.startsWith('/9j/') && b64.length < IMAGE_MAX ? `data:image/jpeg;base64,${b64}` : null; // JPEG magic FF D8 FF
}
// Keeps the photo and returns its public URL: Supabase Storage when configured, else Reddit media.
// The key is the project's anon key; a storage policy lets it only add new files to the
// bucket (no overwrite, read or delete), so each upload gets its own name.
async function storeImage(dataUrl: string, name: string): Promise<string> {
  // Devvit Rules: no usernames off-platform, so the file name is a hash of it.
  const [dir, file] = name.split('/');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(file))).toString('hex').slice(0, 16);
  const path = `${dir}/${hash}-${Date.now().toString(36)}.jpg`;
  const [base, key, bucket] = await Promise.all([settings.get<string>('supabaseUrl'), settings.get<string>('supabaseKey'), settings.get<string>('supabaseBucket')]);
  const reddit = async () => (await media.upload({ url: dataUrl, type: 'image' })).mediaUrl;
  if (!base || !key) return reddit();
  const root = base.replace(/\/+$/, '');
  const b = bucket || 'recaps';
  // Supabase until Reddit approves its domain for fetch (devvit.json http.domains) fails
  // with PERMISSION_DENIED: then Reddit's own upload.
  try {
    const res = await fetch(`${root}/storage/v1/object/${b}/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, apikey: key, 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000' },
      body: Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'),
    });
    if (!res.ok) throw new Error(`supabase upload ${res.status}: ${await res.text()}`);
    return `${root}/storage/v1/object/public/${b}/${path}`;
  } catch (e) {
    console.error('supabase store, using reddit media', e instanceof Error ? e.message : e);
    return reddit();
  }
}
// Reddit-hosted copy for the photo in a comment (comments only embed Reddit media).
const redditImage = (url: string) =>
  /^https:\/\/([a-z0-9-]+\.)*redd\.it\//.test(url)
    ? Promise.resolve(url)
    : media
        .upload({ url, type: 'image' })
        .then((u) => u.mediaUrl)
        .catch((e: unknown) => (console.error('reddit import of recap', e), null));

// Time card photo, saved as soon as the game has made it (no comment is made here), so Post still
// has it after the player closes and comes back.
api.post('/recap', async (c) => {
  const { postId } = context;
  const username = await reddit.getCurrentUsername();
  if (!username || !postId) return c.json<ErrorResponse>({ status: 'error', message: 'log in to save your recap' }, 401);
  const date = await postDate(postId);
  if (!(await redis.get(resultKey(date, username)))) return c.json<ErrorResponse>({ status: 'error', message: 'finish the shift first' }, 400);
  const have = photoUrl(await redis.get(recapKey(date, username)));
  if (have) return c.json<RecapResponse>({ type: 'recap', url: have }); // first one counts, like the time
  const body = await c.req.json<{ upload?: unknown; parts?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  const photo = await takeUpload(username, body.upload, body.parts);
  if (!photo) return c.json<ErrorResponse>({ status: 'error', message: 'not a time card photo' }, 400);
  try {
    const url = await storeImage(photo, `${date}/${username}.jpg`);
    await redis.set(recapKey(date, username), url, { expiration: new Date(Date.now() + 7 * 86400_000) });
    return c.json<RecapResponse>({ type: 'recap', url });
  } catch (e) {
    console.error('recap store', e);
    return c.json<ErrorResponse>({ status: 'error', message: 'could not store recap' }, 502);
  }
});

// Time card: the player's result as their own comment, only when they press Post, once a day.
// With the card photo the game made above one plain line; text only if there is no photo or
// the upload fails.
api.post('/share', async (c) => {
  const { postId } = context;
  const username = await reddit.getCurrentUsername();
  if (!username || !postId) return c.json<ErrorResponse>({ status: 'error', message: 'log in to share' }, 401);
  const body = await c.req.json<{ upload?: unknown; parts?: unknown; overtime?: unknown; seconds?: unknown }>().catch(() => ({}) as Record<string, unknown>);
  let path: string;
  let line: string;
  let lockKey: string;
  let stored: string | undefined;
  if (body.overtime) {
    // An overtime shift (dish, object, car): one card per shift actually worked today,
    // counted from the paid overtime jobs, so it can't be posted more often than played.
    const today = dayKey();
    const shifts = Math.floor(Number((await redis.get(`day:${today}:ot:${username}`)) ?? 0) / 3);
    const secs = Number(body.seconds);
    if (shifts < 1 || !(secs > 0 && secs < 3600)) return c.json<ErrorResponse>({ status: 'error', message: 'finish an overtime shift first' }, 400);
    lockKey = `${sharedKey(today, username)}:ot${shifts}`;
    path = `${today}/${username}-ot${shifts}.jpg`;
    line = [`Rinse #${shiftFor(today).day} overtime`, clock(secs), '3 jobs spotless'].join(' · ');
  } else {
    const date = await postDate(postId);
    const saved = await redis.get(resultKey(date, username));
    if (!saved) return c.json<ErrorResponse>({ status: 'error', message: 'finish the shift first' }, 400);
    lockKey = sharedKey(date, username);
    path = `${date}/${username}.jpg`;
    stored = photoUrl(await redis.get(recapKey(date, username)));
    const { seconds } = JSON.parse(saved) as { seconds: number };
    const [rank, n, me, rawStyle] = await Promise.all([redis.zRank(timesKey(date), username), redis.zCard(timesKey(date)), profile(username, dayKey()), redis.get(styleKey(date, username))]);
    // The same title the card shows, picked here from what /finish kept (shared/titles.ts).
    const style = rawStyle ? styleOf(JSON.parse(rawStyle), seconds) : null;
    const title = style ? pickTitle(style, seconds, (rank ?? 0) + 1, n).name : '';
    line = [`Rinse #${shiftFor(date).day}`, clock(seconds), `#${(rank ?? 0) + 1} of ${n}${date === dayKey() ? ' today' : ''}`, title, me.streak > 1 ? `${me.streak}-day streak` : ''].filter(Boolean).join(' · ');
  }
  // One card per shift, even with two taps racing: the lock is taken before posting.
  const lock = await redis.set(lockKey, '1', { nx: true, expiration: new Date(Date.now() + 3 * 86400_000) });
  if (!lock) return c.json<ShareResponse>({ type: 'share', ok: true });
  // Devvit Rules: score comments reply to the pinned board comment, not top-level.
  const id = ((await redis.get(boardKey(postId))) ?? postId) as `t3_${string}` | `t1_${string}`;
  // As the player when Reddit lets the app (needs the user-actions grant); otherwise the app
  // posts it, naming the player, so Post never just fails.
  const comment = (t: string, mediaUrl: string | null) =>
    mediaUrl ? { id, richtext: { document: [{ e: 'par' as const, c: [{ e: 'img' as const, mediaUrl }] }, { e: 'par' as const, c: [{ e: 'text' as const, t }] }] } } : { id, text: t };
  try {
    let url: string | null = stored ?? null;
    if (!url) {
      const photo = await takeUpload(username, body.upload, body.parts);
      if (photo) url = await storeImage(photo, path).catch((e: unknown) => (console.error('card store', e), null));
    }
    const mediaUrl = url ? await redditImage(url) : null;
    if (url && !mediaUrl) line += ` · card: ${url}`; // Reddit wouldn't import it: link the photo instead
    await reddit.submitComment({ ...comment(line, mediaUrl), runAs: 'USER' }); // only ever as the player: Devvit Rules
  } catch (e) {
    console.error('share', e);
    await redis.del(lockKey); // let them try again
    return c.json<ErrorResponse>({ status: 'error', message: 'could not post' }, 502);
  }
  return c.json<ShareResponse>({ type: 'share', ok: true });
});

api.post('/overtime', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to get paid for overtime' }, 401);
  const { model, seconds } = await c.req.json<OvertimeRequest>();
  // Untrusted client: a known job, washed in a believable time, within today's cap.
  if (!OVERTIME_MODELS.includes(model) || !(Number(seconds) >= (model.startsWith('car_') ? 20 : 6) && Number(seconds) < 3600)) {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid overtime job' }, 400);
  }
  const today = dayKey();
  const countKey = `day:${today}:ot:${username}`;
  const done = await redis.incrBy(countKey, 1);
  if (done === 1) await redis.expire(countKey, 2 * 86400);
  const me = await profile(username, today);
  if (done > OVERTIME_CAP) return c.json<OvertimeResponse>({ type: 'overtime', coins: me.coins, pay: 0, left: 0, seed: null });
  const pay = overtimePay(model);
  const coins = await redis.hIncrBy(userKey(username), 'coins', pay);
  const seed = Math.random() < 0.25 ? await giveSeed(username) : null; // one paid job in four drops a seed
  return c.json<OvertimeResponse>({ type: 'overtime', coins, pay, left: OVERTIME_CAP - done, seed });
});

api.post('/garden', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to keep a garden' }, 401);
  const action = await c.req.json<GardenRequest>();
  const today = dayKey();
  const [raw, me] = await Promise.all([redis.get(gardenKey(username)), profile(username, today)]);
  const r = applyGarden(readGarden(raw), action, today);
  if (!r.ok) return c.json<ErrorResponse>({ status: 'error', message: r.error }, 400);
  const [, coins] = await Promise.all([redis.set(gardenKey(username), JSON.stringify(r.garden)), r.coins ? redis.hIncrBy(userKey(username), 'coins', r.coins) : Promise.resolve(me.coins)]);
  return c.json<GardenResponse>({ type: 'garden', garden: r.garden, coins, note: r.note });
});

api.post('/upgrade', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to upgrade' }, 401);
  const { kind } = await c.req.json<UpgradeRequest>();
  if (kind !== 'pressure' && kind !== 'nozzle') return c.json<ErrorResponse>({ status: 'error', message: 'unknown upgrade' }, 400);
  const [me, crew] = await Promise.all([profile(username, dayKey()), redis.zCard(timesKey(dayKey()))]);
  const up = UPGRADES[kind];
  const lvl = me.levels[kind];
  const cost = saleCost(up.cost(lvl), crewGoal(crew).off); // crew goal sale
  if (lvl >= up.max || me.coins < cost) return c.json<ErrorResponse>({ status: 'error', message: 'not enough coins' }, 400);
  const levels = { ...me.levels, [kind]: lvl + 1 };
  const coins = await spend(username, cost);
  if (coins === null) return c.json<ErrorResponse>({ status: 'error', message: 'not enough coins' }, 400);
  await redis.hSet(userKey(username), { [kind]: String(lvl + 1) });
  return c.json<UpgradeResponse>({ type: 'upgrade', coins, levels });
});

api.post('/skin', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to buy skins' }, 401);
  const { skin } = await c.req.json<SkinRequest>();
  if (!isSkin(skin)) return c.json<ErrorResponse>({ status: 'error', message: 'unknown skin' }, 400);
  const me = await profile(username, dayKey());
  if (me.skins.includes(skin)) {
    await redis.hSet(userKey(username), { skin });
    return c.json<SkinResponse>({ type: 'skin', coins: me.coins, skins: me.skins, skin });
  }
  const cost = SKINS[skin].cost;
  if (me.coins < cost) return c.json<ErrorResponse>({ status: 'error', message: 'not enough coins' }, 400);
  const skins = [...me.skins, skin];
  const coins = await spend(username, cost);
  if (coins === null) return c.json<ErrorResponse>({ status: 'error', message: 'not enough coins' }, 400);
  await redis.hSet(userKey(username), { skins: skins.join(','), skin });
  return c.json<SkinResponse>({ type: 'skin', coins, skins, skin });
});

// Town Square: setRange writes one tile in place, so two players washing at once never
// overwrite each other's tiles. Presence is a sorted set of who polled lately.
async function plazaState(username: string | undefined, who?: number): Promise<PlazaResponse> {
  const w = plazaWeek();
  const now = Date.now();
  const hour = Math.floor(now / 3600_000);
  if (username) {
    await redis.zAdd('plaza:online', { member: username, score: now });
    void redis.zRemRangeByScore('plaza:online', 0, now - ONLINE_S * 1000);
  }
  const [tiles, count, online, h0, h1, mine, by] = await Promise.all([
    redis.get(plazaKey(w)),
    redis.get(`${plazaKey(w)}:n`),
    redis.zCard('plaza:online'),
    redis.get(`plaza:h:${hour}`),
    redis.get(`plaza:h:${hour - 1}`),
    username ? redis.hGet(`${plazaKey(w)}:by`, username) : Promise.resolve(undefined),
    who !== undefined ? redis.hGet(`${plazaKey(w)}:who`, String(who)) : Promise.resolve(undefined),
  ]);
  return {
    type: 'plaza',
    tiles: tiles ?? '',
    count: Number(count ?? 0),
    online: Math.max(online, username ? 1 : 0),
    rate: Math.round(hourRate(Number(h0 ?? 0), Number(h1 ?? 0), (now / 60_000) % 60)),
    mine: Number(mine ?? 0),
    ...(who !== undefined ? { who: by ?? null } : {}),
  };
}

api.get('/plaza', async (c) => {
  const username = await reddit.getCurrentUsername();
  const i = Number(c.req.query('who'));
  return c.json<PlazaResponse>(await plazaState(username, isTile(i) ? i : undefined));
});

// Info card: who washed tile i, when, their tiles this week, and their Reddit avatar/age/karma.
api.get('/plaza/tile', async (c) => {
  const i = Number(c.req.query('i'));
  if (!isTile(i)) return c.json<ErrorResponse>({ status: 'error', message: 'bad tile' }, 400);
  const k = plazaKey(plazaWeek());
  const [who, at] = await Promise.all([redis.hGet(`${k}:who`, String(i)), redis.hGet(`${k}:at`, String(i))]);
  const none: TileInfo = { type: 'tile', who: null, at: null, tiles: 0, avatar: null, since: null, karma: null };
  if (!who) return c.json<TileInfo>(none);
  const [tiles, user] = await Promise.all([redis.hGet(`${k}:by`, who), reddit.getUserByUsername(who).catch(() => undefined)]);
  const avatar = user ? await user.getSnoovatarUrl().catch(() => undefined) : undefined;
  return c.json<TileInfo>({
    ...none,
    who,
    at: at ? Number(at) : null,
    tiles: Number(tiles ?? 0),
    avatar: avatar ?? null,
    since: user ? user.createdAt.getTime() : null,
    karma: user ? user.linkKarma + user.commentKarma : null,
  });
});

api.post('/plaza', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to wash the square' }, 401);
  const { i } = await c.req.json<PlazaRequest>();
  if (!isTile(i)) return c.json<ErrorResponse>({ status: 'error', message: 'bad tile' }, 400);
  const now = Date.now();
  const last = Number((await redis.get(`plaza:last:${username}`)) ?? 0);
  const before = await plazaState(username);
  if (now - last < MIN_TILE_S * 1000 || isClean(before.tiles, i)) return c.json<PlazaResponse>(before);
  const w = plazaWeek();
  if (!(await redis.hSetNX(`${plazaKey(w)}:who`, String(i), username))) return c.json<PlazaResponse>(before); // someone washed it a moment ago
  const hourKey = `plaza:h:${Math.floor(now / 3600_000)}`;
  await redis.set(`plaza:last:${username}`, String(now));
  const [, n, , , , , , coins] = await Promise.all([
    redis.setRange(plazaKey(w), i, '1'),
    redis.incrBy(`${plazaKey(w)}:n`, 1),
    Promise.resolve(0), // :who was claimed above
    redis.hSet(`${plazaKey(w)}:at`, { [String(i)]: String(now) }),
    redis.hIncrBy(`${plazaKey(w)}:by`, username, 1),
    redis.incrBy(hourKey, 1),
    redis.expire(hourKey, 3 * 3600),
    redis.hIncrBy(userKey(username), 'coins', TILE_PAY),
  ]);
  // Milestones go on today's post (where everyone is), not whichever old day the washer opened.
  const p = crossed(n);
  const today = (await redis.get(`day:${dayKey()}:post`))?.match(/comments\/([a-z0-9]+)/)?.[1];
  const target = today ? `t3_${today}` : context.postId;
  if (p && target && (await redis.set(`${plazaKey(w)}:m:${p}`, '1', { nx: true, expiration: new Date(now + 8 * 86400_000) })))
    await reddit.submitComment({ id: target as `t3_${string}`, text: milestoneLine(p, username, n), runAs: 'APP' }).catch((e: unknown) => console.error('milestone', e));
  return c.json<PlazaResponse>({ ...(await plazaState(username)), coins });
});

// "I washed this tile" in the thread, as the player (the app posts it naming them if Reddit says no).
// Only for a tile they washed this week, and at most once an hour so the thread doesn't fill up.
api.post('/plaza/comment', async (c) => {
  const username = await reddit.getCurrentUsername();
  const { postId } = context;
  if (!username || !postId) return c.json<ErrorResponse>({ status: 'error', message: 'log in to comment' }, 401);
  const { i } = await c.req.json<PlazaRequest>();
  const k = plazaKey(plazaWeek());
  if (!isTile(i) || (await redis.hGet(`${k}:who`, String(i))) !== username) return c.json<ErrorResponse>({ status: 'error', message: 'not your tile' }, 400);
  if (!(await redis.set(`${k}:said:${username}`, '1', { nx: true, expiration: new Date(Date.now() + 3600_000) }))) return c.json<ShareResponse>({ type: 'share', ok: false });
  const text = `I washed tile ${(i % PLAZA_N) + 1}, ${Math.floor(i / PLAZA_N) + 1} in the Town Square. ${await squareLine()}`;
  const to = ((await redis.get(boardKey(postId))) ?? postId) as `t3_${string}` | `t1_${string}`; // reply under the pinned board
  try {
    await reddit.submitComment({ id: to, text, runAs: 'USER' }); // only ever as the player: Devvit Rules
  } catch (e) {
    console.error('plaza comment as user', e);
    await redis.del(`${k}:said:${username}`);
    return c.json<ErrorResponse>({ status: 'error', message: 'could not post' }, 502);
  }
  return c.json<ShareResponse>({ type: 'share', ok: true });
});

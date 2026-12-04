import { Hono } from 'hono';
import { context, media, redis, reddit } from '@devvit/web/server';
import type { FinishRequest, FinishResponse, RecapResponse, ShareResponse, Top, GardenRequest, GardenResponse, InitResponse, Levels, OvertimeRequest, OvertimeResponse, Result, UpgradeRequest, UpgradeResponse } from '../../shared/api';
import { applyGarden, readGarden, seedDrop, type SeedKind } from '../../shared/garden';
import { OVERTIME_CAP, OVERTIME_MODELS, UPGRADES, dayKey, overtimePay, shiftFor } from '../../shared/daily';
import { postDate } from '../core/post';

type ErrorResponse = { status: 'error'; message: string };

export const api = new Hono();

const timesKey = (date: string) => `day:${date}:times`; // zset: username -> seconds
const resultKey = (date: string, user: string) => `day:${date}:result:${user}`;
const userKey = (user: string) => `user:${user}`; // hash: last, streak, coins, pressure, nozzle

const gardenKey = (user: string) => `garden:${user}`;
async function giveSeed(user: string): Promise<SeedKind> {
  const g = readGarden(await redis.get(gardenKey(user)));
  const seed = seedDrop(Math.random());
  g.seeds[seed] = (g.seeds[seed] ?? 0) + 1;
  await redis.set(gardenKey(user), JSON.stringify(g));
  return seed;
}

const sharedKey = (date: string, user: string) => `day:${date}:shared:${user}`;
const recapKey = (date: string, user: string) => `day:${date}:recap:${user}`; // Reddit media URL of the recap GIF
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
  await Promise.all(users.flatMap((u) => [redis.del(resultKey(date, u)), redis.del(sharedKey(date, u)), redis.del(recapKey(date, u))]));
  await redis.del(timesKey(date));
  await updateBoard(postId, date);
  return { date, users: users.length };
}

const yesterday = (date: string) => dayKey(Date.parse(date + 'T00:00:00Z') - 86400000);

async function profile(user: string, today: string) {
  const h = await redis.hGetAll(userKey(user));
  const alive = h.last === today || h.last === yesterday(today);
  const levels: Levels = { pressure: Number(h.pressure ?? 0), nozzle: Number(h.nozzle ?? 0) };
  return { streak: alive ? Number(h.streak ?? 0) : 0, coins: Number(h.coins ?? 0), levels, last: h.last };
}

api.get('/init', async (c) => {
  const { postId } = context;
  if (!postId) return c.json<ErrorResponse>({ status: 'error', message: 'postId missing' }, 400);
  const [date, username] = await Promise.all([postDate(postId), reddit.getCurrentUsername()]);
  const today = dayKey();
  const [finishers, saved, me, garden, top, shared, recap, todayPost] = await Promise.all([
    redis.zCard(timesKey(date)),
    username ? redis.get(resultKey(date, username)) : Promise.resolve(undefined),
    username ? profile(username, today) : Promise.resolve(null),
    username ? redis.get(gardenKey(username)) : Promise.resolve(undefined),
    topTen(date),
    username ? redis.get(sharedKey(date, username)) : Promise.resolve(undefined),
    username ? redis.get(recapKey(date, username)) : Promise.resolve(undefined),
    redis.get(`day:${today}:post`),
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
    result,
    garden: readGarden(garden),
    top,
    shared: !!shared,
    recap: recap ?? null,
    todayPost: date === today ? null : (todayPost ?? null),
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
  const existing = await redis.get(resultKey(day, username));
  const me = await profile(username, today);
  let earned = 0;
  let coins = me.coins;
  let seed: SeedKind | null = null;
  if (!existing) {
    seed = await giveSeed(username); // every finished shift brings a seed for the garden
    // First finish of each day's shift counts and pays; replays don't.
    const pay = shiftFor(day).rounds.reduce((s, r) => s + r.coins, 0);
    if (day === today) {
      const streak = me.last === yesterday(today) ? me.streak + 1 : me.last === today ? me.streak : 1;
      earned = pay + Math.min(streak, 7) * 5; // streak bonus, capped at a week
      await redis.hSet(userKey(username), { last: today, streak: String(streak) });
    } else earned = pay; // a past day: its pay, no streak
    coins += earned;
    await redis.zAdd(key, { member: username, score: seconds });
    await redis.set(resultKey(day, username), JSON.stringify({ seconds, earned }));
    await redis.hSet(userKey(username), { coins: String(coins) });
  }
  const saved = JSON.parse(existing ?? JSON.stringify({ seconds, earned })) as { seconds: number; earned: number };
  const [rank, finishers, after] = await Promise.all([redis.zRank(key, username), redis.zCard(key), profile(username, today)]);
  if (!existing && postId) await updateBoard(postId, day).catch((e: unknown) => console.error('board', e)); // never blocks the result
  return c.json<FinishResponse>({
    type: 'finish',
    coins,
    seed,
    result: { ...saved, rank: (rank ?? 0) + 1, finishers, streak: after.streak },
    top: await topTen(day),
  });
});

const GIF_MAX = 8 * 1024 * 1024; // data-URL characters; media.upload takes up to 20 MB
const gifOf = (v: unknown) => (typeof v === 'string' && v.startsWith('data:image/gif;base64,') && v.length < GIF_MAX ? v : null);

// Recap GIF, saved as soon as the game has made it: uploaded as the app (no comment is made
// here) and its Reddit URL kept, so Post still has it after the player closes and comes back.
api.post('/recap', async (c) => {
  const { postId } = context;
  const username = await reddit.getCurrentUsername();
  if (!username || !postId) return c.json<ErrorResponse>({ status: 'error', message: 'log in to save your recap' }, 401);
  const date = await postDate(postId);
  if (!(await redis.get(resultKey(date, username)))) return c.json<ErrorResponse>({ status: 'error', message: 'finish the shift first' }, 400);
  const have = await redis.get(recapKey(date, username));
  if (have) return c.json<RecapResponse>({ type: 'recap', url: have }); // first one counts, like the time
  const body = await c.req.json<{ gif?: unknown }>().catch(() => ({}) as { gif?: unknown });
  const gif = gifOf(body.gif);
  if (!gif) return c.json<ErrorResponse>({ status: 'error', message: 'not a recap gif' }, 400);
  const up = await media.upload({ url: gif, type: 'gif' });
  await redis.set(recapKey(date, username), up.mediaUrl);
  await redis.expire(recapKey(date, username), 7 * 86400);
  return c.json<RecapResponse>({ type: 'recap', url: up.mediaUrl });
});

// Time card: the player's result as their own comment, only when they press Post, once a day.
// With the recap GIF the game made (filthy to spotless) above one plain line; text only if
// there is no GIF or the upload fails.
api.post('/share', async (c) => {
  const { postId } = context;
  const username = await reddit.getCurrentUsername();
  if (!username || !postId) return c.json<ErrorResponse>({ status: 'error', message: 'log in to share' }, 401);
  const body = await c.req.json<{ gif?: unknown; overtime?: unknown; seconds?: unknown }>().catch(() => ({}) as { gif?: unknown; overtime?: unknown; seconds?: unknown });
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
    line = [`Rinse #${shiftFor(today).day} overtime`, clock(secs), '3 jobs spotless'].join(' · ');
  } else {
    const date = await postDate(postId);
    const saved = await redis.get(resultKey(date, username));
    if (!saved) return c.json<ErrorResponse>({ status: 'error', message: 'finish the shift first' }, 400);
    lockKey = sharedKey(date, username);
    stored = await redis.get(recapKey(date, username));
    const { seconds } = JSON.parse(saved) as { seconds: number };
    const [rank, n, me] = await Promise.all([redis.zRank(timesKey(date), username), redis.zCard(timesKey(date)), profile(username, dayKey())]);
    line = [`Rinse #${shiftFor(date).day}`, clock(seconds), `#${(rank ?? 0) + 1} of ${n}${date === dayKey() ? ' today' : ''}`, me.streak > 1 ? `${me.streak}-day streak` : ''].filter(Boolean).join(' · ');
  }
  // One card per shift, even with two taps racing: the lock is taken before posting.
  const lock = await redis.set(lockKey, '1', { nx: true, expiration: new Date(Date.now() + 3 * 86400_000) });
  if (!lock) return c.json<ShareResponse>({ type: 'share', ok: true });
  const gif = stored ? null : gifOf(body.gif);
  const id = postId as `t3_${string}`;
  // As the player when Reddit lets the app (needs the user-actions grant); otherwise the app
  // posts it, naming the player, so Post never just fails.
  const comment = (t: string, mediaUrl: string | null) =>
    mediaUrl ? { id, richtext: { document: [{ e: 'par' as const, c: [{ e: 'gif' as const, mediaUrl }] }, { e: 'par' as const, c: [{ e: 'text' as const, t }] }] } } : { id, text: t };
  try {
    let mediaUrl: string | null = stored ?? null;
    if (!mediaUrl && gif) mediaUrl = await media.upload({ url: gif, type: 'gif' }).then((u) => u.mediaUrl).catch((e: unknown) => (console.error('recap gif', e), null)); // text only if it fails
    try {
      await reddit.submitComment({ ...comment(line, mediaUrl), runAs: 'USER' });
    } catch (e) {
      console.error('comment as user', e);
      await reddit.submitComment({ ...comment(`u/${username}: ${line}`, mediaUrl), runAs: 'APP' });
    }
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
  const coins = me.coins + pay;
  await redis.hSet(userKey(username), { coins: String(coins) });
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
  const coins = me.coins + r.coins;
  await Promise.all([redis.set(gardenKey(username), JSON.stringify(r.garden)), r.coins ? redis.hSet(userKey(username), { coins: String(coins) }) : Promise.resolve(0)]);
  return c.json<GardenResponse>({ type: 'garden', garden: r.garden, coins, note: r.note });
});

api.post('/upgrade', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to upgrade' }, 401);
  const { kind } = await c.req.json<UpgradeRequest>();
  if (kind !== 'pressure' && kind !== 'nozzle') return c.json<ErrorResponse>({ status: 'error', message: 'unknown upgrade' }, 400);
  const me = await profile(username, dayKey());
  const up = UPGRADES[kind];
  const lvl = me.levels[kind];
  const cost = up.cost(lvl);
  if (lvl >= up.max || me.coins < cost) return c.json<ErrorResponse>({ status: 'error', message: 'not enough coins' }, 400);
  const levels = { ...me.levels, [kind]: lvl + 1 };
  const coins = me.coins - cost;
  await redis.hSet(userKey(username), { coins: String(coins), [kind]: String(lvl + 1) });
  return c.json<UpgradeResponse>({ type: 'upgrade', coins, levels });
});

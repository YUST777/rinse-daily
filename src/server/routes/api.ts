import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type { FinishRequest, FinishResponse, GardenRequest, GardenResponse, InitResponse, Levels, OvertimeRequest, OvertimeResponse, Result, UpgradeRequest, UpgradeResponse } from '../../shared/api';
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
  const [finishers, saved, me, garden] = await Promise.all([
    redis.zCard(timesKey(date)),
    username ? redis.get(resultKey(date, username)) : Promise.resolve(undefined),
    username ? profile(username, today) : Promise.resolve(null),
    username ? redis.get(gardenKey(username)) : Promise.resolve(undefined),
  ]);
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
  });
});

api.post('/finish', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json<ErrorResponse>({ status: 'error', message: 'log in to save your shift' }, 401);
  const body = await c.req.json<FinishRequest>();
  const today = dayKey();
  const seconds = Number(body.seconds);
  // Untrusted client numbers: reject impossible shifts.
  if (body.date !== today || !(seconds >= 15 && seconds < 7200)) {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid shift' }, 400);
  }
  const key = timesKey(today);
  const existing = await redis.get(resultKey(today, username));
  const me = await profile(username, today);
  let earned = 0;
  let coins = me.coins;
  let seed: SeedKind | null = null;
  if (!existing) {
    seed = await giveSeed(username); // every finished shift brings a seed for the garden
    // First finish of the day counts and pays; replays don't.
    const pay = shiftFor(today).rounds.reduce((s, r) => s + r.coins, 0);
    const streak = me.last === yesterday(today) ? me.streak + 1 : me.last === today ? me.streak : 1;
    earned = pay + Math.min(streak, 7) * 5; // streak bonus, capped at a week
    coins += earned;
    await redis.zAdd(key, { member: username, score: seconds });
    await redis.set(resultKey(today, username), JSON.stringify({ seconds, earned }));
    await redis.hSet(userKey(username), { last: today, streak: String(streak), coins: String(coins) });
  }
  const saved = JSON.parse(existing ?? JSON.stringify({ seconds, earned })) as { seconds: number; earned: number };
  const [rank, finishers, after] = await Promise.all([redis.zRank(key, username), redis.zCard(key), profile(username, today)]);
  return c.json<FinishResponse>({
    type: 'finish',
    coins,
    seed,
    result: { ...saved, rank: (rank ?? 0) + 1, finishers, streak: after.streak },
  });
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

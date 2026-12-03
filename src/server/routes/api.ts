import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type { FinishRequest, FinishResponse, GardenRequest, GardenResponse, InitResponse, Levels, OvertimeRequest, OvertimeResponse, Result, UpgradeRequest, UpgradeResponse } from '../../shared/api';
import { applyGarden, readGarden, seedDrop, type SeedKind } from '../../shared/garden';
import { OVERTIME_CAP, OVERTIME_MODELS, TANK, UPGRADES, dayKey, overtimePay, runScore, shiftFor } from '../../shared/daily';
import { postDate } from '../core/post';

type ErrorResponse = { status: 'error'; message: string };

export const api = new Hono();

const scoreKey = (date: string) => `day:${date}:score`; // zset: username -> -runScore (best first)
const resultKey = (date: string, user: string) => `day:${date}:run:${user}`; // {pct, water, earned}
const sumKey = (date: string) => `day:${date}:sum`; // tenths of a percent cleaned by everyone

// A saved run plus today's standing, the top ten and the community total.
async function standing(date: string, user: string, saved: { pct: number; water: number; earned: number }, streak: number): Promise<Result> {
  const [rank, finishers, top, sum] = await Promise.all([
    redis.zRank(scoreKey(date), user),
    redis.zCard(scoreKey(date)),
    redis.zRange(scoreKey(date), 0, 9, { by: 'rank' }),
    redis.get(sumKey(date)),
  ]);
  const runs = await Promise.all(top.map((t) => redis.get(resultKey(date, t.member))));
  return {
    ...saved,
    rank: (rank ?? 0) + 1,
    finishers,
    streak,
    top: top.map((t, i) => {
      const r = JSON.parse(runs[i] ?? '{"pct":0,"water":0}') as { pct: number; water: number };
      return { user: t.member, pct: r.pct, water: r.water };
    }),
    cars: Number(sum ?? 0) / 1000,
  };
}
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
    redis.zCard(scoreKey(date)),
    username ? redis.get(resultKey(date, username)) : Promise.resolve(undefined),
    username ? profile(username, today) : Promise.resolve(null),
    username ? redis.get(gardenKey(username)) : Promise.resolve(undefined),
  ]);
  let result: Result | null = null;
  if (saved && username) result = await standing(date, username, JSON.parse(saved), me?.streak ?? 0);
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
  const pct = Math.round(Number(body.pct) * 10) / 10;
  const water = pct >= 100 ? Math.round(Number(body.water)) : 0;
  // Untrusted client numbers: a percent, and leftover water only for a full clean.
  if (body.date !== today || !(pct >= 0 && pct <= 100) || !(water >= 0 && water < TANK)) {
    return c.json<ErrorResponse>({ status: 'error', message: 'invalid run' }, 400);
  }
  const existing = await redis.get(resultKey(today, username));
  const me = await profile(username, today);
  let earned = 0;
  let coins = me.coins;
  let seed: SeedKind | null = null;
  if (!existing) {
    seed = await giveSeed(username); // every finished shift brings a seed for the garden
    // First finish of the day counts and pays; replays don't.
    const pay = Math.round((shiftFor(today).rounds[0]!.coins * pct) / 100);
    const streak = me.last === yesterday(today) ? me.streak + 1 : me.last === today ? me.streak : 1;
    earned = pay + Math.min(streak, 7) * 5; // streak bonus, capped at a week
    coins += earned;
    await redis.set(resultKey(today, username), JSON.stringify({ pct, water, earned }));
    await redis.zAdd(scoreKey(today), { member: username, score: -runScore(pct, water) });
    await redis.incrBy(sumKey(today), Math.round(pct * 10));
    await redis.hSet(userKey(username), { last: today, streak: String(streak), coins: String(coins) });
  }
  const saved = JSON.parse(existing ?? JSON.stringify({ pct, water, earned })) as { pct: number; water: number; earned: number };
  const after = await profile(username, today);
  return c.json<FinishResponse>({ type: 'finish', coins, seed, result: await standing(today, username, saved, after.streak) });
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

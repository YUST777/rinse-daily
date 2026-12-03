import type { UpgradeKind } from './daily';
import type { Garden, GardenAction, SeedKind } from './garden';

export type Levels = Record<UpgradeKind, number>;

export type Top = { user: string; pct: number; water: number };

export type Result = {
  pct: number; // 0..100, one decimal
  water: number; // seconds of water left (only counts at 100%)
  rank: number; // 1-based among today's players
  finishers: number;
  top: Top[]; // today's best ten
  cars: number; // cars' worth cleaned by everyone today (sum of pct / 100)
  streak: number;
  earned: number; // coins this shift
};

export type InitResponse = {
  type: 'init';
  date: string; // the shift this post shows (YYYY-MM-DD)
  today: boolean; // false for an older daily post: replay only, no ranking
  username: string | null;
  streak: number;
  finishers: number;
  coins: number;
  levels: Levels;
  result: Result | null; // set once this user has finished this post's shift
  garden: Garden;
};

export type FinishRequest = { date: string; pct: number; water: number };
export type FinishResponse = { type: 'finish'; result: Result; coins: number; seed: SeedKind | null };

// Overtime: extra jobs after the daily shift, paid per job up to a daily cap.
export type OvertimeRequest = { model: string; seconds: number };
export type OvertimeResponse = { type: 'overtime'; coins: number; pay: number; left: number; seed: SeedKind | null };

export type GardenRequest = GardenAction;
export type GardenResponse = { type: 'garden'; garden: Garden; coins: number; note: string };

export type UpgradeRequest = { kind: UpgradeKind };
export type UpgradeResponse = { type: 'upgrade'; coins: number; levels: Levels };

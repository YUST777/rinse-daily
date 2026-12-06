import type { UpgradeKind } from './daily';
import type { Garden, GardenAction, SeedKind } from './garden';
import type { SkinId } from './skins';
import type { Style } from './titles';

export type Levels = Record<UpgradeKind, number>;

export type Top = { user: string; seconds: number };

export type Result = {
  seconds: number; // whole shift
  rank: number; // 1-based, by time, among today's finishers
  finishers: number;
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
  skins: SkinId[]; // owned washer skins
  skin: SkinId; // the one in hand
  result: Result | null; // set once this user has finished this post's shift
  top: Top[]; // this post's fastest ten
  shared: boolean; // already posted a time card today
  recap: string | null; // public URL of today's time card photo, once uploaded
  todayPost: string | null; // on an older post: permalink of today's post (rank, time card)
  garden: Garden;
  plaza: { count: number; online: number }; // Town Square: tiles washed this week, washers there now
};

export type FinishRequest = { date: string; seconds: number; style?: Style };
export type FinishResponse = { type: 'finish'; result: Result; coins: number; seed: SeedKind | null; top: Top[] };

// Time card: the player's result posted as their own comment on the post (once a day).
// coins/bonus: set when this tap actually posted the card (the posting bonus was paid).
export type ShareResponse = { type: 'share'; ok: boolean; coins?: number; bonus?: number };
export type RecapResponse = { type: 'recap'; url: string };

// Overtime: extra jobs after the daily shift, paid per job up to a daily cap.
export type OvertimeRequest = { model: string; seconds: number };
export type OvertimeResponse = { type: 'overtime'; coins: number; pay: number; left: number; seed: SeedKind | null };

export type GardenRequest = GardenAction;
export type GardenResponse = { type: 'garden'; garden: Garden; coins: number; note: string };

export type UpgradeRequest = { kind: UpgradeKind };
export type UpgradeResponse = { type: 'upgrade'; coins: number; levels: Levels };

// Washer skin: buys it if not owned yet, then puts it in hand.
export type SkinRequest = { skin: SkinId };
export type SkinResponse = { type: 'skin'; coins: number; skins: SkinId[]; skin: SkinId };

// Town Square (shared/plaza.ts): the week's tiles and the square's pulse: how many
// are washing now, tiles washed in the last hour, and yours. who: the last washer of the
// tile asked about. coins: your wallet after a tile's pay.
export type PlazaResponse = { type: 'plaza'; tiles: string; count: number; online: number; rate: number; mine: number; coins?: number; who?: string | null };
export type PlazaRequest = { i: number };
// Who washed a tile, for the Info card.
export type TileInfo = { type: 'tile'; who: string | null; at: number | null; tiles: number; avatar: string | null; since: number | null; karma: number | null };

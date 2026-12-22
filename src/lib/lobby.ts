import type { LeaderRow, Satellite } from './api.ts';
import { formatChips } from './format.ts';
import type { Line } from './reactions.ts';

export type Tier = 'rank1' | 'top3' | 'mid' | 'last';

/** The last tier needs more than three players and the lowest net below the top three ranks (SPEC 8.2). */
export function tierOf(rank: number, rows: LeaderRow[]): Tier {
  if (rank === 1) return 'rank1';
  if (rank <= 3) return 'top3';
  return rows.length > 3 && rank === Math.max(...rows.map((r) => r.rank)) ? 'last' : 'mid';
}

export const greeting = (rank: number, rows: LeaderRow[]): Line => ({
  mascot: 'any', emotion: 'sly', situation: `lobby_${tierOf(rank, rows)}`, values: { rank: String(rank) },
});

const leaders = (rows: LeaderRow[]) => rows.filter((r) => r.rank === 1).map((r) => r.username);
/** Round counts only grow within a season, so a smaller one means that a new season has begun. */
const restarted = (before: LeaderRow[], now: LeaderRow[]) => now.some((n) => {
  const old = before.find((b) => b.username === n.username);
  return old !== undefined && BigInt(n.rounds) < BigInt(old.rounds);
});

/** What the Major says when somebody new reaches first place between two polls. */
export function leaderLine(before: LeaderRow[], now: LeaderRow[]): Line | null {
  if (before.length === 0 || restarted(before, now)) return null;
  const known = leaders(before);
  const leader = leaders(now).find((name) => !known.includes(name));
  if (leader === undefined) return null;
  const mine = now.find((r) => r.is_me)?.rank;
  const mineBefore = before.find((r) => r.is_me)?.rank;
  return {
    mascot: 'major', emotion: 'sly', situation: 'leader_change',
    rankFell: mine !== undefined && mineBefore !== undefined && mine > mineBefore,
    values: { leader, ...(mine === undefined ? {} : { rank: String(mine) }) },
  };
}

/** A launch counts only against the same season and goal. The first reading is the baseline. */
export function launchLine(before: Satellite | undefined, now: Satellite): Line | null {
  if (!before || before.season_id !== now.season_id || before.goal !== now.goal) return null;
  if (BigInt(now.launches) <= BigInt(before.launches)) return null;
  return { mascot: 'major', emotion: 'happy', situation: 'satellite_launch', values: { count: String(now.launches) } };
}

export const isNegative = (s: Satellite): boolean => BigInt(s.take) < 0n;
export const negativeLine: Line = { mascot: 'major', emotion: 'angry', situation: 'satellite_negative' };

export const bonusLine = (credited: number): Line => ({
  mascot: 'any', emotion: 'money', situation: 'daily_bonus', values: { amount: formatChips(credited) },
});
export const firstLoginLine: Line = { mascot: 'major', emotion: 'sly', situation: 'first_login' };

import type { RouletteOutcome } from './roulette/index.ts';

export type RouletteEvent = 'big_win' | 'zero' | 'zero_balance' | 'lose_streak' | 'max_bet';

export interface EventContext {
  balanceBefore: number;
  balanceAfter: number;
  loseStreak: number;
}

const ROULETTE_STREAK = 5;

/** Keeps the names whose condition holds, in the listed priority order. */
function triggered<T extends string>(rules: Array<[T, boolean]>): T[] {
  return rules.filter(([, on]) => on).map(([name]) => name);
}

const streakReached = (streak: number, every: number) => streak > 0 && streak % every === 0;

export function rouletteEvents(o: RouletteOutcome, ctx: EventContext): RouletteEvent[] {
  return triggered<RouletteEvent>([
    ['big_win', BigInt(o.totalPayout) >= 10n * BigInt(o.totalBet)],
    ['zero', o.number === 0],
    ['zero_balance', ctx.balanceAfter === 0],
    ['lose_streak', streakReached(ctx.loseStreak, ROULETTE_STREAK)],
    ['max_bet', o.totalBet === ctx.balanceBefore],
  ]);
}

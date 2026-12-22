import type { RouletteOutcome } from './roulette/index.ts';
import type { LineWin, SlotRoundOutcome } from './slots/index.ts';

export type SlotEvent =
  | 'confiscated' | 'mega_win' | 'big_win' | 'freespins_start' | 'envelopes' | 'golden_loaf'
  | 'lend_lease' | 'blackout' | 'bus' | 'zero_balance' | 'lose_streak' | 'max_bet';
export type RouletteEvent = 'big_win' | 'zero' | 'zero_balance' | 'lose_streak' | 'max_bet';

export interface EventContext {
  balanceBefore: number;
  balanceAfter: number;
  loseStreak: number;
}

const ROULETTE_STREAK = 5;
const SLOT_STREAK = 10;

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

export function slotEvents(o: SlotRoundOutcome, ctx: EventContext): SlotEvent[] {
  const payout = BigInt(o.totalPayout);
  const bet = BigInt(o.bet);
  const longLoaf = (wins: LineWin[]) => wins.some((w) => w.symbol === 'loaf' && w.count >= 4);
  return triggered<SlotEvent>([
    ['confiscated', BigInt(o.confiscated) > 0n],
    ['mega_win', payout >= 50n * bet],
    ['big_win', payout >= 10n * bet && payout < 50n * bet],
    ['freespins_start', o.freeSpins !== null],
    ['envelopes', o.envelopes !== null],
    ['golden_loaf', longLoaf(o.base.lineWins) || (o.freeSpins?.spins.some((s) => longLoaf(s.evaluation.lineWins)) ?? false)],
    ['lend_lease', o.lendLease !== null],
    ['blackout', o.blackout !== null],
    ['bus', o.bus !== null],
    ['zero_balance', ctx.balanceAfter === 0],
    ['lose_streak', streakReached(ctx.loseStreak, SLOT_STREAK)],
    ['max_bet', o.bet === Math.floor(ctx.balanceBefore / 10) * 10],
  ]);
}

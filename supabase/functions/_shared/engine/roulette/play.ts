import type { Rng } from '../rng.ts';
import { colorOf, ODDS, wins, type RouletteBet } from './bets.ts';

export const ROULETTE_RULES_VERSION = 'roulette-1.0';

export interface RouletteOutcome {
  number: number;
  color: 'green' | 'red' | 'black';
  forced?: boolean;
  bets: Array<RouletteBet & { won: boolean; payout: number }>;
  totalBet: number;
  totalPayout: number;
}

export type RouletteForce = 'zero' | 'win' | 'loss' | { number: number };

const NUMBERS = Array.from({ length: 37 }, (_, n) => n);

/** Exact gross payout of all entries for one result number. */
export function grossPayout(bets: RouletteBet[], n: number): bigint {
  return bets.reduce((sum, b) => (wins(b, n) ? sum + BigInt(b.amount) * BigInt(ODDS[b.type] + 1) : sum), 0n);
}

/** The largest joint payout over all 37 results. */
export function maxRoulettePayout(bets: RouletteBet[]): bigint {
  return NUMBERS.reduce((max, n) => {
    const payout = grossPayout(bets, n);
    return payout > max ? payout : max;
  }, 0n);
}

/** Pays every entry for a given number. The stake is part of a winning payout. */
export function evaluateRoulette(bets: RouletteBet[], number: number): RouletteOutcome {
  return {
    number,
    color: colorOf(number),
    bets: bets.map((b) => {
      const won = wins(b, number);
      return { ...b, won, payout: won ? b.amount * (ODDS[b.type] + 1) : 0 };
    }),
    totalBet: bets.reduce((sum, b) => sum + b.amount, 0),
    totalPayout: Number(grossPayout(bets, number)),
  };
}

export function playRoulette(bets: RouletteBet[], rng: Rng): RouletteOutcome {
  return evaluateRoulette(bets, rng.int(37));
}

function pick(candidates: number[], rng: Rng): number {
  if (candidates.length === 0) throw new Error('force_failed');
  return candidates[rng.int(candidates.length)]!;
}

/** QA only: chooses the result number, then uses the normal evaluation. */
export function forceRoulette(force: RouletteForce, bets: RouletteBet[], rng: Rng): RouletteOutcome {
  const number =
    force === 'zero' ? 0
    : force === 'win' ? pick(NUMBERS.filter((n) => grossPayout(bets, n) > 0n), rng)
    : force === 'loss' ? pick(NUMBERS.filter((n) => grossPayout(bets, n) === 0n), rng)
    : force.number;
  return { ...evaluateRoulette(bets, number), forced: true };
}

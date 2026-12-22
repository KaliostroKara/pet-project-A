import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  evaluateRoulette, forceRoulette, maxRoulettePayout, playRoulette, rouletteEvents, seededRng, validateRouletteBets, WHEEL_ORDER,
  type RouletteBet,
} from '../../supabase/functions/_shared/engine/index.ts';
import { rouletteCases } from '../roulette-cases.ts';

const limits = { minBet: 10, maxBets: 50 };
const NUMBERS = Array.from({ length: 37 }, (_, i) => i);
const red = (amount: number): RouletteBet => ({ type: 'red', amount });
const black = (amount: number): RouletteBet => ({ type: 'black', amount });

it('pays all 154 bets of roulette.csv on all 37 numbers', () => {
  const cases = rouletteCases();
  expect(cases).toHaveLength(154);
  let asserted = 0;
  for (const { id, bet, payouts } of cases) {
    const valid = validateRouletteBets([bet], limits);
    if (!valid.ok) throw new Error(`${id} was rejected`);
    for (const n of NUMBERS) {
      const o = evaluateRoulette(valid.bets, n);
      expect(o.totalPayout, `${id} on ${n}`).toBe(payouts[n]);
      expect(o.bets[0], `${id} on ${n}`).toMatchObject({ won: payouts[n]! > 0, payout: payouts[n] });
      asserted++;
    }
    expect(payouts.reduce((a, b) => a + b, 0), id).toBe(3600);
  }
  expect(asserted).toBe(5698);
});

it('accepts exactly the 154 shapes of SPEC 6.3 among all inside combinations', () => {
  const count = (type: string, size: number) => {
    let ok = 0;
    const walk = (start: number, picked: number[]) => {
      if (picked.length === size) {
        if (validateRouletteBets([{ type, numbers: picked, amount: 10 }], limits).ok) ok++;
        return;
      }
      for (let n = start; n <= 36; n++) walk(n + 1, [...picked, n]);
    };
    walk(0, []);
    return ok;
  };
  expect([count('straight', 1), count('split', 2), count('street', 3), count('corner', 4)]).toEqual([37, 60, 12, 22]);
});

describe('validation', () => {
  const invalid = JSON.parse(readFileSync('docs/acceptance/roulette-invalid.json', 'utf8')) as { cases: Array<{ id: string; bets: unknown }> };
  it.each(invalid.cases.map((c) => [c.id, c.bets]))('rejects %s of roulette-invalid.json', (_id, bets) => {
    expect(validateRouletteBets(bets, limits).ok).toBe(false);
  });

  it.each([
    ['not a list', { type: 'red', amount: 10 }], ['null entry', [null]], ['unknown type', [{ type: 'basket', amount: 10 }]],
    ['prototype key as type', [{ type: 'toString', amount: 10 }]], ['numeric string', [{ type: 'straight', numbers: ['7'], amount: 10 }]],
    ['index as string', [{ type: 'dozen', index: '1', amount: 10 }]], ['missing numbers', [{ type: 'split', amount: 10 }]],
    ['supplied payout', [{ type: 'red', amount: 10, payout: 5000 }]], ['unsafe amount', [{ type: 'red', amount: 2 ** 53 }]],
    ['unsafe total', [red(Number.MAX_SAFE_INTEGER), red(10)]],
  ])('rejects %s', (_name, bets) => expect(validateRouletteBets(bets, limits).ok).toBe(false));

  it('applies the entry limit and the minimum per entry (A08)', () => {
    expect(validateRouletteBets(Array(50).fill(red(10)), limits)).toMatchObject({ ok: true, totalBet: 500 });
    expect(validateRouletteBets(Array(51).fill(red(10)), limits).ok).toBe(false);
    const at30 = (amount: number) => validateRouletteBets([red(amount)], { minBet: 30, maxBets: 50 }).ok;
    expect([20, 30, 31].map(at30)).toEqual([false, true, true]);
  });

  it('sorts numbers inside an entry and keeps the entry order (A28)', () => {
    const a = validateRouletteBets([{ type: 'split', numbers: [2, 1], amount: 10 }, red(10)], limits);
    expect(a).toEqual({ ok: true, totalBet: 20, bets: [{ type: 'split', numbers: [1, 2], amount: 10 }, red(10)] });
  });
});

describe('round results', () => {
  it('nets red against black, and pays duplicates separately (A07)', () => {
    expect(evaluateRoulette([red(100), black(100)], 0)).toMatchObject({ totalBet: 200, totalPayout: 0, color: 'green' });
    expect(evaluateRoulette([red(100), black(100)], 7)).toMatchObject({ totalBet: 200, totalPayout: 200, color: 'red' });
    expect(evaluateRoulette([red(100), red(100)], 7).totalPayout).toBe(400);
  });

  it('finds the largest joint payout including overlaps', () => {
    expect(maxRoulettePayout([red(100)])).toBe(200n);
    expect(maxRoulettePayout([red(100), black(100)])).toBe(200n);
    expect(maxRoulettePayout([{ type: 'straight', numbers: [7], amount: 10 }, red(100), { type: 'odd', amount: 50 }])).toBe(660n);
  });

  it('draws uniformly with rng.int(37)', () => {
    const rng = seededRng(42);
    const counts = Array<number>(37).fill(0);
    for (let i = 0; i < 370_000; i++) counts[playRoulette([red(10)], rng).number]!++;
    expect(Math.min(...counts)).toBeGreaterThan(9_500);
    expect(Math.max(...counts)).toBeLessThan(10_500);
  });

  it('has 37 different pockets on the wheel', () => {
    expect([...WHEEL_ORDER].sort((a, b) => a - b)).toEqual(NUMBERS);
  });
});

describe('forced results', () => {
  const rng = seededRng(1);
  it('honours each scenario', () => {
    expect(forceRoulette('zero', [red(10)], rng)).toMatchObject({ number: 0, forced: true });
    expect(forceRoulette({ number: 17 }, [red(10)], rng)).toMatchObject({ number: 17, forced: true });
    for (let i = 0; i < 100; i++) {
      expect(forceRoulette('win', [{ type: 'split', numbers: [1, 2], amount: 10 }], rng).totalPayout).toBeGreaterThan(0);
      expect(forceRoulette('loss', [red(10)], rng).totalPayout).toBe(0);
    }
  });

  it('fails when no number fits', () => {
    const everything = [red(10), black(10), { type: 'straight', numbers: [0], amount: 10 } as RouletteBet];
    expect(() => forceRoulette('loss', everything, rng)).toThrow('force_failed');
  });
});

describe('events', () => {
  const ctx = { balanceBefore: 1000, balanceAfter: 900, loseStreak: 1 };
  const straight = (n: number): RouletteBet => ({ type: 'straight', numbers: [n], amount: 10 });

  it('returns every triggered event in priority order', () => {
    expect(rouletteEvents(evaluateRoulette([red(1000)], 0), { balanceBefore: 1000, balanceAfter: 0, loseStreak: 5 }))
      .toEqual(['zero', 'zero_balance', 'lose_streak', 'max_bet']);
    expect(rouletteEvents(evaluateRoulette([straight(0)], 0), { ...ctx, balanceAfter: 1350, loseStreak: 0 })).toEqual(['big_win', 'zero']);
  });

  it('counts big wins from ten times the whole stake', () => {
    const o = (stakes: RouletteBet[]) => rouletteEvents(evaluateRoulette(stakes, 7), { ...ctx, loseStreak: 0 });
    expect(o([straight(7), red(26)])).toContain('big_win'); // 360 + 52 on 36
    expect(o([straight(7), black(27)])).not.toContain('big_win'); // 360 on 37
  });

  it('announces a streak at every fifth loss only', () => {
    const at = (loseStreak: number) => rouletteEvents(evaluateRoulette([red(10)], 2), { ...ctx, loseStreak }).includes('lose_streak');
    expect([0, 4, 5, 6, 10].map(at)).toEqual([false, false, true, false, true]);
  });
});

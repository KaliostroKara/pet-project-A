import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyBlackout, applyBus, applySticky, capPayout, emptyMask, evaluateGrid, forceSlots, playSlots, rngFrom, satisfiesForce,
  seededRng, slotConfig, slotEvents, validateSlotBet, windowOf,
  type Grid, type GridEvaluation, type Mask, type SlotForce, type SlotRoundOutcome, type SlotSymbol,
} from '../../supabase/functions/_shared/engine/index.ts';

const json = <T,>(name: string) => JSON.parse(readFileSync(`docs/acceptance/${name}`, 'utf8')) as T;

interface Expected { lineWins: unknown[]; win: number; scatterCount: number; envelopeCount: number; awarded: number; pickAwarded: boolean }
interface Case {
  id: string; bet: number; context: string; grid: Grid; busReel?: 1 | 2 | 3; heldMask?: Mask; respinWindow?: Grid;
  expected: Expected & { gridAfter?: Grid; before?: Expected };
  spins?: Array<{ window: Grid; gridAfterSticky: Grid; stickyAfter: Mask; expected: Expected }>; expectedTotal?: number;
}
interface TraceRound { round: number; stops: number[]; events: Record<string, number | boolean>; totalPayout: number }
interface EdgeRound extends TraceRound {
  stateBefore: number; wordsConsumed: number; baseWin: number; envelopeWin: number; freeWin: number; rawTotal: number; confiscated: number;
}
const { cases } = json<{ cases: Case[] }>('slots.json');
const trace = json<{ firstRounds: TraceRound[]; firstOccurrence: Record<string, TraceRound>; edgeRounds: EdgeRound[] }>('slots-trace-seed42.json');
const byId = (id: string) => cases.find((c) => c.id === id)!;

/** The parts of an evaluation that slots.json states, including what the scatters would award in a base spin. */
const summary = (e: GridEvaluation, free: boolean) => ({
  lineWins: e.lineWins, win: e.win, scatterCount: e.scatterCount, envelopeCount: e.envelopeCount,
  awarded: free ? 0 : slotConfig.features.freeSpinAwards[e.scatterCount] ?? 0, pickAwarded: !free && e.envelopeCount >= 3,
});

const eventsOf = (o: SlotRoundOutcome) => ({
  ...(o.freeSpins ? { freeSpinsAwarded: o.freeSpins.awarded } : {}),
  ...(o.lendLease ? { lendLeaseMultiplier: o.lendLease.multiplier } : {}),
  ...(o.envelopes ? { envelopesBetMultiplier: o.envelopes.betMultiplier } : {}),
  ...(o.bus ? { busReel: o.bus.reel } : {}),
  ...(o.blackout ? { blackout: true } : {}),
});

describe('configuration', () => {
  it('is the unedited acceptance file with the published strip checksum', () => {
    expect(readFileSync('supabase/functions/_shared/engine/slots/config.json').equals(readFileSync('docs/acceptance/slots-2.0-config.json'))).toBe(true);
    const text = JSON.stringify({ b: slotConfig.baseStrips, f: slotConfig.freeSpinStrips });
    expect(createHash('sha256').update(text).digest('hex')).toBe('23b16480a7ad947090b2f6726343ce42eca55c2a20ccdcf262a56e5e189d8822');
  });
});

describe('slots.json', () => {
  it.each(cases.filter((c) => c.context === 'base' || c.context === 'free').map((c) => [c.id, c] as const))('%s', (_id, c) => {
    const free = c.context === 'free';
    expect(summary(evaluateGrid(c.grid, c.bet / 10, free ? 2 : 1), free)).toEqual(c.expected);
  });

  it('S13 turns low cards into wilds and keeps the rest', () => {
    const { expected: { gridAfter, before, ...after }, ...c } = byId('S13');
    const original = structuredClone(c.grid);
    const grid = applyBus(c.grid, c.busReel!);
    expect(grid).toEqual(gridAfter);
    expect(c.grid).toEqual(original);
    expect(summary(evaluateGrid(c.grid, 10), false)).toEqual(before);
    expect(summary(evaluateGrid(grid, 10), false)).toEqual(after);
  });

  it('S14 replaces the first evaluation and holds exactly the paid cells (A33)', () => {
    const { expected: { gridAfter, before, ...after }, ...c } = byId('S14');
    const first = evaluateGrid(c.grid, 10);
    expect(summary(first, false)).toEqual(before);
    expect(first.winningCells).toEqual(c.heldMask);
    const grid = applyBlackout(c.grid, first.winningCells, c.respinWindow!);
    expect(grid).toEqual(gridAfter);
    expect(summary(evaluateGrid(grid, 10), false)).toEqual(after);
  });

  it('S15 keeps wilds to the end of the bonus', () => {
    let sticky = emptyMask();
    let total = 0;
    for (const spin of byId('S15').spins!) {
      const next = applySticky(spin.window, sticky);
      expect(next).toEqual({ grid: spin.gridAfterSticky, sticky: spin.stickyAfter });
      const evaluation = evaluateGrid(next.grid, 10, 2);
      expect(summary(evaluation, true)).toEqual(spin.expected);
      sticky = next.sticky;
      total += Number(evaluation.win);
    }
    expect(total).toBe(byId('S15').expectedTotal);
  });
});

describe('line rules', () => {
  /** A grid whose given line holds `symbols`, with scatters elsewhere so that nothing else can pay. */
  const onLine = (line: number, symbols: SlotSymbol[]): Grid =>
    slotConfig.lines[line]!.map((row, reel) => [0, 1, 2].map((r) => (r === row ? symbols[reel]! : 'eagle')));
  const pay = (symbols: SlotSymbol[]) => evaluateGrid(onLine(0, symbols), 1).lineWins.map(({ symbol, count, multiplier }) => [symbol, count, multiplier]);

  it.each(slotConfig.lines.map((rows, i) => [i + 1, rows] as const))('line %i pays on its own cells', (line, rows) => {
    const { lineWins, winningCells } = evaluateGrid(onLine(line - 1, Array(5).fill('mace')), 7);
    expect(lineWins).toEqual([{ line, symbol: 'mace', count: 5, multiplier: 300, amount: 2100 }]);
    expect(winningCells).toEqual(rows.map((row) => [0, 1, 2].map((r) => r === row)));
  });

  it.each(Object.entries(slotConfig.paytableLineBetMultipliers))('pays %s for 3, 4 and 5', (symbol, multipliers) => {
    for (const run of [3, 4, 5] as const) {
      const symbols = Array.from({ length: 5 }, (_, i) => (i < run ? symbol : 'envelope') as SlotSymbol);
      expect(pay(symbols)).toEqual([[symbol, run, multipliers[run - 3]]]);
    }
  });

  it('takes the better of the wild run and the substituted run, and the wild run on a tie', () => {
    expect(pay(['sabre', 'sabre', 'sabre', 'sabre', 'loaf'])).toEqual([['loaf', 5, 1500]]);
    expect(pay(['sabre', 'sabre', 'sabre', 'sabre', 'J'])).toEqual([['sabre', 4, 200]]);
    expect(pay(['sabre', 'sabre', 'sabre', 'patriot', 'K'])).toEqual([['sabre', 3, 40]]); // 40 = 40
    expect(pay(['sabre', 'A', 'sabre', 'A', 'Q'])).toEqual([['A', 4, 20]]);
  });

  it('is broken by both scatters and needs reel 1', () => {
    expect(pay(['loaf', 'loaf', 'eagle', 'loaf', 'loaf'])).toEqual([]);
    expect(pay(['sabre', 'sabre', 'envelope', 'loaf', 'loaf'])).toEqual([]);
    expect(pay(['J', 'loaf', 'loaf', 'loaf', 'loaf'])).toEqual([]);
  });
});

describe('seed 42 (A25)', () => {
  it('reproduces the first 20 rounds and the first occurrence of each feature', () => {
    const rng = seededRng(42);
    const rounds = Array.from({ length: 163 }, () => playSlots(100, rng));
    const seen = (r: TraceRound) => ({ stops: rounds[r.round - 1]!.stops, events: eventsOf(rounds[r.round - 1]!), totalPayout: rounds[r.round - 1]!.totalPayout });
    expect(trace.firstRounds).toHaveLength(20);
    for (const { round, ...expected } of [...trace.firstRounds, ...Object.values(trace.firstOccurrence)]) {
      expect(seen({ round, ...expected }), String(round)).toEqual(expected);
    }
    for (const [key, { round }] of Object.entries(trace.firstOccurrence)) {
      expect(rounds.findIndex((o) => key in eventsOf(o)) + 1, key).toBe(round);
    }
  });

  it.each([
    [42, { 1000: 77_080, 10_000: 851_320, 100_000: 9_180_240, 1_000_000: 91_667_700 }], [2026, { 1_000_000: 91_195_340 }],
  ])('reaches the published totals from seed %i', (seed, totals) => {
    const rng = seededRng(seed);
    const at: Record<number, number> = {};
    let total = 0;
    for (let i = 1; i <= 1_000_000; i++) {
      total += playSlots(100, rng).totalPayout;
      if (i in totals) at[i] = total;
    }
    expect(at).toEqual(totals);
  }, 60_000);
});

/** A generator placed just before a recorded round, with a counter of consumed words. */
function atState(state: number) {
  const source = seededRngWords(state);
  return { rng: rngFrom(source.next), used: () => source.used };
}
function seededRngWords(state: number) {
  let a = state >>> 0;
  const source = { used: 0, next: () => {
    source.used++;
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  } };
  return source;
}

describe('recorded edge rounds (A22, A31, A33)', () => {
  it.each(trace.edgeRounds.map((r) => [r.round, r] as const))('round %i', (_n, r) => {
    const { rng, used } = atState(r.stateBefore);
    const o = playSlots(100, rng);
    expect(used()).toBe(r.wordsConsumed);
    expect({
      stops: o.stops, events: eventsOf(o), totalPayout: o.totalPayout, baseWin: o.baseWin, envelopeWin: o.envelopes?.amount ?? 0,
      freeWin: o.freeSpins?.win ?? 0, rawTotal: o.rawTotal, confiscated: o.confiscated,
    }).toEqual({
      stops: r.stops, events: r.events, totalPayout: r.totalPayout, baseWin: r.baseWin, envelopeWin: r.envelopeWin,
      freeWin: r.freeWin, rawTotal: r.rawTotal, confiscated: r.confiscated,
    });
  });
});

describe('cap and wide amounts', () => {
  it('pays at most 5,000 stakes (A31)', () => {
    expect([499_980n, 500_000n, 500_020n].map((raw) => capPayout(raw, 100))).toEqual([
      { totalPayout: 499_980n, confiscated: 0n }, { totalPayout: 500_000n, confiscated: 0n }, { totalPayout: 500_000n, confiscated: 20n },
    ]);
  });

  it('keeps every digit at a stake of 1.5 trillion (A32)', () => {
    const recorded = trace.edgeRounds.find((r) => r.round === 66_672_421)!;
    const o = playSlots(1_500_000_000_000, atState(recorded.stateBefore).rng);
    expect(o.rawTotal).toBe('9250800000000000');
    expect(o.freeSpins!.win).toBe('9250800000000000');
    expect(o.confiscated).toBe(1_750_800_000_000_000);
    expect(o.totalPayout).toBe(7_500_000_000_000_000);
    const spins = o.freeSpins!.spins.map((s) => s.evaluation);
    expect(Math.max(...spins.map((e) => e.win as number))).toBe(1_098_000_000_000_000);
    for (const e of spins) for (const amount of [e.win, ...e.lineWins.map((w) => w.amount)]) expect(typeof amount).toBe('number');
  });

  it('validates stakes', () => {
    for (const bet of [10, 100, 1_500_000_000_000]) expect(validateSlotBet(bet)).toEqual({ ok: true, bet });
    for (const bet of [0, -10, 5, 31, 10.5, '10', null, undefined, NaN, Infinity, 2 ** 53, 1_801_439_850_950]) {
      expect(validateSlotBet(bet).ok, String(bet)).toBe(false);
    }
  });
});

describe('free spins', () => {
  it('S07, one S10 and seven S01 windows pay 400 (A09)', () => {
    const evaluations = [byId('S10'), ...Array<Case>(7).fill(byId('S01'))].map((c) => evaluateGrid(c.grid, 10, 2));
    expect(slotConfig.features.freeSpinAwards[evaluateGrid(byId('S07').grid, 10).scatterCount]).toBe(evaluations.length);
    expect(evaluations.reduce((sum, e) => sum + Number(e.win), 0)).toBe(400);
  });

  it('never retriggers, keeps wilds and doubles once', () => {
    const rng = seededRng(5);
    for (let i = 0; i < 20; i++) {
      const { freeSpins } = forceSlots('freespins', 100, rng);
      expect(freeSpins!.spins).toHaveLength(freeSpins!.awarded);
      let sticky = emptyMask();
      for (const s of freeSpins!.spins) {
        expect(applySticky(windowOf(slotConfig.freeSpinStrips, s.stops), sticky)).toEqual({ grid: s.grid, sticky: s.sticky });
        for (const w of s.evaluation.lineWins) {
          expect(w.multiplier).toBe(2 * slotConfig.paytableLineBetMultipliers[w.symbol as 'loaf'][w.count - 3]!);
        }
        sticky = s.sticky;
      }
    }
  });
});

describe('forced scenarios', () => {
  const all: SlotForce[] = ['mega_win', 'big_win', 'freespins', 'envelopes', 'bus', 'blackout', 'lend_lease', 'loss'];
  it.each(all)('%s comes from the normal game', (force) => {
    const outcome = forceSlots(force, 100, seededRng(11));
    expect(outcome.forced).toBe(true);
    expect(satisfiesForce(force, outcome)).toBe(true);
    const plain = seededRng(11);
    let match = playSlots(100, plain);
    while (!satisfiesForce(force, match)) match = playSlots(100, plain);
    expect(outcome).toEqual({ ...match, forced: true });
  });
  it('gives up after the allowed tries', () => {
    expect(() => forceSlots('mega_win', 100, seededRng(1), 1)).toThrow('force_failed');
  });
});

describe('events', () => {
  const ctx = { balanceBefore: 10_000, balanceAfter: 9_900, loseStreak: 0 };
  const quiet = { ...playSlots(100, { int: () => 1 }), totalPayout: 0, base: { ...evaluateGrid(byId('S01').grid, 10), grid: byId('S01').grid },
    bus: null, blackout: null, lendLease: null, envelopes: null, freeSpins: null, confiscated: 0 } as SlotRoundOutcome;

  it('puts confiscation first in the capped round (A34)', () => {
    const recorded = trace.edgeRounds.find((r) => r.round === 66_672_421)!;
    const events = slotEvents(playSlots(100, atState(recorded.stateBefore).rng), { ...ctx, balanceBefore: 100 });
    expect(events.slice(0, 3)).toEqual(['confiscated', 'mega_win', 'freespins_start']);
    expect(events).not.toContain('big_win');
    expect(events.at(-1)).toBe('max_bet');
  });
  it('separates big and mega wins', () => {
    const at = (totalPayout: number) => slotEvents({ ...quiet, totalPayout }, ctx);
    expect([990, 1000, 4990, 5000].map(at)).toEqual([[], ['big_win'], ['big_win'], ['mega_win']]);
  });
  it('announces every tenth loss, a zero balance and the largest possible stake (A10)', () => {
    const at = (o: Partial<typeof ctx>) => slotEvents(quiet, { ...ctx, ...o });
    expect(at({ loseStreak: 9 })).toEqual([]);
    expect(at({ loseStreak: 10 })).toEqual(['lose_streak']);
    expect(at({ balanceBefore: 109, balanceAfter: 9 })).toEqual(['max_bet']);
    expect(at({ balanceBefore: 110, balanceAfter: 10 })).toEqual([]);
    expect(at({ balanceBefore: 100, balanceAfter: 0 })).toEqual(['zero_balance', 'max_bet']);
  });
  it('sees a golden loaf in a base or a free spin from four symbols', () => {
    const loaf = { ...evaluateGrid(byId('S11').grid, 10), grid: byId('S11').grid };
    expect(slotEvents({ ...quiet, base: loaf }, ctx)).toEqual(['golden_loaf']);
    const free = { awarded: 8 as const, win: 0, spins: [{ stops: [], grid: loaf.grid, sticky: emptyMask(), evaluation: loaf }] };
    expect(slotEvents({ ...quiet, freeSpins: free }, ctx)).toEqual(['freespins_start', 'golden_loaf']);
  });
});

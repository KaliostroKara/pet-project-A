import type { Rng } from '../rng.ts';
import { toWhole, type WholeAmount } from '../whole.ts';
import { slotConfig, type SlotSymbol } from './config.ts';
import { applyBlackout, applyBus, applySticky, emptyMask, evaluateGrid, windowOf, type Grid, type GridEvaluation, type Mask } from './grid.ts';

export interface FreeSpin {
  stops: number[];
  grid: Grid;
  sticky: Mask;
  evaluation: GridEvaluation;
}

export interface SlotRoundOutcome {
  rulesVersion: 'slots-2.0';
  bet: number;
  lineBet: number;
  stops: number[];
  /** Before «Бусифікація». */
  initialGrid: Grid;
  /** Zero-based reel index. */
  bus: { reel: 1 | 2 | 3 } | null;
  blackout: { before: GridEvaluation; respinStops: number[]; held: Mask } | null;
  /** Final base grid. Its win is before «Ленд-ліз». */
  base: GridEvaluation & { grid: Grid };
  lendLease: { multiplier: 2 | 3 | 5; before: WholeAmount; after: WholeAmount } | null;
  baseWin: WholeAmount;
  envelopes: { count: number; betMultiplier: number; amount: WholeAmount } | null;
  freeSpins: { awarded: 8 | 12 | 20; spins: FreeSpin[]; win: WholeAmount } | null;
  rawTotal: WholeAmount;
  confiscated: WholeAmount;
  totalPayout: number;
  forced?: boolean;
}

export type SlotForce = 'mega_win' | 'big_win' | 'freespins' | 'envelopes' | 'bus' | 'blackout' | 'lend_lease' | 'loss';

const { features, baseStrips, freeSpinStrips, rulesVersion } = slotConfig;
const SCATTERS_NEEDED = 3;
export const SLOTS_RULES_VERSION = rulesVersion;

/** The most a round can pay for this stake. */
export const maxSlotPayout = (bet: number): bigint => BigInt(bet) * BigInt(features.maxWinBetMultiplier);

/** A stake is a positive multiple of 10 whose largest payout is still an exact JSON number. */
export function validateSlotBet(bet: unknown): { ok: true; bet: number } | { ok: false; error: string } {
  if (typeof bet !== 'number' || !Number.isSafeInteger(bet) || bet <= 0 || bet % 10 !== 0) {
    return { ok: false, error: 'bet must be a positive multiple of 10' };
  }
  if (maxSlotPayout(bet) > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, error: 'bet is too large' };
  return { ok: true, bet };
}

export function capPayout(raw: bigint, bet: number): { totalPayout: bigint; confiscated: bigint } {
  const limit = maxSlotPayout(bet);
  const totalPayout = raw < limit ? raw : limit;
  return { totalPayout, confiscated: raw - totalPayout };
}

const spinReels = (strips: SlotSymbol[][], rng: Rng): number[] => strips.map((strip) => rng.int(strip.length));

/** Picks a row of a table whose weights add up to 100. */
function weighted<T extends { weight: number }>(table: T[], rng: Rng): T {
  let rest = rng.int(100);
  for (const row of table) {
    if (rest < row.weight) return row;
    rest -= row.weight;
  }
  throw new Error('table weights must add up to 100');
}

function playFreeSpins(awarded: 8 | 12 | 20, lineBet: number, rng: Rng): NonNullable<SlotRoundOutcome['freeSpins']> {
  const spins: FreeSpin[] = [];
  let sticky = emptyMask();
  let win = 0n;
  for (let i = 0; i < awarded; i++) {
    const stops = spinReels(freeSpinStrips, rng);
    const landed = applySticky(windowOf(freeSpinStrips, stops), sticky);
    const evaluation = evaluateGrid(landed.grid, lineBet, features.freeSpinMultiplier);
    sticky = landed.sticky;
    win += BigInt(evaluation.win);
    spins.push({ stops, grid: landed.grid, sticky, evaluation });
  }
  return { awarded, spins, win: toWhole(win) };
}

/** One paid round. The order and number of draws are fixed by SPEC 6.2. */
export function playSlots(bet: number, rng: Rng): SlotRoundOutcome {
  const lineBet = bet / 10;
  const stops = spinReels(baseStrips, rng);
  const initialGrid = windowOf(baseStrips, stops);
  let grid = initialGrid;

  let bus: SlotRoundOutcome['bus'] = null;
  if (rng.int(features.busDenominator) === 0) {
    bus = { reel: features.busReels[rng.int(features.busReels.length)]! };
    grid = applyBus(grid, bus.reel);
  }
  let evaluation = evaluateGrid(grid, lineBet);

  let blackout: SlotRoundOutcome['blackout'] = null;
  if (evaluation.win !== 0 && rng.int(features.blackoutDenominator) === 0) {
    const respinStops = spinReels(baseStrips, rng);
    blackout = { before: evaluation, respinStops, held: evaluation.winningCells };
    grid = applyBlackout(grid, blackout.held, windowOf(baseStrips, respinStops));
    evaluation = evaluateGrid(grid, lineBet);
  }

  let baseWin = BigInt(evaluation.win);
  let lendLease: SlotRoundOutcome['lendLease'] = null;
  if (baseWin > 0n && rng.int(features.lendLeaseDenominator) === 0) {
    const { multiplier } = weighted(features.lendLeaseTable, rng);
    baseWin *= BigInt(multiplier);
    lendLease = { multiplier, before: evaluation.win, after: toWhole(baseWin) };
  }

  let envelopes: SlotRoundOutcome['envelopes'] = null;
  if (evaluation.envelopeCount >= SCATTERS_NEEDED) {
    const { betMultiplier } = weighted(features.envelopeTable, rng);
    envelopes = { count: evaluation.envelopeCount, betMultiplier, amount: toWhole(BigInt(bet) * BigInt(betMultiplier)) };
  }

  const awarded = features.freeSpinAwards[evaluation.scatterCount];
  const freeSpins = awarded ? playFreeSpins(awarded, lineBet, rng) : null;

  const raw = baseWin + BigInt(envelopes?.amount ?? 0) + BigInt(freeSpins?.win ?? 0);
  const { totalPayout, confiscated } = capPayout(raw, bet);
  return {
    rulesVersion, bet, lineBet, stops, initialGrid, bus, blackout, base: { ...evaluation, grid }, lendLease,
    baseWin: toWhole(baseWin), envelopes, freeSpins, rawTotal: toWhole(raw), confiscated: toWhole(confiscated),
    totalPayout: Number(totalPayout),
  };
}

const scenarios: Record<SlotForce, (o: SlotRoundOutcome) => boolean> = {
  mega_win: (o) => BigInt(o.totalPayout) >= 50n * BigInt(o.bet),
  big_win: (o) => BigInt(o.totalPayout) >= 10n * BigInt(o.bet) && BigInt(o.totalPayout) < 50n * BigInt(o.bet),
  freespins: (o) => o.freeSpins !== null,
  envelopes: (o) => o.envelopes !== null,
  bus: (o) => o.bus !== null,
  blackout: (o) => o.blackout !== null,
  lend_lease: (o) => o.lendLease !== null,
  loss: (o) => o.totalPayout === 0,
};

export const satisfiesForce = (force: SlotForce, outcome: SlotRoundOutcome): boolean => scenarios[force](outcome);

/** QA only: plays real rounds until one fits the scenario. */
export function forceSlots(force: SlotForce, bet: number, rng: Rng, maxTries = 500_000): SlotRoundOutcome {
  for (let i = 0; i < maxTries; i++) {
    const outcome = playSlots(bet, rng);
    if (satisfiesForce(force, outcome)) return { ...outcome, forced: true };
  }
  throw new Error('force_failed');
}

import {
  applyBus, type Grid, type GridEvaluation, type Mask, type SlotRoundOutcome, type WholeAmount,
} from '../../../supabase/functions/_shared/engine/index.ts';

/** One effect of the returned outcome. `win` is the counter after the step. */
export type Step = { grid: Grid; win: WholeAmount; island?: { spin: number; of: number } } & (
  | { kind: 'reels'; heldReel: number | null }
  | { kind: 'bus'; reel: number }
  | { kind: 'lines'; evaluation: GridEvaluation }
  | { kind: 'blackout'; held: Mask }
  | { kind: 'lendLease'; multiplier: number }
  | { kind: 'envelopes'; betMultiplier: number; amount: WholeAmount; before: WholeAmount }
  | { kind: 'island' }
  | { kind: 'freeSpin'; evaluation: GridEvaluation; sticky: Mask }
  | { kind: 'islandTotal'; amount: WholeAmount }
  | { kind: 'confiscated'; amount: WholeAmount }
);

const add = (a: WholeAmount, b: WholeAmount): WholeAmount => {
  const sum = BigInt(a) + BigInt(b);
  return sum <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(sum) : sum.toString();
};

/** The effects of a round in the order of SPEC 8.3. The outcome decides everything, nothing is drawn here. */
export function stepsOf(o: SlotRoundOutcome): Step[] {
  const steps: Step[] = [{ kind: 'reels', grid: o.initialGrid, heldReel: o.bus?.reel ?? null, win: 0 }];
  let grid = o.initialGrid;
  if (o.bus) {
    grid = applyBus(grid, o.bus.reel);
    steps.push({ kind: 'bus', reel: o.bus.reel, grid, win: 0 });
  }
  if (o.blackout) {
    // The first evaluation is a preview. The final one replaces it, so the counter is set and not added to.
    steps.push({ kind: 'lines', grid, evaluation: o.blackout.before, win: o.blackout.before.win });
    steps.push({ kind: 'blackout', grid, held: o.blackout.held, win: o.blackout.before.win });
  }
  if (o.base.win !== 0) steps.push({ kind: 'lines', grid: o.base.grid, evaluation: o.base, win: o.base.win });
  if (o.lendLease) steps.push({ kind: 'lendLease', grid: o.base.grid, multiplier: o.lendLease.multiplier, win: o.baseWin });

  let win = o.baseWin;
  if (o.envelopes) {
    win = add(win, o.envelopes.amount);
    steps.push({ kind: 'envelopes', grid: o.base.grid, betMultiplier: o.envelopes.betMultiplier, amount: o.envelopes.amount, before: o.baseWin, win });
  }
  if (o.freeSpins) {
    const of = o.freeSpins.awarded;
    steps.push({ kind: 'island', grid: o.base.grid, win, island: { spin: 0, of } });
    o.freeSpins.spins.forEach((s, i) => {
      win = add(win, s.evaluation.win);
      steps.push({ kind: 'freeSpin', grid: s.grid, sticky: s.sticky, evaluation: s.evaluation, win, island: { spin: i + 1, of } });
    });
    const last = o.freeSpins.spins.at(-1)!;
    steps.push({ kind: 'islandTotal', grid: last.grid, amount: o.freeSpins.win, win, island: { spin: of, of } });
  }
  if (o.confiscated !== 0) steps.push({ kind: 'confiscated', grid: steps.at(-1)!.grid, amount: o.confiscated, win: o.totalPayout });
  return steps;
}

/** Time of one step, never above two seconds. The envelope waits for a tap and then uses its time. */
export function durationOf(step: Step, reduced: boolean): number {
  if (reduced) return 300;
  switch (step.kind) {
    case 'reels': return 1200;
    case 'lines': return Math.min(2000, Math.max(800, 450 * step.evaluation.lineWins.length));
    case 'freeSpin': return step.evaluation.win === 0 ? 900 : 1500;
    default: return 1800;
  }
}

const STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** Stakes for the − and + buttons: the fixed list from the configured minimum up. */
export const betSteps = (minBet: number): number[] => [...new Set([Math.ceil(minBet / 10) * 10, ...STEPS.filter((s) => s >= minBet)])];

/** The largest stake: the balance rounded down to a multiple of 10. */
export const largestBet = (balance: number): number => Math.floor(balance / 10) * 10;

export const lowerBet = (bet: number, minBet: number): number => betSteps(minBet).findLast((s) => s < bet) ?? betSteps(minBet)[0]!;
export const higherBet = (bet: number, minBet: number): number => betSteps(minBet).find((s) => s > bet) ?? bet;

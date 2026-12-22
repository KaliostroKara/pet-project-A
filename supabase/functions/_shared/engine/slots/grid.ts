import { toWhole, type WholeAmount } from '../whole.ts';
import { slotConfig, type SlotSymbol } from './config.ts';

export type Grid = SlotSymbol[][]; // grid[reel][row], 5×3
export type Mask = boolean[][];

export interface LineWin {
  line: number;
  symbol: SlotSymbol;
  count: 3 | 4 | 5;
  /** Paytable value, already doubled in free spins. */
  multiplier: number;
  amount: WholeAmount;
}

export interface GridEvaluation {
  lineWins: LineWin[];
  win: WholeAmount;
  winningCells: Mask;
  scatterCount: number;
  envelopeCount: number;
}

const { lines, paytableLineBetMultipliers: paytable, features } = slotConfig;
const REELS = 5;
const ROWS = 3;

export const emptyMask = (): Mask => Array.from({ length: REELS }, () => [false, false, false]);

const count = (grid: Grid, symbol: SlotSymbol): number =>
  grid.reduce((sum, reel) => sum + reel.filter((s) => s === symbol).length, 0);

function pays(symbol: SlotSymbol, run: number): number {
  if (run < 3 || symbol === 'eagle' || symbol === 'envelope') return 0;
  return paytable[symbol][run - 3]!;
}

/** The better of the pure wild run and the run of the first other symbol. A tie goes to the wild run. */
function bestRun(grid: Grid, rows: number[]): { symbol: SlotSymbol; run: number; value: number } {
  let wilds = 0;
  while (wilds < REELS && grid[wilds]![rows[wilds]!] === 'sabre') wilds++;
  const wild = { symbol: 'sabre' as SlotSymbol, run: wilds, value: pays('sabre', wilds) };
  if (wilds === REELS) return wild;

  const symbol = grid[wilds]![rows[wilds]!]!;
  let run = wilds + 1;
  while (run < REELS && (grid[run]![rows[run]!] === symbol || grid[run]![rows[run]!] === 'sabre')) run++;
  const value = pays(symbol, run);
  return value > wild.value ? { symbol, run, value } : wild;
}

export function evaluateGrid(grid: Grid, lineBet: number, multiplier: 1 | 2 = 1): GridEvaluation {
  const winningCells = emptyMask();
  const lineWins: LineWin[] = [];
  let win = 0n;
  lines.forEach((rows, i) => {
    const best = bestRun(grid, rows);
    if (best.value === 0) return;
    const amount = BigInt(lineBet) * BigInt(best.value * multiplier);
    win += amount;
    for (let reel = 0; reel < best.run; reel++) winningCells[reel]![rows[reel]!] = true;
    lineWins.push({
      line: i + 1, symbol: best.symbol, count: best.run as 3 | 4 | 5, multiplier: best.value * multiplier, amount: toWhole(amount),
    });
  });
  return { lineWins, win: toWhole(win), winningCells, scatterCount: count(grid, 'eagle'), envelopeCount: count(grid, 'envelope') };
}

/** «Бусифікація»: every low card on the chosen reel becomes a wild. */
export function applyBus(grid: Grid, reel: 1 | 2 | 3): Grid {
  return grid.map((symbols, i) =>
    (i === reel ? symbols.map((s) => (features.busConverts.includes(s) ? 'sabre' : s)) : [...symbols]));
}

/** «Блекаут»: held cells stay, every other cell takes the respin window at the same place. */
export function applyBlackout(grid: Grid, held: Mask, respinWindow: Grid): Grid {
  return grid.map((symbols, reel) => symbols.map((s, row) => (held[reel]![row] ? s : respinWindow[reel]![row]!)));
}

/** Free spins: wilds that landed earlier cover their cells, and new ones join them. */
export function applySticky(window: Grid, sticky: Mask): { grid: Grid; sticky: Mask } {
  const grid = window.map((symbols, reel) => symbols.map((s, row) => (sticky[reel]![row] ? 'sabre' : s)));
  return { grid, sticky: grid.map((symbols) => symbols.map((s) => s === 'sabre')) };
}

export function windowOf(strips: SlotSymbol[][], stops: number[]): Grid {
  return stops.map((stop, reel) => {
    const strip = strips[reel]!;
    return Array.from({ length: ROWS }, (_, row) => strip[(stop + row) % strip.length]!);
  });
}

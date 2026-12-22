import type { RouletteBet } from '../../../supabase/functions/_shared/engine/index.ts';

type WithoutAmount<T> = T extends unknown ? Omit<T, 'amount'> : never;
export type Shape = WithoutAmount<RouletteBet>;

export interface Spot {
  key: string;
  shape: Shape;
  /** Numbers or index for the label. */
  label: string;
  column: string;
  row: string;
}

/**
 * Tap targets on a grid of 44 px tracks. Every number owns a track, and the tracks between numbers
 * take the splits, corners, streets and lines. Rows 1–5 hold numbers, 6 streets and lines,
 * 7 dozens, 8 the even-money bets. Column 1 is zero, column 26 the 2-to-1 bets.
 */
export const COLUMNS = 26;
export const ROWS = 8;
const STREETS = Array.from({ length: 12 }, (_, i) => i);
export const columnOf = (n: number) => 2 * Math.floor((n - 1) / 3) + 3;
export const rowOf = (n: number) => 5 - 2 * ((n - 1) % 3);

const spot = (shape: Shape, column: number | string, row: number | string): Spot => {
  const label = 'numbers' in shape ? shape.numbers.join('–') : 'index' in shape ? String(shape.index) : '';
  return { key: `${shape.type}:${label}`, shape, label, column: String(column), row: String(row) };
};

export const SPOTS: Spot[] = [
  spot({ type: 'straight', numbers: [0] }, 1, '1 / 6'),
  ...[1, 2, 3].map((n) => spot({ type: 'split', numbers: [0, n] }, 2, rowOf(n))),
  ...Array.from({ length: 36 }, (_, i) => i + 1).flatMap((n) => {
    const column = columnOf(n);
    const row = rowOf(n);
    const upper = n % 3 !== 0;
    return [
      spot({ type: 'straight', numbers: [n] }, column, row),
      ...(upper ? [spot({ type: 'split', numbers: [n, n + 1] }, column, row - 1)] : []),
      ...(n <= 33 ? [spot({ type: 'split', numbers: [n, n + 3] }, column + 1, row)] : []),
      ...(upper && n <= 32 ? [spot({ type: 'corner', numbers: [n, n + 1, n + 3, n + 4] }, column + 1, row - 1)] : []),
    ];
  }),
  ...STREETS.map((s) => spot({ type: 'street', numbers: [1, 2, 3].map((k) => 3 * s + k) }, 2 * s + 3, 6)),
  ...STREETS.slice(0, 11).map((s) => spot({ type: 'line', numbers: [1, 2, 3, 4, 5, 6].map((k) => 3 * s + k) }, 2 * s + 4, 6)),
  ...([1, 2, 3] as const).map((index) => spot({ type: 'column', index }, COLUMNS, 7 - 2 * index)),
  ...([1, 2, 3] as const).map((index) => spot({ type: 'dozen', index }, `${8 * index - 5} / span 8`, 7)),
  ...(['low', 'even', 'red', 'black', 'odd', 'high'] as const).map((type, i) => spot({ type }, `${4 * i + 3} / span 4`, 8)),
];

const PRESETS = [10, 50, 100, 500, 1000, 5000];

/** Chip values that satisfy the configured minimum. The minimum itself is always offered. */
export const chipValues = (minBet: number): number[] =>
  [...new Set([minBet, ...PRESETS.filter((v) => v >= minBet)])];

export const spotKey = (bet: Shape): string =>
  `${bet.type}:${'numbers' in bet ? bet.numbers.join('–') : 'index' in bet ? bet.index : ''}`;

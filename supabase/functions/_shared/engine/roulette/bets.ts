export type InsideType = 'straight' | 'split' | 'street' | 'corner' | 'line';
export type EvenMoneyType = 'red' | 'black' | 'even' | 'odd' | 'low' | 'high';

export type RouletteBet =
  | { type: InsideType; numbers: number[]; amount: number }
  | { type: 'dozen' | 'column'; index: 1 | 2 | 3; amount: number }
  | { type: EvenMoneyType; amount: number };

export const RED_NUMBERS: readonly number[] = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];

export const ODDS: Record<RouletteBet['type'], number> = {
  straight: 35, split: 17, street: 11, corner: 8, line: 5, dozen: 2, column: 2,
  red: 1, black: 1, even: 1, odd: 1, low: 1, high: 1,
};

const isInside = (type: string): type is InsideType =>
  type === 'straight' || type === 'split' || type === 'street' || type === 'corner' || type === 'line';

export function colorOf(n: number): 'green' | 'red' | 'black' {
  return n === 0 ? 'green' : RED_NUMBERS.includes(n) ? 'red' : 'black';
}

/** Whether a result number wins the bet. Zero loses every outside bet. */
export function wins(bet: RouletteBet, n: number): boolean {
  switch (bet.type) {
    case 'straight': case 'split': case 'street': case 'corner': case 'line':
      return bet.numbers.includes(n);
    case 'dozen': return n > 0 && Math.ceil(n / 12) === bet.index;
    case 'column': return n > 0 && n % 3 === bet.index % 3;
    case 'red': return colorOf(n) === 'red';
    case 'black': return colorOf(n) === 'black';
    case 'even': return n > 0 && n % 2 === 0;
    case 'odd': return n % 2 === 1;
    case 'low': return n >= 1 && n <= 18;
    case 'high': return n >= 19;
  }
}

/** Shape check of an inside bet. The numbers are already sorted ascending. */
function isValidShape(type: InsideType, numbers: number[]): boolean {
  const [a, b] = numbers as [number, number];
  const offsets = (expected: number[]) =>
    numbers.length === expected.length && numbers.every((n, i) => n === a + expected[i]!);
  switch (type) {
    case 'straight': return numbers.length === 1;
    case 'split':
      if (numbers.length !== 2) return false;
      if (a === 0) return b >= 1 && b <= 3;
      return b - a === 3 || (b - a === 1 && a % 3 !== 0);
    case 'street': return a % 3 === 1 && a <= 34 && offsets([0, 1, 2]);
    case 'corner': return a % 3 !== 0 && a <= 32 && offsets([0, 1, 3, 4]);
    case 'line': return a % 3 === 1 && a <= 31 && offsets([0, 1, 2, 3, 4, 5]);
  }
}

function hasExactKeys(value: object, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((k) => Object.hasOwn(value, k));
}

/** The canonical form of one entry, or null when it is not a valid bet. */
function normalizeBet(value: unknown, minBet: number): RouletteBet | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, amount, numbers, index } = value as Record<string, unknown>;
  if (typeof type !== 'string' || !Object.hasOwn(ODDS, type)) return null;
  if (!Number.isSafeInteger(amount) || (amount as number) < minBet) return null;
  const stake = amount as number;

  if (isInside(type)) {
    if (!hasExactKeys(value, ['type', 'numbers', 'amount']) || !Array.isArray(numbers) || numbers.length === 0) return null;
    if (!numbers.every((n) => Number.isInteger(n) && n >= 0 && n <= 36)) return null;
    const sorted = (numbers as number[]).map((n) => n + 0).sort((x, y) => x - y);
    return isValidShape(type, sorted) ? { type, numbers: sorted, amount: stake } : null;
  }
  if (type === 'dozen' || type === 'column') {
    if (!hasExactKeys(value, ['type', 'index', 'amount'])) return null;
    return index === 1 || index === 2 || index === 3 ? { type, index, amount: stake } : null;
  }
  return hasExactKeys(value, ['type', 'amount']) ? { type: type as EvenMoneyType, amount: stake } : null;
}

/** Validates and normalizes a bet list. Entry order and duplicates are kept. */
export function validateRouletteBets(
  bets: unknown, opts: { minBet: number; maxBets: number },
): { ok: true; bets: RouletteBet[]; totalBet: number } | { ok: false; error: string } {
  if (!Array.isArray(bets) || bets.length === 0) return { ok: false, error: 'empty' };
  if (bets.length > opts.maxBets) return { ok: false, error: 'too_many_bets' };
  const normalized: RouletteBet[] = [];
  let total = 0n;
  for (const value of bets) {
    const bet = normalizeBet(value, opts.minBet);
    if (!bet) return { ok: false, error: 'invalid_bet' };
    normalized.push(bet);
    total += BigInt(bet.amount);
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return { ok: false, error: 'total_too_large' };
  return { ok: true, bets: normalized, totalBet: Number(total) };
}

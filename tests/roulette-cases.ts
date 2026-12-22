import { readFileSync } from 'node:fs';

/** Rows of docs/acceptance/roulette.csv: one valid bet and its gross payout on each number. */
export function rouletteCases(): Array<{ id: string; bet: unknown; payouts: number[] }> {
  const [, ...lines] = readFileSync('docs/acceptance/roulette.csv', 'utf8').trim().split(/\r?\n/);
  return lines.map((line) => {
    const match = /^(\w+),"(.*)",([\d,]+)$/.exec(line);
    if (!match) throw new Error(`Unreadable row: ${line}`);
    return { id: match[1]!, bet: JSON.parse(match[2]!.replaceAll('""', '"')), payouts: match[3]!.split(',').map(Number) };
  });
}

/** Sanity check of the roulette return: npm run sim:roulette -- --spins 1000000 --seed 42 */
import { parseArgs } from 'node:util';
import { playRoulette, seededRng, type RouletteBet } from '../supabase/functions/_shared/engine/index.ts';

const { values } = parseArgs({ options: {
  spins: { type: 'string', default: '1000000' }, seed: { type: 'string', default: '42' },
} });
const spins = Number(values.spins);
const rng = seededRng(Number(values.seed));

const bets: Record<string, RouletteBet> = {
  straight: { type: 'straight', numbers: [17], amount: 100 },
  corner: { type: 'corner', numbers: [1, 2, 4, 5], amount: 100 },
  dozen: { type: 'dozen', index: 2, amount: 100 },
  red: { type: 'red', amount: 100 },
};
console.log(`seed ${values.seed}, ${spins} spins per bet, exact return 36/37 = ${((36 / 37) * 100).toFixed(4)}%`);
for (const [name, bet] of Object.entries(bets)) {
  let paid = 0;
  let squares = 0;
  for (let i = 0; i < spins; i++) {
    const ratio = playRoulette([bet], rng).totalPayout / 100;
    paid += ratio;
    squares += ratio * ratio;
  }
  const mean = paid / spins;
  const half = 1.96 * Math.sqrt((squares / spins - mean * mean) / spins);
  const inside = Math.abs(mean - 36 / 37) <= half * 1.5;
  console.log(`${name.padEnd(9)} RTP ${(mean * 100).toFixed(3)}% ± ${(half * 100).toFixed(3)} ${inside ? '' : '← check'}`);
}

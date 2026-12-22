/** Return of the slot rules over paid rounds: npm run sim:slots -- --spins 10000000 --seed 42 [--out file] */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { playSlots, seededRng, slotConfig } from '../supabase/functions/_shared/engine/index.ts';

const { values } = parseArgs({ options: {
  spins: { type: 'string', default: '10000000' }, seed: { type: 'string', default: '42' },
  out: { type: 'string', default: 'docs/rtp-report.md' },
} });
const spins = Number(values.spins);
const seed = Number(values.seed);
if (!Number.isSafeInteger(spins) || spins < 2 || !Number.isSafeInteger(seed)) throw new Error('Bad --spins or --seed');
const BET = 100;

const buckets: Array<{ name: string; below: number; count: number }> = [
  ['0', Number.MIN_VALUE], ['under 1×', 1], ['1×', 1 + Number.EPSILON], ['1–2×', 2], ['2–5×', 5], ['5–10×', 10], ['10–20×', 20],
  ['20–50×', 50], ['50–100×', 100], ['100–500×', 500], ['500–5,000×', 5000], ['5,000× (cap)', Infinity],
].map(([name, below]) => ({ name: name as string, below: below as number, count: 0 }));
const triggers = { 'Free spins': 0, Envelopes: 0, 'Free spins and envelopes': 0, Bus: 0, Blackout: 0, 'Lend-Lease': 0 };
const checkpoints: Array<[number, number]> = [];
let total = 0, base = 0, envelopes = 0, free = 0, excess = 0, hits = 0, profits = 0, evens = 0, capped = 0, squares = 0, max = 0;

const rng = seededRng(seed);
for (let i = 1, next = 1000; i <= spins; i++) {
  const o = playSlots(BET, rng);
  const ratio = o.totalPayout / BET;
  total += o.totalPayout;
  squares += ratio * ratio;
  base += Number(o.baseWin);
  if (o.envelopes) { triggers.Envelopes++; envelopes += Number(o.envelopes.amount); }
  if (o.freeSpins) { triggers['Free spins']++; free += Number(o.freeSpins.win); }
  if (o.freeSpins && o.envelopes) triggers['Free spins and envelopes']++;
  if (o.bus) triggers.Bus++;
  if (o.blackout) triggers.Blackout++;
  if (o.lendLease) triggers['Lend-Lease']++;
  if (o.confiscated !== 0) { capped++; excess += Number(o.confiscated); }
  if (ratio > 0) hits++;
  if (ratio > 1) profits++;
  if (ratio === 1) evens++;
  if (ratio > max) max = ratio;
  buckets.find((b) => ratio < b.below || b.below === Infinity)!.count++;
  if (i === next) { checkpoints.push([i, total]); next *= 10; }
}

const n = (v: number) => v.toLocaleString('en-US');
const pct = (v: number, digits = 4) => `${(v * 100).toFixed(digits)}%`;
const mean = total / BET / spins;
const sd = Math.sqrt((squares - spins * mean * mean) / (spins - 1));
const half = (1.96 * sd) / Math.sqrt(spins);
const expected: Record<string, number> = seed === 42
  ? slotRefs().totalPayoutAfterRounds : seed === 2026 ? { 1000000: slotRefs().seed2026_1000000 } : {};
function slotRefs() {
  return (slotConfig as unknown as { referenceChecksums: { totalPayoutAfterRounds: Record<string, number>; seed2026_1000000: number } }).referenceChecksums;
}
const verdict = (rounds: number, sum: number) => (expected[rounds] === undefined ? 'no reference' : expected[rounds] === sum ? 'exact match' : `MISMATCH, expected ${n(expected[rounds])}`);
const checksum = createHash('sha256').update(JSON.stringify({ b: slotConfig.baseStrips, f: slotConfig.freeSpinStrips })).digest('hex');

const report = `# Slot return report

Written by \`npm run sim:slots -- --spins ${spins} --seed ${seed}\`. One observation is one paid round with all its bonus spins.

| | |
|---|---|
| Rules version | ${slotConfig.rulesVersion} |
| Strip checksum | \`${checksum}\` |
| Random source | mulberry32, seed ${seed}, rejection sampling |
| Paid rounds × stake | ${n(spins)} × ${BET} |
| Total payout | ${n(total)} |
| RTP | ${pct(mean)} |
| 95% interval | ${pct(mean - half)} – ${pct(mean + half)} |
| Standard deviation per round | ${sd.toFixed(6)} |
| Hit frequency (payout > 0) | ${pct(hits / spins)} (${n(hits)}) |
| Profit frequency (payout > stake) | ${pct(profits / spins)} (${n(profits)}) |
| Break-even rounds | ${pct(evens / spins)} (${n(evens)}) |
| Largest win | ${n(max)} × stake |
| Capped rounds | ${n(capped)}, excess ${n(excess)} |

## Totals against SPEC 6.2

| Rounds | Total payout | Check |
|---:|---:|---|
${checkpoints.map(([r, sum]) => `| ${n(r)} | ${n(sum)} | ${verdict(r, sum)} |`).join('\n')}

## Contributions before the cap

| Part | Amount | Points of RTP |
|---|---:|---:|
| Base game after Lend-Lease | ${n(base)} | ${pct(base / BET / spins)} |
| Envelopes | ${n(envelopes)} | ${pct(envelopes / BET / spins)} |
| Free spins | ${n(free)} | ${pct(free / BET / spins)} |

## Features

| Feature | Rounds | One in |
|---|---:|---:|
${Object.entries(triggers).map(([name, c]) => `| ${name} | ${n(c)} | ${c ? n(Math.round(spins / c)) : '–'} |`).join('\n')}

## Win sizes

| Payout | Rounds | Share |
|---|---:|---:|
${buckets.map((b) => `| ${b.name} | ${n(b.count)} | ${pct(b.count / spins)} |`).join('\n')}
`;
writeFileSync(values.out, report);
console.log(report);
if (checkpoints.some(([r, sum]) => verdict(r, sum).startsWith('MISMATCH'))) process.exitCode = 1;

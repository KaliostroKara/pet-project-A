import { uk } from '../content/uk.ts';
import { formatChips, formatSigned } from '../lib/format.ts';

/** Stake, gross payout and net result of one round. */
export function RoundSummary({ stake, payout }: { stake: number; payout: number }) {
  const net = payout - stake;
  const cell = (label: string, value: string, tone = '') => (
    <div>
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={`font-heading text-xl ${tone}`}>{value}</dd>
    </div>
  );
  return (
    <dl className="grid grid-cols-3 gap-2">
      {cell(uk.game.stake, formatChips(stake))}
      {cell(uk.game.payout, formatChips(payout))}
      {cell(uk.game.result, formatSigned(net), net > 0 ? 'text-gold' : '')}
    </dl>
  );
}

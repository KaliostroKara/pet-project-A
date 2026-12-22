import type { SlotRoundOutcome, WholeAmount } from '../../../supabase/functions/_shared/engine/index.ts';
import { fill, uk } from '../../content/uk.ts';
import { formatChips } from '../../lib/format.ts';

/** Where the payout of a round came from. Nothing is listed for a plain loss. */
export function SlotParts({ outcome: o }: { outcome: SlotRoundOutcome }) {
  const parts: Array<[string, WholeAmount | null]> = [];
  if (o.bus) parts.push([uk.featureBus, null]);
  if (o.blackout) parts.push([uk.featureBlackout, null]);
  if (o.lendLease) parts.push([fill(uk.featureLendLease, { mult: String(o.lendLease.multiplier) }), null]);
  if (o.baseWin !== 0) parts.push([uk.slots.lines, o.baseWin]);
  if (o.envelopes) parts.push([fill(uk.slots.envelopes, { mult: String(o.envelopes.betMultiplier) }), o.envelopes.amount]);
  if (o.freeSpins) parts.push([fill(uk.slots.freeSpins, { count: String(o.freeSpins.awarded) }), o.freeSpins.win]);
  if (o.confiscated !== 0) parts.push([uk.confiscated, o.confiscated]);
  if (parts.length === 0) return null;
  return (
    <ul className="text-sm text-muted">
      {parts.map(([name, amount]) => <li key={name}>{name}{amount !== null && `: ${formatChips(amount)}`}</li>)}
    </ul>
  );
}

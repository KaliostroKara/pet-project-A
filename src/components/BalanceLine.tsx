import { uk } from '../content/uk.ts';
import { formatChips } from '../lib/format.ts';
import { Badge } from './ui/index.tsx';

export function BalanceLine({ balance, isTest }: { balance: number; isTest: boolean }) {
  return (
    <p className="flex flex-wrap items-center gap-3">
      <span className="text-sm text-muted">{uk.game.unit}</span>
      <span data-testid="balance" className="font-heading text-2xl font-bold text-gold">{formatChips(balance)}</span>
      {isTest && <Badge>{uk.common.testBadge}</Badge>}
    </p>
  );
}

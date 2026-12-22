import { useState } from 'react';
import { fill, uk } from '../../content/uk.ts';
import type { WholeAmount } from '../../lib/format.ts';
import { formatChips } from '../../lib/format.ts';

/** The prize is already decided by the server. The tap only chooses which envelope shows it. */
export function Envelopes({ amount, betMultiplier, onOpened }: { amount: WholeAmount; betMultiplier: number; onOpened: () => void }) {
  const [opened, setOpened] = useState<number | null>(null);
  const open = (i: number) => {
    if (opened !== null) return;
    setOpened(i);
    onOpened();
  };
  return (
    <div className="flex w-full flex-col gap-3">
      <p className="font-heading text-xl font-bold uppercase">{uk.featureEnvelopes}</p>
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((i) => (
          <button
            key={i} type="button" onClick={() => open(i)} aria-label={opened === null ? fill(uk.slots.envelope, { n: String(i + 1) }) : undefined}
            aria-disabled={opened !== null}
            className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-md border-2 p-1 text-sm ${opened === i ? 'border-gold bg-gold text-ink' : 'border-flame bg-panel'}`}
          >
            {opened === null ? <span aria-hidden className="text-4xl">✉️</span>
              : opened === i ? <strong>{fill(uk.slots.prize, { amount: formatChips(amount) })}</strong>
                : <span>{uk.envelopeOther}</span>}
          </button>
        ))}
      </div>
      {opened !== null && betMultiplier === 1 && <p role="status">{uk.envelopeMajor}</p>}
    </div>
  );
}

import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { slotConfig, type SlotRoundOutcome } from '../../../supabase/functions/_shared/engine/index.ts';
import { Button } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { useReducedMotion } from '../../hooks/useReducedMotion.ts';
import { assetUrl } from '../../lib/assets.ts';
import { formatChips } from '../../lib/format.ts';
import { Envelopes } from './Envelopes.tsx';
import { durationOf, stepsOf, type Step } from './playback.ts';
import { Reels } from './Reels.tsx';

const images: Partial<Record<Step['kind'], string>> = {
  bus: 'fx/fx_bus', blackout: 'fx/fx_blackout', lendLease: 'fx/fx_lendlease', envelopes: 'fx/fx_envelopes', confiscated: 'fx/fx_confiscated', island: 'bg/bg_island',
};

function caption(step: Step): string | null {
  switch (step.kind) {
    case 'bus': return `🚌 ${uk.featureBus}`;
    case 'blackout': return `🔦 ${uk.featureBlackout}`;
    case 'lendLease': return `📦 ${fill(uk.featureLendLease, { mult: String(step.multiplier) })}`;
    case 'island': return `🏝️ ${uk.featureIsland}`;
    case 'islandTotal': return fill(uk.slots.islandTotal, { amount: formatChips(step.amount) });
    case 'confiscated': return `${uk.confiscated}: ${formatChips(step.amount)}`;
    default: return null;
  }
}

/** Counts `parts` equal ticks over the duration of a step. */
function useTicks(durationMs: number, parts: number): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), durationMs / parts);
    return () => window.clearInterval(timer);
  }, [durationMs, parts]);
  return Math.min(tick, parts);
}

function StepView({ step, onDone }: { step: Step; onDone: () => void }) {
  const durationMs = durationOf(step, useReducedMotion());
  const [waiting, setWaiting] = useState(step.kind === 'envelopes');
  const finished = useEffectEvent(onDone); // a render of the page must not restart the step
  useEffect(() => {
    if (waiting) return;
    const timer = window.setTimeout(() => finished(), durationMs);
    return () => window.clearTimeout(timer);
  }, [waiting, durationMs]);

  const evaluation = step.kind === 'lines' || step.kind === 'freeSpin' ? step.evaluation : null;
  const lines = evaluation?.lineWins ?? [];
  const tick = useTicks(durationMs, step.kind === 'reels' ? 6 : Math.max(1, lines.length));
  const line = lines[Math.min(tick, lines.length - 1)];
  const lit = step.kind === 'blackout' ? step.held : line
    ? step.grid.map((symbols, reel) => symbols.map((_, row) => reel < line.count && slotConfig.lines[line.line - 1]![reel] === row)) : null;
  const stopped = (reel: number) => {
    if (step.kind === 'reels') return reel < tick && reel !== step.heldReel;
    return true;
  };
  const text = caption(step);
  const image = images[step.kind] ? assetUrl(images[step.kind]!) : null;

  return (
    <>
      <div className="relative">
        <Reels grid={step.grid} stopped={stopped} lit={lit} dark={step.kind === 'blackout'} sticky={step.kind === 'freeSpin' ? step.sticky : null} island={!!step.island} />
        {step.kind === 'bus' && <span aria-hidden className="bus-drive absolute top-1/3 z-10 text-6xl">🚌</span>}
        {text && (
          <div className="absolute inset-x-2 top-0 z-10 flex -translate-y-1/2 flex-col items-center rounded-md border-4 border-flame bg-ink p-2 text-center">
            {image && <img src={image} alt="" className="max-h-40 object-contain" />}
            <p role="status" className="font-heading text-xl font-bold uppercase text-flame">{text}</p>
          </div>
        )}
        {step.kind === 'envelopes' && (
          <div className="absolute inset-0 grid place-items-center overflow-auto rounded-md border-4 border-flame bg-ink/95 bg-cover p-3" style={image ? { backgroundImage: `url(${image})` } : undefined}>
            <Envelopes amount={step.amount} betMultiplier={step.betMultiplier} onOpened={() => setWaiting(false)} />
          </div>
        )}
      </div>
      <p className="min-h-6 text-center text-sm text-muted">
        {step.island && step.island.spin > 0 && `${uk.featureIsland} · ${fill(uk.slots.spinOf, { n: String(step.island.spin), total: String(step.island.of) })}`}
        {step.island && line && ' · '}
        {line && `${fill(uk.slots.line, { n: String(line.line), symbol: uk.slots.symbols[line.symbol], count: String(line.count) })} = ${formatChips(line.amount)}`}
      </p>
      <p className="text-center">
        {uk.slots.win}: <strong className="font-heading text-2xl text-gold">{formatChips(step.kind === 'envelopes' && waiting ? step.before : step.win)}</strong>
      </p>
    </>
  );
}

/** Plays the returned outcome. Skipping changes nothing about the award. */
export function Playback({ outcome, onDone }: { outcome: SlotRoundOutcome; onDone: () => void }) {
  const steps = useMemo(() => stepsOf(outcome), [outcome]);
  const [index, setIndex] = useState(0);
  const next = () => (index + 1 < steps.length ? setIndex(index + 1) : onDone());
  return (
    <div className="flex flex-col gap-2">
      <StepView key={index} step={steps[index]!} onDone={next} />
      <div className="flex justify-center gap-3">
        <Button variant="secondary" onClick={next}>{uk.slots.next}</Button>
        <Button variant="secondary" onClick={onDone}>{uk.slots.skip}</Button>
      </div>
    </div>
  );
}

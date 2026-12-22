import { slotConfig, type Grid, type Mask, type SlotSymbol } from '../../../supabase/functions/_shared/engine/index.ts';
import { uk } from '../../content/uk.ts';
import { assetUrl } from '../../lib/assets.ts';

const emoji: Partial<Record<SlotSymbol, string>> = {
  sabre: '🗡️', eagle: '🦅', envelope: '✉️', loaf: '🍞', trident: '🔱', mace: '⚜️', patriot: '🚀', liberty: '🗽',
};

function Symbol({ symbol }: { symbol: SlotSymbol }) {
  const image = assetUrl(`symbols/${symbol}`);
  if (image) return <img src={image} alt={uk.slots.symbols[symbol]} className="size-full object-contain p-1" />;
  return <span role="img" aria-label={uk.slots.symbols[symbol]}>{emoji[symbol] ?? symbol}</span>;
}

const tile = 'grid aspect-square place-items-center overflow-hidden rounded border font-heading text-[clamp(1.5rem,9vw,3.5rem)] font-bold leading-none';

/** 5×3 window. `stopped` reels show the grid, the others turn. */
export function Reels({ grid, stopped, lit, dark, sticky, island }: {
  grid: Grid; stopped: (reel: number) => boolean; lit: Mask | null; dark: boolean; sticky: Mask | null; island: boolean;
}) {
  return (
    <div className={`grid grid-cols-5 gap-1 rounded-lg border-4 border-gold p-1 ${island ? 'bg-lagoon' : dark ? 'bg-black' : 'bg-panel'}`} aria-label={uk.slots.reels} role="group">
      {grid.map((symbols, reel) => (
        <div key={reel} className="relative flex flex-col gap-1 overflow-hidden">
          {symbols.map((symbol, row) => {
            const on = lit?.[reel]?.[row] ?? false;
            const tone = on ? 'border-gold bg-gold/30' : sticky?.[reel]?.[row] ? 'border-flame bg-flame/30' : 'border-line bg-ink';
            return (
              <div key={row} className={`${tile} ${tone} ${stopped(reel) ? '' : 'invisible'} ${dark && !on ? 'opacity-15' : ''}`}>
                <Symbol symbol={symbol} />
              </div>
            );
          })}
          {!stopped(reel) && (
            <div aria-hidden className="reel-strip absolute inset-x-0 top-0 flex flex-col gap-1">
              {[...slotConfig.baseStrips[reel]!.slice(0, 6), ...slotConfig.baseStrips[reel]!.slice(0, 6)].map((symbol, i) => (
                <div key={i} className={`${tile} border-line bg-ink opacity-60`}>{emoji[symbol] ?? symbol}</div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

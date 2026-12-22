import { colorOf, type RouletteBet } from '../../../supabase/functions/_shared/engine/index.ts';
import { fill, uk } from '../../content/uk.ts';
import { formatChips } from '../../lib/format.ts';
import { columnOf, COLUMNS, rowOf, ROWS, SPOTS, spotKey, type Shape, type Spot } from './table.ts';

const fills = { green: 'bg-felt', red: 'bg-rouge', black: 'bg-ink' };

/** Printed number. It reaches half a track into its neighbours, where the combined bets are. */
function NumberCell({ n }: { n: number }) {
  const street = columnOf(n);
  return (
    <div
      aria-hidden
      className={`grid place-items-center border border-cream/60 font-heading text-xl font-bold ${fills[colorOf(n)]}`}
      style={{
        gridColumn: street, gridRow: rowOf(n),
        margin: `${n % 3 === 0 ? 0 : -22}px ${n > 33 ? 0 : -22}px ${n % 3 === 1 ? 0 : -22}px -22px`,
      }}
    >
      {n}
    </div>
  );
}

const outsideText = (spot: Spot): string | null => {
  switch (spot.shape.type) {
    case 'column': return uk.roulette.columnShort;
    case 'dozen': return fill(uk.roulette.bets.dozen, { n: spot.label });
    case 'straight': case 'split': case 'street': case 'corner': case 'line': return null;
    default: return uk.roulette.bets[spot.shape.type];
  }
};
const outsideFill = (type: Shape['type']) => (type === 'red' ? 'bg-rouge' : type === 'black' ? 'bg-ink' : 'bg-felt');

const compact = (amount: number) => (amount < 1000 ? String(amount) : `${Math.floor(amount / 100) / 10}K`);

export function BettingTable({ bets, winning, disabled, onPlace }: {
  bets: RouletteBet[]; winning: number | null; disabled: boolean; onPlace: (shape: Shape) => void;
}) {
  const placed = new Map<string, number>();
  for (const bet of bets) placed.set(spotKey(bet), (placed.get(spotKey(bet)) ?? 0) + bet.amount);

  return (
    <div className="overflow-x-auto pb-2" role="group" aria-label={uk.roulette.table} tabIndex={0}>
      <div
        className="grid w-max"
        style={{ gridTemplateColumns: `repeat(${COLUMNS}, 44px)`, gridTemplateRows: `repeat(${ROWS}, 44px)` }}
      >
        <div aria-hidden className="grid place-items-center rounded-l-full border border-cream/60 bg-felt font-heading text-xl font-bold" style={{ gridColumn: 1, gridRow: '1 / 6', marginRight: -22 }}>0</div>
        {Array.from({ length: 36 }, (_, i) => <NumberCell key={i} n={i + 1} />)}
        {winning !== null && winning > 0 && (
          <div aria-hidden className="pointer-events-none z-10 rounded-full border-4 border-gold" style={{ gridColumn: columnOf(winning), gridRow: rowOf(winning) }} />
        )}
        {SPOTS.map((spot) => {
          const { type } = spot.shape;
          const text = outsideText(spot);
          const amount = placed.get(spot.key);
          const plain = fill(uk.roulette.bets[type], { n: spot.label });
          const name = type === 'column' ? `${plain}, ${text}` : plain; // a voice user says what is printed
          return (
            <button
              key={spot.key}
              type="button"
              disabled={disabled}
              aria-label={amount ? fill(uk.roulette.placed, { bet: name, amount: formatChips(amount) }) : name}
              onClick={() => onPlace(spot.shape)}
              className={`relative z-10 grid place-items-center text-sm font-semibold enabled:hover:bg-gold/30 ${text ? `border border-cream/60 ${outsideFill(type)}` : ''} ${type === 'street' || type === 'line' ? 'text-muted' : ''}`}
              style={{ gridColumn: spot.column, gridRow: spot.row }}
            >
              {text}
              {!text && !amount && type !== 'straight' && <span aria-hidden className="size-1.5 rounded-full bg-cream/60" />}
              {amount !== undefined && (
                <span aria-hidden className="absolute grid size-9 place-items-center rounded-full border-2 border-dashed border-ink bg-gold text-xs font-bold text-ink">
                  {compact(amount)}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

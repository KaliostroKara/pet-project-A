import type { ReactNode } from 'react';
import { ODDS, slotConfig } from '../../supabase/functions/_shared/engine/index.ts';
import { Card } from '../components/ui/index.tsx';
import { rules } from '../content/rules.ts';
import { fill, uk } from '../content/uk.ts';
import { usePublicConfig } from '../hooks/queries.ts';
import { formatChips } from '../lib/format.ts';

const cell = 'border-b border-line px-2 py-2 text-right first:text-left';
const paid = (Object.entries(slotConfig.paytableLineBetMultipliers) as Array<[keyof typeof uk.slots.symbols, readonly number[]]>)
  .sort((a, b) => b[1][2]! - a[1][2]!);

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: Array<[string, ...ReactNode[]]> }) {
  return (
    <table className="w-full border-collapse">
      <caption className="pb-2 text-left text-sm text-muted">{caption}</caption>
      <thead><tr>{head.map((h) => <th key={h} scope="col" className={cell}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map(([name, ...values]) => (
          <tr key={name}>
            <th scope="row" className={`${cell} font-normal`}>{name}</th>
            {values.map((v, i) => <td key={i} className={cell}>{v}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Rules() {
  const { data: config } = usePublicConfig();
  const floor = config ? formatChips(config.daily_floor) : '…';
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl">{rules.title}</h1>
      <p className="rounded-md border-2 border-gold p-4 font-semibold">{rules.disclaimer}</p>

      <Card>
        <h2 className="mb-2 text-xl">{rules.general.title}</h2>
        <ul className="list-disc space-y-2 pl-5">{rules.general.items.map((text) => <li key={text}>{fill(text, { floor })}</li>)}</ul>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-xl">{uk.slotsName}</h2>
        <p>{rules.slots.intro}</p>
        <p>{rules.slots.lines}</p>
        <p>{rules.slots.wild}</p>
        <h3 className="text-lg">{rules.slots.paytable}</h3>
        <Table
          caption={rules.slots.paytableHint} head={[rules.slots.symbol, '3', '4', '5']}
          rows={paid.map(([symbol, values]) => [uk.slots.symbols[symbol], ...values.map((v) => `×${v}`)])}
        />
        <h3 className="text-lg">{rules.slots.features}</h3>
        <dl className="space-y-3">
          {rules.slots.items.map((f) => (
            <div key={f.name}>
              <dt className="font-semibold">{f.name} <span className="font-normal text-muted">({fill(rules.slots.frequency, { n: String(f.every) })})</span></dt>
              <dd>{f.text}</dd>
            </div>
          ))}
        </dl>
        <p>{rules.slots.hit}</p>
        <p>{rules.slots.cap}</p>
        <p className="font-semibold">{rules.slots.rtp}</p>
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="text-xl">{uk.rouletteName}</h2>
        <p>{rules.roulette.intro}</p>
        <Table
          caption={rules.roulette.oddsHint} head={[rules.roulette.bet, rules.roulette.odds]}
          rows={(Object.entries(rules.roulette.rows) as Array<[keyof typeof rules.roulette.rows, string]>).map(([type, name]) => [name, `${ODDS[type]} : 1`])}
        />
        <p className="font-semibold">{rules.roulette.rtp}</p>
      </Card>

      <Card>
        <h2 className="mb-2 text-lg">{rules.finePrint.title}</h2>
        <ul className="space-y-1 text-sm text-muted">{rules.finePrint.lines.map((line) => <li key={line}>* {line}</li>)}</ul>
      </Card>
    </div>
  );
}

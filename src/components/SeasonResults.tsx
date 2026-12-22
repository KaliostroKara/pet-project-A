import { fill, uk } from '../content/uk.ts';
import type { HallSeason } from '../lib/api.ts';
import { formatChips, formatSigned } from '../lib/format.ts';
import { Card } from './ui/index.tsx';

const day = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium' });

/** The final top ten of one season, in the order stored when it closed. */
export function SeasonResults({ season }: { season: HallSeason }) {
  return (
    <Card>
      <h2 className="text-xl">{season.name}</h2>
      <p className="mb-2 text-sm text-muted">{fill(uk.hall.period, { from: day.format(new Date(season.started_at)), to: day.format(new Date(season.ended_at)) })}</p>
      {season.top.length === 0 ? <p className="text-muted">{uk.hall.noPlayers}</p> : (
        <ol>
          {season.top.map((r, i) => (
            <li key={i} className="flex items-center gap-3 border-b border-line py-2 last:border-0">
              <span className="w-8 shrink-0 text-right font-heading text-xl">{r.rank}</span>
              <span className="min-w-0 grow truncate">{r.username}</span>
              <span className="shrink-0 text-right">
                <span className="block font-semibold">{formatSigned(r.net)}</span>
                <span className="block text-sm text-muted">{formatChips(r.balance)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

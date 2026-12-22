import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Loaded } from '../../components/ui/Loaded.tsx';
import { Button, Card, Field } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { api, type Stats as Data } from '../../lib/api.ts';
import { formatChips, formatSigned, kyivDate, kyivMidnight } from '../../lib/format.ts';

const percent = new Intl.NumberFormat('uk-UA', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 });
const number = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 });
const when = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short' });
const dayName = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const DAY_MS = 86_400_000;
const targets = { slots: 0.92, roulette: 0.973 };

const daysAhead = (n: number) => kyivDate(new Date(Date.now() + n * DAY_MS));

function Facts({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted">{name}</dt>
          <dd className="text-right font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One bar per day with its number beside it, so the chart is its own table. */
function DailyActive({ days }: { days: Data['daily_active'] }) {
  const most = Math.max(...days.map((d) => d.players));
  return (
    <table className="w-full">
      <thead className="sr-only"><tr><th scope="col">{uk.admin.day}</th><th scope="col">{uk.admin.players}</th></tr></thead>
      <tbody>
        {days.map((d) => (
          <tr key={d.day}>
            <th scope="row" className="w-20 py-1 pr-2 text-left text-sm font-normal whitespace-nowrap text-muted">{dayName.format(new Date(d.day))}</th>
            <td className="py-1">
              <span className="flex items-center gap-2">
                <span aria-hidden className="h-3 rounded-r bg-gold" style={{ width: `${(85 * d.players) / most}%` }} />
                <span className="text-sm">{d.players}</span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Report({ data }: { data: Data }) {
  const names = { slots: uk.slotsName, roulette: uk.rouletteName };
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(['slots', 'roulette'] as const).map((game) => {
        const g = data.games[game];
        return (
          <Card key={game}>
            <h2 className="text-xl">{names[game]}</h2>
            <p className="my-2">
              <span className="block text-sm text-muted">{uk.admin.rtp}</span>
              <span className="font-heading text-3xl font-bold">{g.rtp === null ? '—' : percent.format(g.rtp)}</span>
              <span className="ml-2 text-sm text-muted">{fill(uk.admin.rtpTarget, { value: percent.format(targets[game]) })}</span>
            </p>
            <Facts rows={[
              [uk.admin.rounds, number.format(g.rounds)], [uk.admin.bets, formatChips(g.bet)], [uk.admin.payouts, formatChips(g.payout)],
              [uk.admin.ggr, formatSigned(g.ggr)], [uk.admin.avgBet, g.avg_bet === null ? '—' : `$${number.format(g.avg_bet)}`],
            ]} />
          </Card>
        );
      })}
      <Card>
        <h2 className="mb-2 text-xl">{uk.admin.active}</h2>
        {data.daily_active.length === 0 ? <p className="text-muted">{uk.admin.nothing}</p> : <DailyActive days={data.daily_active} />}
      </Card>
      <Card>
        <h2 className="mb-2 text-xl">{uk.admin.topWins}</h2>
        {data.top_wins.length === 0 ? <p className="text-muted">{uk.admin.nothing}</p> : (
          <ol>
            {data.top_wins.map((w, i) => (
              <li key={i} className="flex justify-between gap-3 border-b border-line py-2 last:border-0">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{w.username}</span>
                  <span className="block text-sm text-muted">{names[w.game]}</span>
                  <time dateTime={w.created_at} className="text-sm text-muted">{when.format(new Date(w.created_at))}</time>
                </span>
                <span className="shrink-0 font-heading text-lg">{formatSigned(w.net)}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
      <Card>
        <h2 className="mb-2 text-xl">{uk.admin.features}</h2>
        <Facts rows={(Object.keys(uk.admin.featureNames) as Array<keyof typeof uk.admin.featureNames>).map((key) =>
          [uk.admin.featureNames[key], key === 'confiscated_amount' ? formatChips(data.slot_features[key]) : number.format(data.slot_features[key])])} />
      </Card>
      <Card>
        <h2 className="mb-2 text-xl">{uk.admin.totals}</h2>
        <Facts rows={(Object.entries(data.totals) as Array<[keyof Data['totals'], string | number]>).map(([type, total]) => [uk.history.types[type], formatSigned(total)])} />
      </Card>
    </div>
  );
}

/** Whole Kyiv days. The end day itself is not included. */
export function Stats() {
  const { data: me } = useMe();
  const [from, setFrom] = useState(() => daysAhead(-6));
  const [to, setTo] = useState(() => daysAhead(1));
  const [start, end] = [kyivMidnight(from), kyivMidnight(to)];
  const valid = start !== null && end !== null && start <= end;
  const stats = useQuery({
    queryKey: [...keys.adminStats(me?.id ?? ''), from, to],
    queryFn: () => api.adminStats(start!, end!),
    enabled: !!me && valid,
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const choose = (first: string) => {
    setFrom(first);
    setTo(daysAhead(1));
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {([['week', daysAhead(-6)], ['month', daysAhead(-29)], ['all', '2026-01-01']] as const).map(([key, first]) => (
          <Button key={key} variant={from === first && to === daysAhead(1) ? 'primary' : 'secondary'} aria-pressed={from === first && to === daysAhead(1)} onClick={() => choose(first)}>
            {uk.admin.period[key]}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={uk.admin.from} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field label={uk.admin.to} type="date" value={to} error={valid ? undefined : uk.errors.invalid_input} onChange={(e) => setTo(e.target.value)} />
      </div>
      {valid && <Loaded query={stats}>{(data) => <Report data={data} />}</Loaded>}
    </>
  );
}

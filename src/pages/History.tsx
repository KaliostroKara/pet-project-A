import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { RoundSummary } from '../components/RoundSummary.tsx';
import { Button, Card, ErrorNote, Loading } from '../components/ui/index.tsx';
import { fill, uk } from '../content/uk.ts';
import { keys, useMe } from '../hooks/queries.ts';
import { api, readRoulette, readSlots, type LedgerEntry, type Me, type Round } from '../lib/api.ts';
import { SlotParts } from './slots/SlotParts.tsx';
import { formatChips, formatSigned } from '../lib/format.ts';

const PAGE = 20;
const when = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'medium' });

function RoundRow({ round }: { round: Round }) {
  const outcome = round.game === 'roulette' ? readRoulette(round.outcome) : null;
  const slots = round.game === 'slots' ? readSlots(round.outcome) : null;
  return (
    <>
      <p className="flex flex-wrap justify-between gap-x-3">
        <span className="font-semibold">{round.game === 'slots' ? uk.slotsName : uk.rouletteName}{outcome && ` · ${outcome.number} ${uk.roulette[outcome.color]}`}</span>
        <time dateTime={round.created_at} className="text-sm text-muted">{when.format(new Date(round.created_at))}</time>
      </p>
      {round.outcome.forced === true && <p className="text-sm text-flame">{uk.history.forced}</p>}
      {slots && <SlotParts outcome={slots} />}
      <RoundSummary stake={round.bet} payout={round.payout} />
    </>
  );
}

function LedgerRow({ entry }: { entry: LedgerEntry }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <p>
        <span className="block font-semibold">{uk.history.types[entry.type]}</span>
        <time dateTime={entry.created_at} className="text-sm text-muted">{when.format(new Date(entry.created_at))}</time>
      </p>
      <p className="text-right">
        <span className="block font-heading text-lg">{formatSigned(entry.amount)}</span>
        <span className="text-sm text-muted">{fill(uk.history.balanceAfter, { amount: formatChips(entry.balance_after) })}</span>
      </p>
    </div>
  );
}

function List<T extends { id: string | number }>({ queryKey, load, empty, children }: {
  queryKey: readonly unknown[]; load: (limit: number) => Promise<T[]>; empty: string; children: (row: T) => ReactNode;
}) {
  const [limit, setLimit] = useState(PAGE);
  const rows = useQuery({ queryKey: [...queryKey, 'list', limit], queryFn: () => load(limit), placeholderData: (previous) => previous, staleTime: 0 });
  if (!rows.data) return rows.isError ? <ErrorNote error={rows.error} onRetry={() => void rows.refetch()} /> : <Loading />;
  if (rows.data.length === 0) return <p className="py-4 text-muted">{empty}</p>;
  return (
    <>
      {rows.isError && <ErrorNote error={rows.error} onRetry={() => void rows.refetch()} />}
      <ul>{rows.data.map((r) => <li key={r.id} className="border-b border-line py-3 last:border-0">{children(r)}</li>)}</ul>
      {rows.data.length >= limit && (
        <Button variant="secondary" className="w-full" onClick={() => setLimit(limit + PAGE)}>{uk.history.more}</Button>
      )}
    </>
  );
}

function Tabs({ me }: { me: Me }) {
  const [tab, setTab] = useState<'rounds' | 'ledger'>('rounds');
  return (
    <>
      <div className="flex gap-2">
        {(['rounds', 'ledger'] as const).map((t) => (
          <Button key={t} variant={t === tab ? 'primary' : 'secondary'} aria-pressed={t === tab} onClick={() => setTab(t)}>{uk.history[t]}</Button>
        ))}
      </div>
      <Card>
        {tab === 'rounds' ? (
          <List key="rounds" queryKey={keys.rounds(me.id)} load={(n) => api.getRounds(me.id, n)} empty={uk.history.noRounds}>
            {(round) => <RoundRow round={round} />}
          </List>
        ) : (
          <List key="ledger" queryKey={keys.ledger(me.id)} load={(n) => api.getLedger(me.id, n)} empty={uk.history.noLedger}>
            {(entry) => <LedgerRow entry={entry} />}
          </List>
        )}
      </Card>
    </>
  );
}

export function History() {
  const { data: me } = useMe();
  if (!me) return <Loading />;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl">{uk.history.title}</h1>
      <Tabs me={me} />
    </div>
  );
}

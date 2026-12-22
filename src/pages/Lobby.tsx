import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { Badge, Card, ErrorNote, Loading } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';
import { keys, useMe } from '../hooks/queries.ts';
import { api, type LeaderRow, type Me } from '../lib/api.ts';
import { formatChips, formatSigned } from '../lib/format.ts';

function TopFive({ me }: { me: Me }) {
  const top = useQuery({ queryKey: keys.leaderboard(me.id), queryFn: () => api.getLeaderboard(5) });

  const row = (r: LeaderRow) => (
    <li key={r.username} className={`flex items-center gap-3 border-b border-line py-2 last:border-0 ${r.is_me ? 'text-flame' : ''}`}>
      <span className="w-6 shrink-0 text-right font-heading text-xl">{r.rank}</span>
      <span className="min-w-0 grow truncate">{r.username}{r.is_me && ` (${uk.common.you})`}</span>
      <span className="shrink-0 text-right">
        <span className="block font-semibold">{formatSigned(r.net)}</span>
        <span className="block text-sm text-muted">{formatChips(r.balance)}</span>
      </span>
    </li>
  );

  return (
    <Card>
      <h2 className="mb-2 text-xl">{uk.lobby.top5}</h2>
      {top.data ? (
        top.data.length > 0 ? <ol>{top.data.map(row)}</ol> : <p className="text-muted">{uk.lobby.empty}</p>
      ) : top.isError ? (
        <ErrorNote error={top.error} onRetry={() => void top.refetch()} />
      ) : (
        <Loading />
      )}
    </Card>
  );
}

export function Lobby() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const userId = me?.id;
  useEffect(() => {
    // An admin may have edited the phrases since the last visit.
    if (userId) void queryClient.invalidateQueries({ queryKey: keys.phrases(userId) });
  }, [queryClient, userId]);
  if (!me || me.balance === null) return <Loading />;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card className="flex flex-col gap-4">
        <div>
          <h1 className="truncate text-xl normal-case">{me.username}</h1>
          <p className="mt-2 text-sm text-muted">{uk.lobby.balance}</p>
          <p className="flex flex-wrap items-center gap-3">
            <span data-testid="balance" className="font-heading text-4xl font-bold text-gold">{formatChips(me.balance)}</span>
            {me.is_test && <Badge>{uk.common.testBadge}</Badge>}
          </p>
        </div>
        {me.season_net !== null && me.rank !== null ? (
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-sm text-muted">{uk.seasonNet}</dt>
              <dd className="font-heading text-2xl">{formatSigned(me.season_net)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">{uk.lobby.myRank}</dt>
              <dd className="font-heading text-2xl">{me.rank}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-muted">{uk.lobby.noRank}</p>
        )}
      </Card>
      <TopFive me={me} />
      <nav aria-label={uk.lobby.games} className="flex flex-col gap-3 md:col-span-2">
        {([['/slots', uk.slotsName, '🎰'], ['/roulette', uk.rouletteName, '🎡']] as const).map(([path, name, icon]) => (
          <Link key={path} to={path} className="flex min-h-24 items-center justify-between gap-4 rounded-lg border-2 border-flame bg-panel p-4 font-heading text-2xl font-bold uppercase hover:bg-flame hover:text-ink">
            {name}
            <span aria-hidden className="text-4xl">{icon}</span>
          </Link>
        ))}
        <Link to="/history" className="inline-flex min-h-11 items-center self-start underline underline-offset-4">{uk.history.title}</Link>
      </nav>
    </div>
  );
}

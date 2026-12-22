import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { preloadGames } from '../app/games.ts';
import { Backdrop } from '../components/Backdrop.tsx';
import { LeaderRows } from '../components/LeaderRows.tsx';
import { Banners } from '../components/lobby/Banners.tsx';
import { SatelliteBar } from '../components/lobby/SatelliteBar.tsx';
import { WeatherWidget } from '../components/lobby/WeatherWidget.tsx';
import { useMascot } from '../components/mascot/MascotProvider.tsx';
import { Badge, Card, ErrorNote, Loading } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';
import { keys, useLeaderboard, useMe } from '../hooks/queries.ts';
import type { LeaderRow, Me } from '../lib/api.ts';
import { formatChips, formatSigned } from '../lib/format.ts';
import { greeting, leaderLine } from '../lib/lobby.ts';
import { once } from '../lib/once.ts';

const LEADER_POLL_MS = 30_000;

function TopFive({ me }: { me: Me }) {
  const { say } = useMascot();
  const top = useLeaderboard(me.id, LEADER_POLL_MS);
  const previous = useRef<LeaderRow[]>([]);
  const { data: rows } = top;
  const { id, rank } = me;

  useEffect(() => {
    if (!rows) return;
    const change = leaderLine(previous.current, rows);
    previous.current = rows;
    if (change) say(change);
    // Test accounts have no rank, so nobody greets them by it.
    if (rank !== null && once(sessionStorage, id, 'greeting')) say(greeting(rank, rows));
  }, [rows, say, id, rank]);

  return (
    <Card>
      <h2 className="mb-2 text-xl">{uk.lobby.top5}</h2>
      {rows ? <LeaderRows rows={rows} limit={5} />
        : top.isError ? <ErrorNote error={top.error} onRetry={() => void top.refetch()} /> : <Loading />}
      <Link to="/leaderboard" className="mt-2 inline-flex min-h-11 items-center underline underline-offset-4">{uk.ranking.all}</Link>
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
  useEffect(preloadGames, []);
  if (!me || me.balance === null) return <Loading page />;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Backdrop tall="bg_lobby_tall" wide="bg_lobby_wide" />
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
      <nav aria-label={uk.lobby.games} className="flex flex-col gap-3">
        {([['/slots', uk.slotsName, '🎰'], ['/roulette', uk.rouletteName, '🎡']] as const).map(([path, name, icon]) => (
          <Link key={path} to={path} className="flex min-h-24 grow items-center justify-between gap-4 rounded-lg border-2 border-flame bg-panel p-4 font-heading text-2xl font-bold uppercase hover:bg-flame hover:text-ink">
            {name}
            <span aria-hidden className="text-4xl">{icon}</span>
          </Link>
        ))}
      </nav>
      <SatelliteBar userId={me.id} />
      <Banners />
      <div className="md:col-span-2"><TopFive me={me} /></div>
      <WeatherWidget userId={me.id} />
    </div>
  );
}

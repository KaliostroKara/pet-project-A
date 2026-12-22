import { LeaderRows } from '../components/LeaderRows.tsx';
import { Card, ErrorNote, Loading } from '../components/ui/index.tsx';
import { uk } from '../content/uk.ts';
import { useLeaderboard, useMe } from '../hooks/queries.ts';

export function Leaderboard() {
  const { data: me } = useMe();
  const board = useLeaderboard(me?.id ?? '');
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl">{uk.leaderboard}</h1>
      <Card>
        <p className="mb-2 text-right text-sm text-muted">{uk.seasonNet}</p>
        {board.data ? <LeaderRows rows={board.data} withTitles />
          : board.isError ? <ErrorNote error={board.error} onRetry={() => void board.refetch()} /> : <Loading />}
      </Card>
    </div>
  );
}

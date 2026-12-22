import { useQuery } from '@tanstack/react-query';
import { SeasonResults } from '../components/SeasonResults.tsx';
import { Loaded } from '../components/ui/Loaded.tsx';
import { uk } from '../content/uk.ts';
import { keys, useMe } from '../hooks/queries.ts';
import { api } from '../lib/api.ts';

export function HallOfFame() {
  const { data: me } = useMe();
  const hall = useQuery({ queryKey: keys.hall(me?.id ?? ''), queryFn: api.getHallOfFame, enabled: !!me, refetchOnMount: 'always' });
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl">{uk.hall.title}</h1>
      <Loaded query={hall}>
        {(seasons) => (seasons.length === 0 ? <p className="text-muted">{uk.hall.empty}</p> : seasons.map((s) => <SeasonResults key={s.season_id} season={s} />))}
      </Loaded>
    </div>
  );
}

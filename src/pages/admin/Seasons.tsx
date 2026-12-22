import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CommandStatus } from '../../components/CommandStatus.tsx';
import { SeasonResults } from '../../components/SeasonResults.tsx';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.tsx';
import { Loaded } from '../../components/ui/Loaded.tsx';
import { useToast } from '../../components/ui/Toast.tsx';
import { Button, Card, ErrorNote, Field } from '../../components/ui/index.tsx';
import { fill, uk } from '../../content/uk.ts';
import { keys, useMe } from '../../hooks/queries.ts';
import { useCommand, type CommandResult } from '../../hooks/useCommand.ts';
import { api } from '../../lib/api.ts';

const day = new Intl.DateTimeFormat('uk-UA', { dateStyle: 'medium', timeStyle: 'short' });

export function Seasons() {
  const { data: me } = useMe();
  const actorId = me?.id ?? '';
  const queryClient = useQueryClient();
  const toast = useToast();
  const command = useCommand(actorId, 'club');
  const [name, setName] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<unknown>();
  const season = useQuery({ queryKey: keys.season(actorId), queryFn: api.getSeason, enabled: !!me, refetchOnMount: 'always' });
  const hall = useQuery({ queryKey: keys.hall(actorId), queryFn: api.getHallOfFame, enabled: !!me, refetchOnMount: 'always' });

  const settle = async (result: CommandResult<{ players_reset: number }> | null) => {
    if (result?.type === 'refused') setError(result.error);
    if (result?.type === 'not_applied') setError(uk.command.notApplied);
    if (result?.type === 'recovered') toast(uk.lobby.recoveredApplied, 'season');
    if (result?.type === 'done') {
      setName('');
      toast(fill(uk.admin.seasonDone, { count: String(result.value.players_reset) }), 'season');
    }
    await queryClient.invalidateQueries({ queryKey: [actorId], predicate: (q) => q.queryKey[1] !== 'startup' }); // a new season changes every balance and total
  };
  const start = async (expected: number) => {
    setConfirming(false);
    setError(undefined);
    await settle(await command.run((id) => api.adminNewSeason(name.trim(), expected, id)));
  };

  return (
    <>
      <CommandStatus phase={command.phase} onCheck={() => void command.check().then(settle)} />
      {error !== undefined && <ErrorNote error={error} />}
      <Loaded query={season}>
        {(current) => (
          <Card className="flex flex-col gap-3">
            <div>
              <p className="text-sm text-muted">{uk.admin.seasonCurrent}</p>
              <h2 className="text-xl">{current.name}</h2>
              <p className="text-sm text-muted">{fill(uk.admin.seasonSince, { date: day.format(new Date(current.started_at)) })}</p>
            </div>
            <Field label={uk.admin.seasonName} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            <Button disabled={name.trim() === '' || command.phase !== 'idle'} onClick={() => setConfirming(true)}>{uk.admin.seasonStart}</Button>
            {confirming && (
              <ConfirmDialog title={uk.admin.seasonConfirm} name={name.trim()} action={uk.admin.seasonStart} onCancel={() => setConfirming(false)} onConfirm={() => void start(current.id)}>
                <p>{fill(uk.admin.seasonText, { name: current.name })}</p>
              </ConfirmDialog>
            )}
          </Card>
        )}
      </Loaded>
      <h2 className="text-xl">{uk.admin.seasonPast}</h2>
      <Loaded query={hall}>
        {(seasons) => (seasons.length === 0 ? <p className="text-muted">{uk.hall.empty}</p> : seasons.map((s) => <SeasonResults key={s.season_id} season={s} />))}
      </Loaded>
    </>
  );
}

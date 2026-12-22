import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { uk } from '../content/uk.ts';
import { api, type Me, type PlayRequest, type PlayResponse } from '../lib/api.ts';
import { keys } from './queries.ts';
import { useCommand, type CommandResult } from './useCommand.ts';

/** A settled round: fresh from this tap, or the saved outcome of a tap whose answer was lost. */
export type Settled = { fresh: true; response: PlayResponse } | { fresh: false; outcome: unknown };

/**
 * One paid round at a time. The balance on screen stays as it was before the tap until the page has
 * shown the outcome and calls `finish`.
 */
export function useGame(me: Me, liveBalance: number) {
  const queryClient = useQueryClient();
  const command = useCommand(me.id, 'game');
  const [held, setHeld] = useState<number | null>(null);
  const [error, setError] = useState<unknown>();
  const settled = useRef(false);

  useEffect(() => () => {
    // Left during the animation: the round is settled, so other pages need its balance.
    if (settled.current) void queryClient.invalidateQueries({ queryKey: [me.id] });
  }, [queryClient, me.id]);

  const finish = async () => {
    settled.current = false;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.me(me.id) }),
      queryClient.invalidateQueries({ queryKey: keys.publicConfig }),
      queryClient.invalidateQueries({ queryKey: keys.rounds(me.id) }),
      queryClient.invalidateQueries({ queryKey: keys.ledger(me.id) }),
      queryClient.invalidateQueries({ queryKey: keys.leaderboard(me.id) }),
    ]);
    setHeld(null);
  };

  const settle = async (result: CommandResult<PlayResponse> | null): Promise<Settled | null> => {
    if (result?.type === 'done' || result?.type === 'recovered') {
      settled.current = true;
      return result.type === 'done' ? { fresh: true, response: result.value } : { fresh: false, outcome: result.receipt.result.outcome };
    }
    if (result?.type === 'not_applied') setError(uk.command.notApplied);
    if (result?.type === 'refused') setError(result.error);
    await finish();
    return null;
  };

  const start = async (request: PlayRequest) => {
    setError(undefined);
    setHeld(liveBalance);
    return settle(await command.run((id) => api.play(request, id)));
  };
  const check = async () => settle(await command.check());

  return {
    phase: command.phase, error, start, check, finish,
    balance: held ?? liveBalance,
    // An unanswered round is not shown as still turning.
    playing: held !== null && command.phase !== 'unknown',
    locked: held !== null || command.phase !== 'idle',
  };
}

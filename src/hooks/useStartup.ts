import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useMascot } from '../components/mascot/MascotProvider.tsx';
import { useToast } from '../components/ui/Toast.tsx';
import { fill, uk } from '../content/uk.ts';
import { api } from '../lib/api.ts';
import { formatChips, kyivDate } from '../lib/format.ts';
import { listPending, resolvePending, wasApplied } from '../lib/pending.ts';
import { newlyReviewed, reviewedLine } from '../lib/deposits.ts';
import { bonusLine, firstLoginLine } from '../lib/lobby.ts';
import { once } from '../lib/once.ts';
import { keys, useDeposits } from './queries.ts';

interface Startup {
  /** For each recovered command, whether it took effect. */
  recovered: boolean[];
  /** null when the claim response was lost but the server shows today's bonus as consumed. */
  credited: number | null;
}

async function recoverPending(userId: string): Promise<boolean[]> {
  const recovered: boolean[] = [];
  for (const command of listPending(userId)) {
    try {
      recovered.push(wasApplied(await resolvePending(userId, command)));
    } catch {
      // Still unknown: the id stays stored and the next entry asks again.
    }
  }
  return recovered;
}

async function claimBonus(): Promise<number | null> {
  try {
    return (await api.claimDailyBonus()).credited;
  } catch (error) {
    const me = await api.getMe();
    if (me.last_bonus_date !== null && me.last_bonus_date >= kyivDate(new Date())) return null;
    throw error;
  }
}

/** Runs once per entry of an approved player: recover commands, then claim the bonus (SPEC 8.1). */
export function useStartup(userId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { say } = useMascot();
  const deposits = useDeposits(userId).data;

  const startup = useQuery({
    queryKey: keys.startup(userId),
    queryFn: async (): Promise<Startup> => {
      const recovered = await recoverPending(userId);
      const credited = await claimBonus();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.me(userId) }),
        queryClient.invalidateQueries({ queryKey: keys.publicConfig }),
        queryClient.invalidateQueries({ queryKey: keys.leaderboard(userId) }),
      ]);
      return { recovered, credited };
    },
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });

  const { data, error } = startup;
  useEffect(() => {
    if (!data) return;
    data.recovered.forEach((applied, i) =>
      toast(applied ? uk.lobby.recoveredApplied : uk.command.notApplied, `recovered-${i}`));
    if (once(localStorage, userId, 'first-login')) say(firstLoginLine);
    if (data.credited) {
      toast(fill(uk.lobby.bonusToast, { amount: formatChips(data.credited) }), 'bonus');
      say(bonusLine(data.credited));
    }
  }, [data, toast, say, userId]);

  useEffect(() => {
    if (deposits) newlyReviewed(userId, deposits).forEach((d) => say(reviewedLine(d)));
  }, [deposits, say, userId]);

  useEffect(() => {
    // The gate may have changed since the page loaded, for example after new terms.
    if (error) void queryClient.invalidateQueries({ queryKey: keys.me(userId) });
  }, [error, queryClient, userId]);

  return startup;
}

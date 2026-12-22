import { useQuery } from '@tanstack/react-query';
import { useSession } from '../app/session.tsx';
import { api } from '../lib/api.ts';

/** Every key of a signed-in query starts with the user id, so identities never share a cache. */
export const keys = {
  me: (userId: string) => [userId, 'me'] as const,
  startup: (userId: string) => [userId, 'startup'] as const,
  leaderboard: (userId: string) => [userId, 'leaderboard'] as const,
  rounds: (userId: string) => [userId, 'rounds'] as const,
  ledger: (userId: string) => [userId, 'ledger'] as const,
  phrases: (userId: string) => [userId, 'phrases'] as const,
  satellite: (userId: string) => [userId, 'satellite'] as const,
  deposits: (userId: string) => [userId, 'deposits'] as const,
  weather: (userId: string) => [userId, 'weather'] as const,
  hall: (userId: string) => [userId, 'hall'] as const,
  season: (userId: string) => [userId, 'season'] as const,
  adminLedger: (userId: string) => [userId, 'admin-ledger'] as const,
  adminStats: (userId: string) => [userId, 'admin-stats'] as const,
  adminReconcile: (userId: string) => [userId, 'admin-reconcile'] as const,
  adminConfig: (userId: string) => [userId, 'admin-config'] as const,
  adminPhrases: (userId: string) => [userId, 'admin-phrases'] as const,
  adminDeposits: (userId: string) => [userId, 'admin-deposits'] as const,
  adminUsers: (userId: string) => [userId, 'admin-users'] as const,
  publicConfig: ['public-config'] as const,
};

export function useMe() {
  const { userId } = useSession();
  return useQuery({
    queryKey: keys.me(userId ?? 'anon'),
    queryFn: api.getMe,
    enabled: !!userId,
    refetchOnWindowFocus: 'always',
  });
}

export function usePublicConfig() {
  return useQuery({
    queryKey: keys.publicConfig,
    queryFn: api.getPublicConfig,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
}

/** Every ranked player, best first. The lobby polls it to notice a new leader. */
export function useLeaderboard(userId: string, pollMs: number | false = false) {
  return useQuery({
    queryKey: keys.leaderboard(userId),
    queryFn: () => api.getLeaderboard(1000),
    refetchInterval: pollMs,
    refetchOnMount: 'always',
  });
}

export function useDeposits(userId: string) {
  return useQuery({ queryKey: keys.deposits(userId), queryFn: () => api.getDeposits(userId) });
}

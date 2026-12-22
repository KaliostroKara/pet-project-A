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

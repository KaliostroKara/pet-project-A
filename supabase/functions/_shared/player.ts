import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.121.0';

export interface Config {
  min_bet: number; cooldown_ms: number; roulette_max_bets: number; terms_version: string; terms_date: string;
}
export interface Profile {
  status: string; is_test: boolean; erasure_state: string; balance: number; last_action_at: string | null;
  terms_version: string | null; accepted_terms_date: string | null; terms_accepted_at: string | null; age_confirmed_at: string | null;
}

/** Current profile and configuration, read with the server key. */
export async function loadPlayer(db: SupabaseClient, userId: string): Promise<{ profile: Profile | null; config: Config }> {
  const [profile, config] = await Promise.all([
    db.from('profiles').select('*').eq('id', userId).maybeSingle<Profile>(),
    db.from('game_config').select('*').eq('id', 1).single<Config>(),
  ]);
  if (profile.error) throw profile.error;
  if (config.error) throw config.error;
  return { profile: profile.data, config: config.data };
}

/** Why this account may not act now, in the order of SPEC 8.1, or null. */
export function accessRefusal(profile: Profile | null, config: Config): 'not_approved' | 'terms_required' | null {
  if (!profile || profile.status !== 'approved' || profile.erasure_state !== 'none') return 'not_approved';
  const current = profile.terms_version === config.terms_version && profile.accepted_terms_date === config.terms_date
    && !!profile.terms_accepted_at && !!profile.age_confirmed_at;
  return current ? null : 'terms_required';
}

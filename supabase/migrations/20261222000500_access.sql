-- RLS, column grants and function grants (SPEC 3.1, 4.2, 4.4).

revoke all on all tables in schema public from anon, authenticated, service_role;
revoke all on all sequences in schema public from anon, authenticated, service_role;
revoke all on all tables in schema private from public, anon, authenticated, service_role;
revoke execute on all functions in schema public from public, anon, authenticated, service_role;
revoke execute on all functions in schema private from public, anon, authenticated, service_role;

alter table public.profiles enable row level security;
alter table public.game_rounds enable row level security;
alter table public.ledger enable row level security;
alter table public.deposit_requests enable row level security;
alter table public.mascot_phrases enable row level security;
alter table public.seasons enable row level security;
alter table public.season_results enable row level security;
alter table public.admin_log enable row level security;
alter table public.game_config enable row level security;
alter table public.weather_cache enable row level security;
alter table private.club_receipts enable row level security;
alter table private.ledger_attribution enable row level security;

-- Policies call exactly these two helpers as the invoking role.
grant usage on schema private to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.is_approved() to authenticated;

-- Own rows, display columns only. Actor, reviewer and erasure columns stay ungranted.
grant select (id, username, role, status, balance, last_bonus_date, last_action_at,
  lose_streak_slots, lose_streak_roulette, total_withdrawn, is_test, terms_version,
  terms_accepted_at, accepted_terms_date, age_confirmed_at, created_at)
  on public.profiles to authenticated;
create policy profiles_own on public.profiles for select to authenticated
  using (id = (select auth.uid()) and (select private.is_approved()));

grant select on public.game_rounds to authenticated;
create policy game_rounds_own on public.game_rounds for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_approved()));

grant select (id, user_id, type, amount, balance_after, round_id, ref_id, season_id, created_at)
  on public.ledger to authenticated;
create policy ledger_own on public.ledger for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_approved()));

grant select (id, user_id, amount, status, comment, reviewed_at, created_at)
  on public.deposit_requests to authenticated;
create policy deposit_requests_own on public.deposit_requests for select to authenticated
  using (user_id = (select auth.uid()) and (select private.is_approved()));

grant select on public.mascot_phrases to authenticated;
create policy mascot_phrases_active on public.mascot_phrases for select to authenticated
  using (active and (select private.is_approved()));
create policy mascot_phrases_admin on public.mascot_phrases for select to authenticated
  using ((select private.is_admin()));

grant select on public.seasons to authenticated;
create policy seasons_read on public.seasons for select to authenticated
  using ((select private.is_approved()));

-- Edge Functions read profiles with the server key. All writes go through definer RPCs.
grant select on public.profiles to service_role;

grant execute on function public.check_username(text) to anon, authenticated;
grant execute on function public.get_public_config() to anon, authenticated;
grant execute on function public.get_me() to authenticated;
grant execute on function public.accept_terms(text, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.claim_daily_bonus() to authenticated;
grant execute on function public.get_leaderboard(int) to authenticated;
grant execute on function public.request_deposit(bigint, uuid) to authenticated;
grant execute on function public.withdraw(bigint, uuid) to authenticated;
grant execute on function public.get_club_receipt(uuid, text, boolean) to authenticated;
grant execute on function public.admin_list_users(text) to authenticated;
grant execute on function public.admin_set_status(uuid, text) to authenticated;
grant execute on function public.admin_set_test(uuid, boolean) to authenticated;
grant execute on function public.admin_adjust_balance(uuid, bigint, text, uuid) to authenticated;
grant execute on function public.service_complete_test_user(uuid, uuid) to service_role;

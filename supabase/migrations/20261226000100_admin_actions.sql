-- M5: reset, deletion, seasons, configuration and phrases (SPEC 5.3, 5.5).

-- Deletes the Club history of one locked profile. The balance is zeroed with it, so the
-- ledger stays reconciled. The flag opens the append-only triggers for this profile only.
create function private.clear_history(p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform set_config('app.purge', p_user::text, true);
  delete from public.ledger where user_id = p_user;
  delete from public.game_rounds where user_id = p_user;
  delete from public.deposit_requests where user_id = p_user;
  perform set_config('app.purge', '', true);
  update public.profiles set balance = 0, total_withdrawn = 0 where id = p_user;
end $$;

create function public.admin_reset_player(p_user uuid, p_request_id uuid, p_clear_history boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_intent jsonb;
  v_result jsonb;
  t private.decision;
  v_now timestamptz;
  v_balance bigint;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_user is null or p_request_id is null or p_clear_history is null then raise exception 'invalid_input'; end if;
  perform private.lock_profiles(v_uid, p_user);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  v_intent := jsonb_build_object('user', p_user, 'clear_history', p_clear_history);
  v_result := private.find_receipt(v_uid, p_request_id, 'admin_reset_player', p_user, v_intent);
  if v_result is not null then
    return v_result;
  end if;
  t := private.read_decision(p_user);
  if t.user_id is null then raise exception 'not_found'; end if;
  if t.erasure_state <> 'none' then raise exception 'erasure_pending'; end if;
  if p_clear_history and not t.is_test then raise exception 'not_test_account'; end if;

  v_now := private.decision_now();
  v_balance := t.balance;
  if p_clear_history then
    -- Used keys stay taken, so no late request can repeat a cleared round or command (SPEC 5.4).
    insert into private.club_receipts (actor_id, kind, request_id, action, target_id, intent, result, created_at)
    select g.user_id, 'game', g.request_id, 'cleared', null, '{}'::jsonb, '{"status":"cleared"}'::jsonb, v_now
    from public.game_rounds g where g.user_id = p_user
    on conflict do nothing;
    update private.club_receipts set
      action = 'cleared', target_id = null, intent = '{}'::jsonb, result = '{"status":"cleared"}'::jsonb
    where actor_id = p_user and action not in ('cleared', 'not_applied');
    perform private.clear_history(p_user);
    update public.profiles set last_action_at = null where id = p_user;
    v_balance := 0;
  end if;
  if t.daily_floor > v_balance then
    perform private.require_play(t);
  end if;
  if t.daily_floor <> v_balance then
    v_balance := private.apply_ledger(
      p_user, 'admin_reset', t.daily_floor - v_balance, null, null, null, v_uid, t.season_id, v_now);
  end if;
  update public.profiles set
    lose_streak_slots = 0, lose_streak_roulette = 0, last_bonus_date = private.kyiv_today(v_now)
  where id = p_user;
  v_result := jsonb_build_object('balance', v_balance);
  perform private.save_receipt(v_uid, p_request_id, 'admin_reset_player', p_user, v_intent, v_result, v_now);
  perform private.log_admin('admin_reset_player', p_user, jsonb_build_object(
    'from', t.balance, 'to', v_balance, 'clear_history', p_clear_history, 'self', p_user = v_uid));
  return v_result;
end $$;

-- Freezes a profile and removes everything personal except its Auth account, which the
-- admin-users function deletes afterwards (SPEC 5.5). Before W1 nothing can postpone the purge.
create function public.admin_purge_user(p_user uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  t public.profiles;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_user is null or p_reason is null or p_reason not in ('test_cleanup', 'erasure_request') then
    raise exception 'invalid_input';
  end if;
  if p_user = v_uid then raise exception 'self_action'; end if;
  perform private.share_open_season();
  perform private.lock_profiles(v_uid, p_user);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  select * into t from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if t.erasure_state <> 'none' and t.erasure_reason <> p_reason then raise exception 'request_conflict'; end if;
  if t.erasure_state = 'auth_pending' then
    return jsonb_build_object('state', 'auth_pending');
  end if;
  if p_reason = 'test_cleanup' and not t.is_test then raise exception 'not_test_account'; end if;

  perform private.clear_history(p_user);
  delete from private.ledger_attribution where actor_id = p_user;
  delete from private.club_receipts where actor_id = p_user or target_id = p_user;
  update public.deposit_requests set reviewed_by = null, comment = null where reviewed_by = p_user;
  update public.admin_log set admin_id = null where admin_id = p_user;
  update public.admin_log set target_user = null, payload = '{}'::jsonb where target_user = p_user;
  update public.season_results set user_id = null, username = 'видалений гравець' where user_id = p_user;
  update public.profiles set
    username = 'x_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 18),
    role = 'player', status = 'blocked', last_bonus_date = null, last_action_at = null,
    lose_streak_slots = 0, lose_streak_roulette = 0,
    terms_version = null, terms_accepted_at = null, accepted_terms_date = null, age_confirmed_at = null,
    erasure_state = 'auth_pending', erasure_reason = p_reason
  where id = p_user;
  perform private.log_admin('admin_purge_user', null, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('state', 'auth_pending');
end $$;

create function public.admin_new_season(p_name text, p_expected_season_id int, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(p_name);
  v_intent jsonb;
  v_result jsonb;
  v_open boolean;
  v_now timestamptz;
  v_next int;
  v_count int := 0;
  p record;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if coalesce(v_name, '') = '' or char_length(v_name) > 60 or p_expected_season_id is null or p_request_id is null then
    raise exception 'invalid_input';
  end if;
  -- The season first, then every participant and the actor in UUID order (SPEC 3.2).
  perform 1 from public.seasons s where s.id = p_expected_season_id and s.ended_at is null for no key update;
  v_open := found;
  if v_open then
    perform 1 from public.profiles q
    where q.id = v_uid or (q.status = 'approved' and not q.is_test)
    order by q.id for update;
  else
    perform private.lock_profiles(v_uid);
  end if;
  if not private.is_admin() then raise exception 'forbidden'; end if;
  v_intent := jsonb_build_object('name', v_name, 'expected', p_expected_season_id);
  v_result := private.find_receipt(v_uid, p_request_id, 'admin_new_season', null, v_intent);
  if v_result is not null then
    return v_result;
  end if;
  if not v_open then raise exception 'request_conflict'; end if;

  v_now := private.decision_now();
  insert into public.season_results (season_id, rank, user_id, username, net, rounds, balance)
  select p_expected_season_id, r.rank, r.user_id, r.username, r.net, r.rounds, r.balance
  from private.season_ranking() r
  order by r.rank, lower(r.username), convert_to(r.username, 'UTF8');
  update public.seasons set ended_at = v_now where id = p_expected_season_id;
  insert into public.seasons (name, started_at) values (v_name, v_now) returning id into v_next;

  for p in
    select r.user_id, c.daily_floor - r.balance as delta
    from public.season_results r cross join public.game_config c
    where r.season_id = p_expected_season_id and c.id = 1
    order by r.user_id
  loop
    if p.delta <> 0 then
      perform private.apply_ledger(p.user_id, 'season_reset', p.delta, null, null, null, v_uid, v_next, v_now);
    end if;
    update public.profiles set
      lose_streak_slots = 0, lose_streak_roulette = 0, last_bonus_date = private.kyiv_today(v_now)
    where id = p.user_id;
    v_count := v_count + 1;
  end loop;

  v_result := jsonb_build_object('closed_season_id', p_expected_season_id, 'new_season_id', v_next, 'players_reset', v_count);
  perform private.save_receipt(v_uid, p_request_id, 'admin_new_season', null, v_intent, v_result, v_now);
  perform private.log_admin('admin_new_season', null, v_result);
  return v_result;
end $$;

create function public.get_hall_of_fame() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_play(private.read_decision(auth.uid()));
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'season_id', s.id, 'name', s.name, 'started_at', s.started_at, 'ended_at', s.ended_at,
      'top', (select coalesce(jsonb_agg(jsonb_build_object(
                'rank', t.rank, 'username', t.username, 'net', private.whole_amount(t.net), 'balance', t.balance) order by t.id), '[]'::jsonb)
              from (select r.* from public.season_results r where r.season_id = s.id order by r.id limit 10) t)
    ) order by s.ended_at desc, s.id desc), '[]'::jsonb)
    from public.seasons s where s.ended_at is not null);
end $$;

-- Configuration ----------------------------------------------------------------

-- Every published document version with its issue date. A version is never reused for another text.
create table private.published_terms (
  version text primary key,
  issued_on date not null
);
alter table private.published_terms enable row level security;
insert into private.published_terms select terms_version, terms_date from public.game_config where id = 1;

create function public.admin_get_config() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  return (select to_jsonb(c) from public.game_config c where c.id = 1);
end $$;

create function public.admin_update_config(p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_before jsonb;
  v_after jsonb;
  c public.game_config;
  v_key text;
  v_value jsonb;
  v_ok boolean;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then raise exception 'invalid_input'; end if;
  for v_key, v_value in select * from jsonb_each(p_patch) loop
    v_ok := case v_key
      when 'min_bet' then private.is_whole(v_value, 10, 1000)
      when 'daily_floor' then private.is_whole(v_value, 1000, 1000000)
      when 'cooldown_ms' then private.is_whole(v_value, 0, 10000)
      when 'deposit_min' then private.is_whole(v_value, 100, 10000000)
      when 'deposit_max' then private.is_whole(v_value, 100, 10000000)
      when 'roulette_max_bets' then private.is_whole(v_value, 1, 100)
      when 'satellite_goal' then private.is_whole(v_value, 10000, 100000000)
      when 'terms_version' then jsonb_typeof(v_value) = 'string' and v_value #>> '{}' ~ '^\S{1,20}$'
      when 'terms_date' then jsonb_typeof(v_value) = 'string' and v_value #>> '{}' ~ '^\d{4}-\d\d-\d\d$'
                             and pg_input_is_valid(v_value #>> '{}', 'date')
      else false end;
    if not coalesce(v_ok, false) then raise exception 'invalid_input'; end if;
  end loop;

  perform private.lock_profiles(v_uid);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  select * into strict c from public.game_config where id = 1 for update;
  v_before := to_jsonb(c);
  c := jsonb_populate_record(c, p_patch);
  v_after := to_jsonb(c);
  if c.min_bet % 10 <> 0 or c.deposit_min > c.deposit_max
     or exists (select 1 from private.published_terms t
                where t.version = c.terms_version and t.issued_on <> c.terms_date)
     -- A new version is a new text, so it needs its own issue date in the same patch.
     or (v_after ->> 'terms_version' <> v_before ->> 'terms_version' and not p_patch ? 'terms_date') then
    raise exception 'invalid_input';
  end if;
  if v_after = v_before then
    return v_before;
  end if;
  insert into private.published_terms values (c.terms_version, c.terms_date) on conflict do nothing;
  update public.game_config set
    min_bet = c.min_bet, daily_floor = c.daily_floor, cooldown_ms = c.cooldown_ms,
    deposit_min = c.deposit_min, deposit_max = c.deposit_max, roulette_max_bets = c.roulette_max_bets,
    satellite_goal = c.satellite_goal, terms_version = c.terms_version, terms_date = c.terms_date
  where id = 1;
  perform private.log_admin('admin_update_config', null, (
    select jsonb_build_object('before', jsonb_object_agg(b.key, b.value), 'after', jsonb_object_agg(b.key, v_after -> b.key))
    from jsonb_each(v_before) b where b.value <> v_after -> b.key));
  return v_after;
end $$;

-- Phrases ------------------------------------------------------------------------

-- The mascot and situation pairs of the seed. An edit cannot invent another one.
create table private.phrase_pairs (
  mascot text,
  situation text,
  primary key (mascot, situation)
);
alter table private.phrase_pairs enable row level security;
insert into private.phrase_pairs select distinct mascot, situation from public.mascot_phrases;

-- Creates or replaces one phrase under the id chosen by the caller, so a retry repeats nothing.
create function public.admin_save_phrase(p_id uuid, p_mascot text, p_situation text, p_text text, p_active boolean)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid := coalesce(p_id, gen_random_uuid());
  v_text text := btrim(p_text);
  v_before public.mascot_phrases;
  v_updated timestamptz;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_active is null or v_text is null or char_length(v_text) not between 1 and 300
     or regexp_replace(v_text, '\{(name|rank|amount|leader|here|there|diff|mult|count)\}', '', 'g') ~ '[{}]'
     or not exists (select 1 from private.phrase_pairs q where q.mascot = p_mascot and q.situation = p_situation) then
    raise exception 'invalid_input';
  end if;
  perform private.lock_profiles(v_uid);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  select * into v_before from public.mascot_phrases where id = v_id for update;
  if (v_before.mascot, v_before.situation, v_before.text, v_before.active) = (p_mascot, p_situation, v_text, p_active) then
    return jsonb_build_object('id', v_id, 'updated_at', v_before.updated_at);
  end if;
  insert into public.mascot_phrases (id, mascot, situation, text, active)
  values (v_id, p_mascot, p_situation, v_text, p_active)
  on conflict (id) do update set
    mascot = excluded.mascot, situation = excluded.situation, text = excluded.text, active = excluded.active
  returning updated_at into v_updated;
  perform private.log_admin('admin_save_phrase', null, jsonb_build_object('id', v_id,
    'before', case when v_before.id is not null then jsonb_build_object(
      'mascot', v_before.mascot, 'situation', v_before.situation, 'text', v_before.text, 'active', v_before.active) end,
    'after', jsonb_build_object('mascot', p_mascot, 'situation', p_situation, 'text', v_text, 'active', p_active)));
  return jsonb_build_object('id', v_id, 'updated_at', v_updated);
end $$;

grant execute on function public.admin_reset_player(uuid, uuid, boolean) to authenticated;
grant execute on function public.admin_purge_user(uuid, text) to authenticated;
grant execute on function public.admin_new_season(text, int, uuid) to authenticated;
grant execute on function public.get_hall_of_fame() to authenticated;
grant execute on function public.admin_get_config() to authenticated;
grant execute on function public.admin_update_config(jsonb) to authenticated;
grant execute on function public.admin_save_phrase(uuid, text, text, text, boolean) to authenticated;

-- Public and player RPCs (SPEC 5.1). get_hall_of_fame ships in M5, get_satellite in M4.

create function public.check_username(p_username text) returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when p_username is null or p_username !~ '^[A-Za-z0-9_А-ЩЬЮЯЄІЇҐа-щьюяєіїґ]{3,20}$' then 'invalid'
    when exists (select 1 from public.profiles p where lower(p.username) = lower(p_username)) then 'taken'
    else 'ok'
  end
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

create function public.get_public_config() returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'min_bet', c.min_bet, 'daily_floor', c.daily_floor, 'cooldown_ms', c.cooldown_ms,
    'deposit_min', c.deposit_min, 'deposit_max', c.deposit_max,
    'roulette_max_bets', c.roulette_max_bets,
    'terms_version', c.terms_version, 'terms_date', c.terms_date)
  from public.game_config c where c.id = 1
$$;

-- All contract keys are always present. During a gate the protected ones are null.
create function public.get_me() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  d private.decision;
  v_open boolean;
  v_result jsonb;
begin
  d := private.read_decision(v_uid);
  if d.user_id is null then
    raise exception 'not_found';
  end if;
  v_open := d.status = 'approved' and d.erasure_state = 'none' and d.terms_ok;
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'role', p.role,
    'status', p.status,
    'is_test', p.is_test,
    'balance', case when v_open then p.balance end,
    'season_net', private.whole_amount(r.net),
    'rank', r.rank,
    'lose_streak_slots', case when v_open then p.lose_streak_slots end,
    'lose_streak_roulette', case when v_open then p.lose_streak_roulette end,
    'terms_ok', d.terms_ok,
    'terms_version_current', d.terms_version,
    'last_bonus_date', case when v_open then p.last_bonus_date end)
  into v_result
  from public.profiles p
  left join private.season_ranking() r on v_open and r.user_id = p.id
  where p.id = v_uid;
  return v_result;
end $$;

create function public.accept_terms(
  p_version text, p_age_confirmed boolean, p_accepted_terms boolean,
  p_read_privacy boolean, p_acknowledged_satire boolean
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  p public.profiles;
  c public.game_config;
  v_now timestamptz;
begin
  select * into p from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'not_found';
  end if;
  if p.erasure_state <> 'none' then
    raise exception 'erasure_pending';
  end if;
  if p.status = 'blocked' then
    raise exception 'not_approved';
  end if;
  -- FOR SHARE keeps the published version fixed until this acceptance commits.
  select * into strict c from public.game_config where id = 1 for share;
  if p_version is distinct from c.terms_version
     or p_age_confirmed is not true or p_accepted_terms is not true
     or p_read_privacy is not true or p_acknowledged_satire is not true then
    raise exception 'invalid_input';
  end if;
  if p.terms_version = c.terms_version and p.accepted_terms_date = c.terms_date
     and p.terms_accepted_at is not null and p.age_confirmed_at is not null then
    return jsonb_build_object('terms_ok', true);
  end if;
  v_now := private.decision_now();
  update public.profiles set
    terms_version = c.terms_version,
    accepted_terms_date = c.terms_date,
    terms_accepted_at = v_now,
    age_confirmed_at = coalesce(age_confirmed_at, v_now)
  where id = v_uid;
  return jsonb_build_object('terms_ok', true);
end $$;

create function public.claim_daily_bonus() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  d private.decision;
  v_now timestamptz;
  v_today date;
  v_credit bigint := 0;
  v_balance bigint;
begin
  perform private.lock_profiles(v_uid);
  d := private.read_decision(v_uid);
  perform private.require_play(d);
  v_now := private.decision_now();
  v_today := private.kyiv_today(v_now);
  v_balance := d.balance;
  if d.last_bonus_date is null or d.last_bonus_date < v_today then
    if d.balance < d.daily_floor then
      v_credit := d.daily_floor - d.balance;
      v_balance := private.apply_ledger(v_uid, 'daily_bonus', v_credit, null, null, null, null, d.season_id, v_now);
    end if;
    update public.profiles set last_bonus_date = v_today where id = v_uid;
  end if;
  return jsonb_build_object('credited', v_credit, 'balance', v_balance);
end $$;

create function public.get_leaderboard(p_limit int default 50)
returns table (rank int, username text, net numeric, rounds bigint, balance bigint, is_me boolean)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.require_play(private.read_decision(auth.uid()));
  if p_limit is null or p_limit < 1 then
    raise exception 'invalid_input';
  end if;
  return query
    select r.rank, r.username, r.net, r.rounds, r.balance, r.user_id = auth.uid()
    from private.season_ranking() r
    order by r.rank, lower(r.username), convert_to(r.username, 'UTF8')
    limit p_limit;
end $$;

create function public.request_deposit(p_amount bigint, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  d private.decision;
  v_intent jsonb := jsonb_build_object('amount', p_amount);
  v_result jsonb;
  v_now timestamptz;
  v_id uuid;
begin
  perform private.lock_profiles(v_uid);
  d := private.read_decision(v_uid);
  perform private.require_play(d);
  if p_request_id is null or p_amount is null then
    raise exception 'invalid_input';
  end if;
  v_result := private.find_receipt(v_uid, p_request_id, 'request_deposit', null, v_intent);
  if v_result is not null then
    return v_result;
  end if;
  if p_amount < d.deposit_min or p_amount > d.deposit_max then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from public.deposit_requests q where q.user_id = v_uid and q.status = 'pending') then
    raise exception 'already_pending';
  end if;
  v_now := private.decision_now();
  insert into public.deposit_requests (user_id, amount, created_at)
  values (v_uid, p_amount, v_now) returning id into v_id;
  v_result := jsonb_build_object('id', v_id, 'amount', p_amount, 'status', 'pending');
  perform private.save_receipt(v_uid, p_request_id, 'request_deposit', null, v_intent, v_result, v_now);
  return v_result;
end $$;

create function public.withdraw(p_amount bigint, p_request_id uuid) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  d private.decision;
  v_intent jsonb := jsonb_build_object('amount', p_amount);
  v_result jsonb;
  v_now timestamptz;
  v_balance bigint;
begin
  perform private.lock_profiles(v_uid);
  d := private.read_decision(v_uid);
  perform private.require_play(d);
  if p_request_id is null or p_amount is null or p_amount < 1 then
    raise exception 'invalid_input';
  end if;
  v_result := private.find_receipt(v_uid, p_request_id, 'withdraw', null, v_intent);
  if v_result is not null then
    return v_result;
  end if;
  if p_amount > d.balance then
    raise exception 'insufficient_funds';
  end if;
  v_now := private.decision_now();
  v_balance := private.apply_ledger(v_uid, 'withdraw', -p_amount, null, null, null, null, d.season_id, v_now);
  update public.profiles set total_withdrawn = total_withdrawn + p_amount where id = v_uid;
  v_result := jsonb_build_object('amount', p_amount, 'balance', v_balance);
  perform private.save_receipt(v_uid, p_request_id, 'withdraw', null, v_intent, v_result, v_now);
  return v_result;
end $$;

create function public.get_club_receipt(
  p_request_id uuid, p_kind text default 'club', p_resolve boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  d private.decision;
  g public.game_rounds;
  r private.club_receipts;
  v_profile public.profiles;
begin
  if coalesce(p_resolve, false) then
    -- Every writer of this actor takes the same lock, so a miss below is final.
    perform private.lock_profiles(v_uid);
  end if;
  d := private.read_decision(v_uid);
  perform private.require_play(d);
  if p_request_id is null or p_kind is null or p_kind not in ('club', 'game') then
    raise exception 'invalid_input';
  end if;

  if p_kind = 'game' then
    select * into g from public.game_rounds where user_id = v_uid and request_id = p_request_id;
    if found then
      select * into v_profile from public.profiles where id = v_uid;
      return jsonb_build_object('action', 'game', 'result', jsonb_build_object(
        'replayed', true, 'round_id', g.id, 'pocket', g.pocket, 'outcome', g.outcome,
        'balance_before', null,
        'balance_after', case when g.pocket = 'club' then v_profile.balance end,
        'lose_streak', case g.game when 'slots' then v_profile.lose_streak_slots
                                   else v_profile.lose_streak_roulette end));
    end if;
  end if;

  select * into r from private.club_receipts c
  where c.actor_id = v_uid and c.kind = p_kind and c.request_id = p_request_id;
  if found then
    if r.action like 'admin\_%' and not private.is_admin() then
      raise exception 'forbidden';
    end if;
    return jsonb_build_object('action', r.action, 'result', r.result);
  end if;

  if coalesce(p_resolve, false) then
    insert into private.club_receipts (actor_id, kind, request_id, action, target_id, intent, result, created_at)
    values (v_uid, p_kind, p_request_id, 'not_applied', null, '{}'::jsonb,
            '{"status":"not_applied"}'::jsonb, private.decision_now());
    return '{"action":"not_applied","result":{"status":"not_applied"}}'::jsonb;
  end if;
  return null;
end $$;

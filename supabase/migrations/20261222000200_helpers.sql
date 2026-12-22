-- Helper functions in the unexposed schema (SPEC 4.4) and triggers (SPEC 4.3).

-- Everything a balance or authorization decision needs, read by one statement.
create type private.decision as (
  user_id uuid,
  status text,
  role text,
  is_test boolean,
  erasure_state text,
  balance bigint,
  last_bonus_date date,
  terms_ok boolean,
  daily_floor bigint,
  deposit_min bigint,
  deposit_max bigint,
  terms_version text,
  season_id int
);

create function private.read_decision(p_user_id uuid) returns private.decision
language sql stable security definer set search_path = ''
as $$
  select p.id, p.status, p.role, p.is_test, p.erasure_state, p.balance, p.last_bonus_date,
         coalesce(p.terms_version = c.terms_version
           and p.accepted_terms_date = c.terms_date
           and p.terms_accepted_at is not null
           and p.age_confirmed_at is not null, false),
         c.daily_floor, c.deposit_min, c.deposit_max, c.terms_version, s.id
  from public.profiles p
  cross join public.game_config c
  left join public.seasons s on s.ended_at is null
  where p.id = p_user_id and c.id = 1
$$;

create function private.can_play_for(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select d.status = 'approved' and d.erasure_state = 'none' and d.terms_ok
    from private.read_decision(p_user_id) d
  ), false)
$$;

create function private.can_play() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.can_play_for((select auth.uid())) $$;

create function private.is_approved() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.can_play() $$;

create function private.is_admin_for(p_user_id uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select d.status = 'approved' and d.erasure_state = 'none' and d.terms_ok
       and d.role = 'admin' and not d.is_test
    from private.read_decision(p_user_id) d
  ), false)
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_admin_for((select auth.uid())) $$;

-- Largest integer that JavaScript represents exactly (SPEC 3.2, M).
create function private.max_safe() returns bigint
language sql immutable set search_path = ''
as $$ select 9007199254740991::bigint $$;

-- JSON number up to M in absolute value, canonical decimal string above it (WholeAmount).
create function private.whole_amount(p_value numeric) returns jsonb
language sql immutable set search_path = ''
as $$
  select case
    when p_value is null then 'null'::jsonb
    when abs(p_value) > private.max_safe() then to_jsonb(trunc(p_value)::text)
    else to_jsonb(trunc(p_value))
  end
$$;

-- The single source of decision time. Call it only after every relevant lock is held.
create function private.decision_now() returns timestamptz
language sql volatile set search_path = ''
as $$ select clock_timestamp() $$;

create function private.kyiv_today(p_decided_at timestamptz) returns date
language sql stable security definer set search_path = ''
as $$ select (p_decided_at at time zone c.bonus_tz)::date from public.game_config c where c.id = 1 $$;

-- Raises the contract error for a caller who may not start a player action (SPEC 5).
create function private.require_play(p_decision private.decision) returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if p_decision.user_id is null or p_decision.status <> 'approved' or p_decision.erasure_state <> 'none' then
    raise exception 'not_approved';
  end if;
  if not p_decision.terms_ok then
    raise exception 'terms_required';
  end if;
end $$;

-- Locks distinct profiles in ascending UUID order (SPEC 3.2 write order).
create function private.lock_profiles(p_first uuid, p_second uuid default null) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.profiles p
  where p.id in (p_first, p_second)
  order by p.id
  for update;
end $$;

-- Membership changes hold the open season FOR SHARE before any profile lock (SPEC 3.2).
create function private.share_open_season() returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_id int;
begin
  loop
    select s.id into v_id from public.seasons s where s.ended_at is null for share;
    -- A concurrent close leaves no matching row after the wait, so look again.
    exit when found;
  end loop;
  return v_id;
end $$;

-- Updates the balance and appends the ledger row. The caller holds the profile row lock.
-- With p_created_by the row carries an opaque reference, and the admin and the free-text
-- comment go to the erasable attribution table. Returns the new balance.
create function private.apply_ledger(
  p_user uuid, p_type text, p_amount bigint, p_round_id uuid, p_ref_id uuid,
  p_comment text, p_created_by uuid, p_season_id int, p_decided_at timestamptz
) returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_new numeric;
  v_ledger_id bigint;
begin
  if p_amount is null or p_amount = 0 then
    raise exception 'invalid_input';
  end if;
  select p.balance::numeric + p_amount into strict v_new from public.profiles p where p.id = p_user;
  if v_new < 0 then
    raise exception 'insufficient_funds';
  end if;
  if v_new > private.max_safe() then
    raise exception 'invalid_input';
  end if;
  update public.profiles set balance = v_new::bigint where id = p_user;
  insert into public.ledger
    (user_id, type, amount, balance_after, round_id, ref_id, comment, season_id, created_by, created_at)
  values (p_user, p_type, p_amount, v_new::bigint, p_round_id, p_ref_id,
          case when p_created_by is null then p_comment end,
          p_season_id,
          case when p_created_by is not null then gen_random_uuid() end,
          p_decided_at)
  returning id into v_ledger_id;
  if p_created_by is not null then
    insert into private.ledger_attribution (ledger_id, actor_id, comment)
    values (v_ledger_id, p_created_by, p_comment);
  end if;
  return v_new::bigint;
end $$;

create function private.log_admin(p_action text, p_target uuid, p_payload jsonb) returns void
language sql security definer set search_path = ''
as $$
  insert into public.admin_log (admin_id, action, target_user, payload)
  values ((select auth.uid()), p_action, p_target, coalesce(p_payload, '{}'::jsonb))
$$;

-- Returns the stored result of an identical command, or null when the key is unused.
-- A different command or a terminal not_applied marker under the key is a conflict.
-- The caller holds the actor's profile lock and has already authorized the actor.
create function private.find_receipt(
  p_actor uuid, p_request_id uuid, p_action text, p_target uuid, p_intent jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  r private.club_receipts;
begin
  select * into r from private.club_receipts c
  where c.actor_id = p_actor and c.kind = 'club' and c.request_id = p_request_id;
  if not found then
    return null;
  end if;
  if r.action <> p_action or r.target_id is distinct from p_target or r.intent <> p_intent then
    raise exception 'request_conflict';
  end if;
  return r.result;
end $$;

create function private.save_receipt(
  p_actor uuid, p_request_id uuid, p_action text, p_target uuid,
  p_intent jsonb, p_result jsonb, p_decided_at timestamptz
) returns void
language sql security definer set search_path = ''
as $$
  insert into private.club_receipts (actor_id, kind, request_id, action, target_id, intent, result, created_at)
  values (p_actor, 'club', p_request_id, p_action, p_target, p_intent, p_result, p_decided_at)
$$;

-- Season net per approved non-test user: the one ranked population of SPEC 5.1.
create function private.season_ranking()
returns table (user_id uuid, rank int, username text, net numeric, rounds bigint, balance bigint)
language sql stable security definer set search_path = ''
as $$
  with nets as (
    select g.user_id, sum(g.payout::numeric - g.bet) as net, count(*) as rounds
    from public.game_rounds g
    join public.seasons s on s.id = g.season_id and s.ended_at is null
    where g.pocket = 'club'
    group by g.user_id
  )
  select p.id, (dense_rank() over (order by coalesce(n.net, 0) desc))::int, p.username,
         coalesce(n.net, 0), coalesce(n.rounds, 0), p.balance
  from public.profiles p
  left join nets n on n.user_id = p.id
  where p.status = 'approved' and not p.is_test
$$;

-- Triggers -------------------------------------------------------------------

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  c public.game_config;
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_username text := new.raw_user_meta_data ->> 'username';
  v_consented boolean;
begin
  if public.check_username(v_username) <> 'ok' then
    raise exception 'invalid_input';
  end if;
  select * into strict c from public.game_config where id = 1;
  v_consented := coalesce(
    m -> 'terms_version' = to_jsonb(c.terms_version)
    and m -> 'age_confirmed' = 'true'::jsonb
    and m -> 'accepted_terms' = 'true'::jsonb
    and m -> 'read_privacy' = 'true'::jsonb
    and m -> 'acknowledged_satire' = 'true'::jsonb, false);
  insert into public.profiles
    (id, username, terms_version, accepted_terms_date, terms_accepted_at, age_confirmed_at)
  values (
    new.id, v_username,
    case when v_consented then c.terms_version end,
    case when v_consented then c.terms_date end,
    case when v_consented then now() end,
    case when v_consented then now() end);
  return new;
end $$;

-- ledger and game_rounds are append-only. DELETE needs the transaction-local flag that a
-- purge or reset sets to the id of the locked target after its authorization checks.
create function private.reject_history_change() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.purge', true) = old.user_id::text then
    return old;
  end if;
  raise exception 'append_only';
end $$;

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end $$;

create function private.reject_truncate() returns trigger
language plpgsql set search_path = ''
as $$ begin raise exception 'append_only'; end $$;

create trigger ledger_no_update before update or delete on public.ledger
  for each row execute function private.reject_history_change();
create trigger ledger_no_truncate before truncate on public.ledger
  for each statement execute function private.reject_truncate();
create trigger game_rounds_no_update before update or delete on public.game_rounds
  for each row execute function private.reject_history_change();
create trigger game_rounds_no_truncate before truncate on public.game_rounds
  for each statement execute function private.reject_truncate();
create trigger mascot_phrases_touch before update on public.mascot_phrases
  for each row execute function private.touch_updated_at();

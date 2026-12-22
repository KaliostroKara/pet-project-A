-- M2: Club settlement for roulette (SPEC 5.2) and ledger reconciliation (SPEC 5.3).

alter type private.decision add attribute last_action_at timestamptz;
alter type private.decision add attribute min_bet int;
alter type private.decision add attribute cooldown_ms int;
alter type private.decision add attribute roulette_max_bets int;

create or replace function private.read_decision(p_user_id uuid) returns private.decision
language sql stable security definer set search_path = ''
as $$
  select p.id, p.status, p.role, p.is_test, p.erasure_state, p.balance, p.last_bonus_date,
         coalesce(p.terms_version = c.terms_version
           and p.accepted_terms_date = c.terms_date
           and p.terms_accepted_at is not null
           and p.age_confirmed_at is not null, false),
         c.daily_floor, c.deposit_min, c.deposit_max, c.terms_version, s.id,
         p.last_action_at, c.min_bet, c.cooldown_ms, c.roulette_max_bets
  from public.profiles p
  cross join public.game_config c
  left join public.seasons s on s.ended_at is null
  where p.id = p_user_id and c.id = 1
$$;

-- True for a JSON integer inside [p_min, p_max].
create function private.is_whole(p_value jsonb, p_min numeric, p_max numeric) returns boolean
language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_value) = 'number'
    then p_value::numeric = trunc(p_value::numeric) and p_value::numeric between p_min and p_max
    else false end
$$;

-- Numbers covered by one canonical roulette entry. Raises invalid_input for any other shape.
-- For every bet type of SPEC 6.3 the gross payout is stake × 36 / covered numbers.
create function private.roulette_covers(p_bet jsonb) returns int[]
language plpgsql immutable set search_path = ''
as $$
declare
  t text := p_bet ->> 'type';
  n int[];
  a int;
  i int;
  ok boolean := false;
  red constant int[] := array[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36];
begin
  if jsonb_typeof(p_bet) <> 'object' or t is null
     or not coalesce(private.is_whole(p_bet -> 'amount', 1, private.max_safe()), false) then
    raise exception 'invalid_input';
  end if;

  if t in ('straight', 'split', 'street', 'corner', 'line') then
    if (p_bet - array['type', 'numbers', 'amount']) = '{}'::jsonb
       and jsonb_typeof(p_bet -> 'numbers') = 'array'
       and not exists (select 1 from jsonb_array_elements(p_bet -> 'numbers') v
                       where not private.is_whole(v.value, 0, 36)) then
      select array_agg(v.value::int order by v.ordinality) into n
      from jsonb_array_elements(p_bet -> 'numbers') with ordinality v;
      a := n[1];
      ok := case t
        when 'straight' then cardinality(n) = 1
        when 'split' then cardinality(n) = 2 and case when a = 0 then n[2] between 1 and 3
          else n[2] - a = 3 or (n[2] - a = 1 and a % 3 <> 0) end
        when 'street' then a % 3 = 1 and n = array[a, a+1, a+2]
        when 'corner' then a % 3 <> 0 and n = array[a, a+1, a+3, a+4]
        when 'line' then a % 3 = 1 and n = array[a, a+1, a+2, a+3, a+4, a+5]
      end;
    end if;
    if not coalesce(ok, false) then raise exception 'invalid_input'; end if;
    return n;
  end if;

  if t in ('dozen', 'column') then
    if (p_bet - array['type', 'index', 'amount']) <> '{}'::jsonb
       or not coalesce(private.is_whole(p_bet -> 'index', 1, 3), false) then
      raise exception 'invalid_input';
    end if;
    i := (p_bet -> 'index')::int;
    return array(select g from generate_series(1, 36) g
                 where case t when 'dozen' then (g + 11) / 12 = i else g % 3 = i % 3 end);
  end if;

  if (p_bet - array['type', 'amount']) <> '{}'::jsonb then
    raise exception 'invalid_input';
  end if;
  if t not in ('red', 'black', 'even', 'odd', 'low', 'high') then
    raise exception 'invalid_input';
  end if;
  return case t
    when 'red' then red
    when 'black' then array(select g from generate_series(1, 36) g where g <> all (red))
    when 'even' then array(select g from generate_series(2, 36, 2) g)
    when 'odd' then array(select g from generate_series(1, 35, 2) g)
    when 'low' then array(select g from generate_series(1, 18) g)
    when 'high' then array(select g from generate_series(19, 36) g)
  end;
end $$;

-- Gross payout of all entries for each result: element n + 1 belongs to number n.
create function private.roulette_payouts(p_bets jsonb) returns numeric[]
language sql immutable set search_path = ''
as $$
  with b as materialized (
    select (v ->> 'amount')::numeric as amount, private.roulette_covers(v) as covers
    from jsonb_array_elements(p_bets) v
  )
  select array_agg(total order by n) from (
    select n, coalesce(sum(b.amount * 36 / cardinality(b.covers)) filter (where n = any (b.covers)), 0) as total
    from generate_series(0, 36) n cross join b group by n) t
$$;

-- Checks a new roulette intent and its outcome against live limits.
-- Returns the largest payout that the entries could have won.
create function private.check_roulette(
  p_decision private.decision, p_bet bigint, p_payout bigint, p_outcome jsonb, p_bets jsonb
) returns numeric
language plpgsql stable set search_path = ''
as $$
declare
  v_payouts numeric[];
  v_total numeric;
  v_min numeric;
  v_number int;
begin
  if coalesce(jsonb_typeof(p_bets), '') <> 'array'
     or jsonb_array_length(p_bets) not between 1 and p_decision.roulette_max_bets
     or not coalesce(private.is_whole(p_outcome -> 'number', 0, 36), false) then
    raise exception 'invalid_input';
  end if;
  v_payouts := private.roulette_payouts(p_bets);
  select sum((v ->> 'amount')::numeric), min((v ->> 'amount')::numeric) into v_total, v_min
  from jsonb_array_elements(p_bets) v;
  v_number := (p_outcome -> 'number')::int;
  if v_min < p_decision.min_bet
     or v_total <> p_bet
     or (p_outcome ->> 'totalBet')::numeric is distinct from p_bet
     or (p_outcome ->> 'totalPayout')::numeric is distinct from p_payout
     or v_payouts[v_number + 1] <> p_payout then
    raise exception 'invalid_input';
  end if;
  return (select max(x) from unnest(v_payouts) x);
end $$;

create function private.replay_round(p_round public.game_rounds) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'replayed', true, 'round_id', p_round.id, 'pocket', p_round.pocket, 'outcome', p_round.outcome,
    'balance_before', null,
    'balance_after', case when p_round.pocket = 'club' then p.balance end,
    'lose_streak', case p_round.game when 'slots' then p.lose_streak_slots else p.lose_streak_roulette end)
  from public.profiles p where p.id = p_round.user_id
$$;

create function public.wallet_settle_round(
  p_user_id uuid, p_game text, p_request_id uuid, p_bet bigint, p_payout bigint,
  p_outcome jsonb, p_request_payload jsonb, p_replay_only boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  d private.decision;
  g public.game_rounds;
  v_forced boolean;
  v_max numeric;
  v_now timestamptz;
  v_round uuid;
  v_balance bigint;
  v_streak int;
begin
  perform private.lock_profiles(p_user_id);
  d := private.read_decision(p_user_id);
  if d.user_id is null then raise exception 'not_found'; end if;
  perform private.require_play(d);
  if p_request_id is null or p_request_payload is null then raise exception 'invalid_input'; end if;

  select * into g from public.game_rounds where user_id = p_user_id and request_id = p_request_id;
  if found then
    if g.game <> p_game or g.request_payload <> p_request_payload then
      raise exception 'request_conflict';
    end if;
    return private.replay_round(g);
  end if;
  if exists (select 1 from private.club_receipts c
             where c.actor_id = p_user_id and c.kind = 'game' and c.request_id = p_request_id) then
    raise exception 'request_conflict';
  end if;
  if coalesce(p_replay_only, false) then raise exception 'not_found'; end if;

  -- The request and the outcome must agree on forcing, and only a Club QA profile may force.
  v_forced := p_request_payload ? 'force';
  if (v_forced or p_outcome ? 'forced') and not d.is_test then
    raise exception 'not_test_account';
  end if;
  if p_outcome is null or p_bet is null or p_payout is null or p_bet <= 0 or p_payout < 0
     or v_forced <> coalesce(p_outcome -> 'forced' = 'true'::jsonb, false)
     or p_request_payload ->> 'game' is distinct from p_game
     or p_request_payload ->> 'pocket' is distinct from 'club' then
    raise exception 'invalid_input';
  end if;

  if p_game = 'roulette' then
    if (p_request_payload - array['game', 'pocket', 'bets', 'force']) <> '{}'::jsonb then
      raise exception 'invalid_input';
    end if;
    v_max := private.check_roulette(d, p_bet, p_payout, p_outcome, p_request_payload -> 'bets');
  else
    raise exception 'invalid_input';
  end if;

  v_now := private.decision_now();
  if v_now - d.last_action_at < make_interval(secs => d.cooldown_ms / 1000.0) then
    raise exception 'too_fast';
  end if;
  if p_bet > d.balance then raise exception 'insufficient_funds'; end if;
  if d.balance::numeric - p_bet + v_max > private.max_safe() then raise exception 'invalid_input'; end if;

  insert into public.game_rounds
    (user_id, game, request_id, pocket, request_payload, rules_version, season_id, bet, payout, outcome, created_at)
  values (p_user_id, p_game, p_request_id, 'club', p_request_payload, 'roulette-1.0', d.season_id,
          p_bet, p_payout, p_outcome, v_now)
  returning id into v_round;
  v_balance := private.apply_ledger(p_user_id, 'bet', -p_bet, v_round, null, null, null, d.season_id, v_now);
  if p_payout > 0 then
    v_balance := private.apply_ledger(p_user_id, 'win', p_payout, v_round, null, null, null, d.season_id, v_now);
  end if;
  update public.profiles set
    last_action_at = v_now,
    lose_streak_roulette = case when p_payout < p_bet then lose_streak_roulette + 1 else 0 end
  where id = p_user_id
  returning lose_streak_roulette into v_streak;

  return jsonb_build_object(
    'replayed', false, 'round_id', v_round, 'pocket', 'club', 'outcome', p_outcome,
    'balance_before', d.balance, 'balance_after', v_balance, 'lose_streak', v_streak);
end $$;

-- The game branch now shares one replay result with settlement.
create or replace function public.get_club_receipt(
  p_request_id uuid, p_kind text default 'club', p_resolve boolean default false
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  g public.game_rounds;
  r private.club_receipts;
begin
  if coalesce(p_resolve, false) then
    -- Every writer of this actor takes the same lock, so a miss below is final.
    perform private.lock_profiles(v_uid);
  end if;
  perform private.require_play(private.read_decision(v_uid));
  if p_request_id is null or p_kind is null or p_kind not in ('club', 'game') then
    raise exception 'invalid_input';
  end if;

  if p_kind = 'game' then
    select * into g from public.game_rounds where user_id = v_uid and request_id = p_request_id;
    if found then
      return jsonb_build_object('action', 'game', 'result', private.replay_round(g));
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

create function public.admin_reconcile()
returns table (user_id uuid, username text, balance bigint, ledger_sum numeric, diff numeric)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  return query
    select p.id, p.username, p.balance, coalesce(l.total, 0), p.balance - coalesce(l.total, 0)
    from public.profiles p
    left join (select l.user_id, sum(l.amount) as total from public.ledger l group by l.user_id) l on l.user_id = p.id
    where p.balance <> coalesce(l.total, 0)
    order by p.username;
end $$;

grant execute on function public.wallet_settle_round(uuid, text, uuid, bigint, bigint, jsonb, jsonb, boolean) to service_role;
grant execute on function public.admin_reconcile() to authenticated;
-- Read-only preflight of the play function.
grant select on public.game_rounds, public.game_config to service_role;

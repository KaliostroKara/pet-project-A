-- M3: Club settlement for slots (SPEC 5.2, 6.2). The roulette path is unchanged.

-- Reads an exact whole amount of an outcome: a JSON integer or a canonical decimal string.
create function private.whole_value(p_value jsonb) returns numeric
language plpgsql immutable set search_path = ''
as $$
begin
  if jsonb_typeof(p_value) = 'number' and p_value::numeric = trunc(p_value::numeric) then
    return p_value::numeric;
  elsif jsonb_typeof(p_value) = 'string' and p_value #>> '{}' ~ '^-?[1-9][0-9]*$' then
    return (p_value #>> '{}')::numeric;
  end if;
  raise exception 'invalid_input';
end $$;

-- Checks a new slot intent and the accounting of its outcome. The symbols themselves are the
-- engine's responsibility. Returns the largest payout this stake could have won.
create function private.check_slots(
  p_decision private.decision, p_bet bigint, p_payout bigint, p_outcome jsonb, p_intent_bet jsonb
) returns numeric
language plpgsql stable set search_path = ''
as $$
declare
  v_limit constant numeric := 5000::numeric * p_bet;
  v_base numeric := private.whole_value(p_outcome -> 'baseWin');
  v_envelopes numeric := 0;
  v_free numeric := 0;
  v_raw numeric := private.whole_value(p_outcome -> 'rawTotal');
begin
  if jsonb_typeof(p_outcome -> 'envelopes') = 'object' then
    v_envelopes := private.whole_value(p_outcome #> '{envelopes,amount}');
    if v_envelopes <> private.whole_value(p_outcome #> '{envelopes,betMultiplier}') * p_bet then
      raise exception 'invalid_input';
    end if;
  end if;
  if jsonb_typeof(p_outcome -> 'freeSpins') = 'object' then
    v_free := private.whole_value(p_outcome #> '{freeSpins,win}');
    if v_free is distinct from (select sum(private.whole_value(s -> 'evaluation' -> 'win'))
                                from jsonb_array_elements(p_outcome #> '{freeSpins,spins}') s) then
      raise exception 'invalid_input';
    end if;
  end if;
  if p_outcome ->> 'rulesVersion' is distinct from 'slots-2.0'
     or not coalesce(private.is_whole(p_intent_bet, 1, private.max_safe()), false)
     or p_intent_bet::numeric <> p_bet
     or private.whole_value(p_outcome -> 'bet') <> p_bet
     or p_bet % 10 <> 0 or p_bet < p_decision.min_bet
     or least(v_base, v_envelopes, v_free) < 0
     or v_base <> private.whole_value(p_outcome #> '{base,win}')
                  * (case when jsonb_typeof(p_outcome -> 'lendLease') = 'object'
                         then private.whole_value(p_outcome #> '{lendLease,multiplier}') else 1 end)
     or v_raw <> v_base + v_envelopes + v_free
     or private.whole_value(p_outcome -> 'totalPayout') <> p_payout
     or p_payout <> least(v_raw, v_limit)
     or private.whole_value(p_outcome -> 'confiscated') <> v_raw - p_payout then
    raise exception 'invalid_input';
  end if;
  return v_limit;
end $$;

create or replace function public.wallet_settle_round(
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
  v_rules text;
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

  if p_game = 'roulette' and (p_request_payload - array['game', 'pocket', 'bets', 'force']) = '{}'::jsonb then
    v_rules := 'roulette-1.0';
    v_max := private.check_roulette(d, p_bet, p_payout, p_outcome, p_request_payload -> 'bets');
  elsif p_game = 'slots' and (p_request_payload - array['game', 'pocket', 'bet', 'force']) = '{}'::jsonb then
    v_rules := 'slots-2.0';
    v_max := private.check_slots(d, p_bet, p_payout, p_outcome, p_request_payload -> 'bet');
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
  values (p_user_id, p_game, p_request_id, 'club', p_request_payload, v_rules, d.season_id,
          p_bet, p_payout, p_outcome, v_now)
  returning id into v_round;
  v_balance := private.apply_ledger(p_user_id, 'bet', -p_bet, v_round, null, null, null, d.season_id, v_now);
  if p_payout > 0 then
    v_balance := private.apply_ledger(p_user_id, 'win', p_payout, v_round, null, null, null, d.season_id, v_now);
  end if;
  update public.profiles set
    last_action_at = v_now,
    lose_streak_slots = case when p_game <> 'slots' then lose_streak_slots when p_payout < p_bet then lose_streak_slots + 1 else 0 end,
    lose_streak_roulette = case when p_game <> 'roulette' then lose_streak_roulette when p_payout < p_bet then lose_streak_roulette + 1 else 0 end
  where id = p_user_id
  returning case p_game when 'slots' then lose_streak_slots else lose_streak_roulette end into v_streak;

  return jsonb_build_object(
    'replayed', false, 'round_id', v_round, 'pocket', 'club', 'outcome', p_outcome,
    'balance_before', d.balance, 'balance_after', v_balance, 'lose_streak', v_streak);
end $$;

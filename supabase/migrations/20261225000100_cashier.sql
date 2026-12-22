-- M4: deposit review (SPEC 5.3) and the satellite counter (SPEC 5.1).

create index ledger_season_withdraw_idx on public.ledger (season_id) where type = 'withdraw';

create function public.get_satellite() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_season int;
  v_goal numeric;
  v_take numeric;
  v_positive numeric;
begin
  perform private.require_play(private.read_decision(auth.uid()));
  -- One statement, so both sources and the season come from one snapshot. Withdrawals are negative.
  select s.id, c.satellite_goal,
         coalesce((select sum(g.bet::numeric - g.payout) from public.game_rounds g
                   join public.profiles p on p.id = g.user_id and not p.is_test
                   where g.season_id = s.id and g.pocket = 'club'), 0)
         - coalesce((select sum(l.amount) from public.ledger l
                     join public.profiles p on p.id = l.user_id and not p.is_test
                     where l.season_id = s.id and l.type = 'withdraw'), 0)
  into strict v_season, v_goal, v_take
  from public.seasons s cross join public.game_config c
  where s.ended_at is null and c.id = 1;
  v_positive := greatest(v_take, 0);
  return jsonb_build_object(
    'season_id', v_season,
    'take', private.whole_amount(v_take),
    'collected', private.whole_amount(v_positive % v_goal),
    'goal', private.whole_amount(v_goal),
    'launches', private.whole_amount(div(v_positive, v_goal)),
    'progress_pct', div(100 * (v_positive % v_goal), v_goal)::int);
end $$;

create function public.admin_list_deposits(p_status text default 'pending')
returns table (
  id uuid, user_id uuid, username text, amount bigint, status text, comment text,
  created_at timestamptz, reviewed_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_status is not null and p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'invalid_input';
  end if;
  return query
    select q.id, q.user_id, p.username, q.amount, q.status, q.comment, q.created_at, q.reviewed_at
    from public.deposit_requests q
    join public.profiles p on p.id = q.user_id
    where p_status is null or q.status = p_status
    order by (q.status = 'pending') desc, case when q.status = 'pending' then q.created_at end,
             q.reviewed_at desc, q.id;
end $$;

create function public.admin_review_deposit(
  p_id uuid, p_approve boolean, p_request_id uuid, p_comment text default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_comment text := nullif(btrim(p_comment), '');
  v_status text := case when p_approve then 'approved' else 'rejected' end;
  v_target uuid;
  v_intent jsonb;
  v_result jsonb;
  q public.deposit_requests;
  t private.decision;
  v_now timestamptz;
  v_balance bigint;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_id is null or p_approve is null or p_request_id is null or char_length(v_comment) > 500 then
    raise exception 'invalid_input';
  end if;
  -- The owner of a request never changes, so it can be read before the profile locks.
  select r.user_id into v_target from public.deposit_requests r where r.id = p_id;
  perform private.lock_profiles(v_uid, v_target);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  v_intent := jsonb_build_object('id', p_id, 'approve', p_approve, 'comment', v_comment);
  v_result := private.find_receipt(v_uid, p_request_id, 'admin_review_deposit', v_target, v_intent);
  if v_result is not null then
    return v_result;
  end if;

  select * into q from public.deposit_requests r where r.id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if q.status <> 'pending' then raise exception 'request_conflict'; end if;
  t := private.read_decision(v_target);
  if t.erasure_state <> 'none' then raise exception 'erasure_pending'; end if;
  if p_approve then
    perform private.require_play(t);
  end if;

  v_now := private.decision_now();
  update public.deposit_requests set
    status = v_status, comment = v_comment, reviewed_by = v_uid, reviewed_at = v_now
  where id = p_id;
  v_balance := t.balance;
  if p_approve then
    v_balance := private.apply_ledger(v_target, 'deposit', q.amount, null, p_id, null, v_uid, t.season_id, v_now);
  end if;
  v_result := jsonb_build_object('status', v_status, 'balance', v_balance);
  perform private.save_receipt(v_uid, p_request_id, 'admin_review_deposit', v_target, v_intent, v_result, v_now);
  perform private.log_admin('admin_review_deposit', v_target, jsonb_build_object(
    'deposit_id', p_id, 'status', v_status, 'amount', q.amount, 'self', v_target = v_uid));
  return v_result;
end $$;

grant execute on function public.get_satellite() to authenticated;
grant execute on function public.admin_list_deposits(text) to authenticated;
grant execute on function public.admin_review_deposit(uuid, boolean, uuid, text) to authenticated;

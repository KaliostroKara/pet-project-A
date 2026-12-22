-- Admin RPCs in M1 scope (SPEC 5.3): list, status, test flag and balance adjustment.

create function public.admin_list_users(p_status text default null)
returns table (
  id uuid, username text, role text, status text, is_test boolean, balance bigint,
  created_at timestamptz, last_action_at timestamptz, erasure_state text)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_status is not null and p_status not in ('pending', 'approved', 'blocked') then
    raise exception 'invalid_input';
  end if;
  return query
    select p.id, p.username, p.role, p.status, p.is_test, p.balance,
           p.created_at, p.last_action_at, p.erasure_state
    from public.profiles p
    where p_status is null or p.status = p_status
    order by p.created_at desc, p.id;
end $$;

create function public.admin_set_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  t public.profiles;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_user is null or p_status is null or p_status not in ('pending', 'approved', 'blocked') then
    raise exception 'invalid_input';
  end if;
  if p_user = v_uid then raise exception 'self_action'; end if;
  perform private.share_open_season();
  perform private.lock_profiles(v_uid, p_user);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  select * into t from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if t.erasure_state <> 'none' then raise exception 'erasure_pending'; end if;
  if t.status = p_status then return; end if;
  update public.profiles set status = p_status where id = p_user;
  perform private.log_admin('admin_set_status', p_user, jsonb_build_object('from', t.status, 'to', p_status));
end $$;

-- True when nothing ties the profile to earlier play, money or operations (SPEC 3.1.16).
create function private.has_no_history(p_user uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (select 1 from public.game_rounds where user_id = p_user)
     and not exists (select 1 from public.ledger where user_id = p_user)
     and not exists (select 1 from public.deposit_requests where user_id = p_user)
     and not exists (select 1 from public.season_results where user_id = p_user)
     and not exists (select 1 from private.club_receipts where actor_id = p_user or target_id = p_user)
$$;

create function public.admin_set_test(p_user uuid, p_is_test boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  t public.profiles;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_user is null or p_is_test is null then raise exception 'invalid_input'; end if;
  if p_user = v_uid then raise exception 'self_action'; end if;
  perform private.share_open_season();
  perform private.lock_profiles(v_uid, p_user);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  select * into t from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if t.erasure_state <> 'none' then raise exception 'erasure_pending'; end if;
  if t.is_test = p_is_test then return; end if;
  if t.role <> 'player' or not private.has_no_history(p_user) then
    raise exception 'invalid_input';
  end if;
  update public.profiles set is_test = p_is_test where id = p_user;
  perform private.log_admin('admin_set_test', p_user, jsonb_build_object('is_test', p_is_test));
end $$;

create function public.admin_adjust_balance(p_user uuid, p_amount bigint, p_comment text, p_request_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_comment text := btrim(p_comment);
  v_intent jsonb;
  v_result jsonb;
  t private.decision;
  v_now timestamptz;
  v_balance bigint;
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_user is null or p_request_id is null or p_amount is null or p_amount = 0
     or p_amount not between -private.max_safe() and private.max_safe()
     or coalesce(v_comment, '') = '' or char_length(v_comment) > 500 then
    raise exception 'invalid_input';
  end if;
  perform private.lock_profiles(v_uid, p_user);
  if not private.is_admin() then raise exception 'forbidden'; end if;
  v_intent := jsonb_build_object('user', p_user, 'amount', p_amount, 'comment', v_comment);
  v_result := private.find_receipt(v_uid, p_request_id, 'admin_adjust_balance', p_user, v_intent);
  if v_result is not null then
    return v_result;
  end if;
  t := private.read_decision(p_user);
  if t.user_id is null then raise exception 'not_found'; end if;
  if t.erasure_state <> 'none' then raise exception 'erasure_pending'; end if;
  if p_amount > 0 then
    perform private.require_play(t);
  end if;
  v_now := private.decision_now();
  v_balance := private.apply_ledger(
    p_user, case when p_amount > 0 then 'admin_credit' else 'admin_debit' end,
    p_amount, null, null, v_comment, v_uid, t.season_id, v_now);
  v_result := jsonb_build_object('balance', v_balance);
  perform private.save_receipt(v_uid, p_request_id, 'admin_adjust_balance', p_user, v_intent, v_result, v_now);
  perform private.log_admin('admin_adjust_balance', p_user, jsonb_build_object(
    'amount', p_amount, 'balance_after', v_balance, 'self', p_user = v_uid));
  return v_result;
end $$;

-- Completes a QA account created by the admin-users function (SPEC 7.3): test flag,
-- approval and acceptance in one transaction. Service key only, with the verified actor.
create function public.service_complete_test_user(p_actor uuid, p_user uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.profiles;
  c public.game_config;
  v_now timestamptz;
begin
  perform private.share_open_season();
  perform private.lock_profiles(p_actor, p_user);
  if not private.is_admin_for(p_actor) then raise exception 'forbidden'; end if;
  select * into t from public.profiles where id = p_user;
  if not found then raise exception 'not_found'; end if;
  if t.status <> 'pending' or t.role <> 'player' or t.is_test or t.erasure_state <> 'none'
     or not private.has_no_history(p_user)
     or not exists (select 1 from auth.users u
                    where u.id = p_user and u.email like 'test+%@patrioty.invalid') then
    raise exception 'invalid_input';
  end if;
  select * into strict c from public.game_config where id = 1 for share;
  v_now := private.decision_now();
  update public.profiles set
    is_test = true, status = 'approved',
    terms_version = c.terms_version, accepted_terms_date = c.terms_date,
    terms_accepted_at = v_now, age_confirmed_at = v_now
  where id = p_user;
  insert into public.admin_log (admin_id, action, target_user, payload)
  values (p_actor, 'create_test_user', p_user, '{}'::jsonb);
end $$;

-- M5: ledger pages and statistics (SPEC 5.3, 10). Read only.

create index ledger_page_idx on public.ledger (created_at desc, id desc);

create function public.admin_ledger(
  p_user uuid default null, p_limit int default 100, p_before timestamptz default null, p_before_id bigint default null
) returns table (
  id text, user_id uuid, username text, type text, amount bigint, balance_after bigint, round_id uuid,
  ref_id uuid, comment text, season_id int, created_by uuid, created_by_name text, created_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_limit is null or p_limit not between 1 and 500 or (p_before is null) <> (p_before_id is null) then
    raise exception 'invalid_input';
  end if;
  return query
    select l.id::text, l.user_id, p.username, l.type, l.amount, l.balance_after, l.round_id,
           l.ref_id, coalesce(a.comment, l.comment), l.season_id, a.actor_id, w.username, l.created_at
    from public.ledger l
    join public.profiles p on p.id = l.user_id
    left join private.ledger_attribution a on a.ledger_id = l.id
    left join public.profiles w on w.id = a.actor_id
    where (p_user is null or l.user_id = p_user)
      and (p_before is null or (l.created_at, l.id) < (p_before, p_before_id))
    order by l.created_at desc, l.id desc
    limit p_limit;
end $$;

create function public.admin_stats(p_from timestamptz, p_to timestamptz) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_input'; end if;
  return (
    with r as (
      select g.id, g.user_id, p.username, g.game, g.bet::numeric as bet, g.payout::numeric as payout, g.outcome, g.created_at
      from public.game_rounds g
      join public.profiles p on p.id = g.user_id and not p.is_test
      where g.pocket = 'club' and g.created_at >= p_from and g.created_at < p_to
    ), sums as (
      select r.game, count(*) as rounds, sum(r.bet) as bet, sum(r.payout) as payout from r group by r.game
    ), days as (
      select private.kyiv_today(r.created_at) as day, count(distinct r.user_id) as players from r group by 1
    ), wins as (
      select r.id, r.username, r.game, r.bet, r.payout, r.payout - r.bet as net, r.created_at
      from r where r.payout > r.bet order by net desc, r.id limit 10
    ), money as (
      select l.type, sum(l.amount) as total
      from public.ledger l join public.profiles p on p.id = l.user_id and not p.is_test
      where l.created_at >= p_from and l.created_at < p_to group by l.type
    )
    select jsonb_build_object(
      'games', (select jsonb_object_agg(k.game, jsonb_build_object(
          'rounds', coalesce(s.rounds, 0),
          'bet', private.whole_amount(coalesce(s.bet, 0)),
          'payout', private.whole_amount(coalesce(s.payout, 0)),
          'rtp', s.payout / s.bet,
          'ggr', private.whole_amount(coalesce(s.bet - s.payout, 0)),
          'avg_bet', s.bet / s.rounds))
        from (values ('slots'), ('roulette')) k(game) left join sums s on s.game = k.game),
      'daily_active', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'players', d.players) order by d.day), '[]'::jsonb) from days d),
      'top_wins', (select coalesce(jsonb_agg(jsonb_build_object(
          'username', w.username, 'game', w.game, 'bet', w.bet, 'payout', w.payout, 'net', w.net, 'created_at', w.created_at)
          order by w.net desc, w.id), '[]'::jsonb) from wins w),
      'slot_features', (select jsonb_build_object(
          'bus', count(*) filter (where jsonb_typeof(r.outcome -> 'bus') = 'object'),
          'blackout', count(*) filter (where jsonb_typeof(r.outcome -> 'blackout') = 'object'),
          'lend_lease', count(*) filter (where jsonb_typeof(r.outcome -> 'lendLease') = 'object'),
          'envelopes', count(*) filter (where jsonb_typeof(r.outcome -> 'envelopes') = 'object'),
          'freespins', count(*) filter (where jsonb_typeof(r.outcome -> 'freeSpins') = 'object'),
          'confiscated_rounds', count(*) filter (where (r.outcome ->> 'confiscated')::numeric > 0),
          'confiscated_amount', private.whole_amount(coalesce(sum((r.outcome ->> 'confiscated')::numeric), 0)))
        from r where r.game = 'slots'),
      'totals', (select jsonb_object_agg(k.type, private.whole_amount(coalesce(m.total, 0)))
        from (values ('daily_bonus'), ('admin_credit'), ('admin_debit'), ('deposit'), ('withdraw')) k(type)
        left join money m on m.type = k.type)));
end $$;

grant execute on function public.admin_ledger(uuid, int, timestamptz, bigint) to authenticated;
grant execute on function public.admin_stats(timestamptz, timestamptz) to authenticated;

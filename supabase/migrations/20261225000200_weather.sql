-- M4: weather cache access with one shared budget and one refresh per cell (weather guide §4).
-- Only the weather function calls these. No lock is held while it waits for the provider.

-- One row per outgoing request, without the cell. Rows older than the trailing hour are removed.
create table private.weather_attempts (
  id bigint generated always as identity primary key,
  attempted_at timestamptz not null
);
create index weather_attempts_time_idx on private.weather_attempts (attempted_at);

-- The running refresh of a cell. A crashed refresh expires by itself.
create table private.weather_leases (
  cell text primary key,
  lease uuid not null,
  expires_at timestamptz not null
);
alter table private.weather_attempts enable row level security;
alter table private.weather_leases enable row level security;

-- Decides what to do for each distinct cell: 'fresh', 'fetch' (the caller owns the lease),
-- 'wait' (another call is fetching) or 'exhausted' (no budget left).
create function public.service_weather_begin(p_cells text[]) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_cell text;
  v_now timestamptz;
  w public.weather_cache;
  l private.weather_leases;
  v_action text;
  v_lease uuid;
  v_result jsonb := '{}'::jsonb;
begin
  if p_cells is null or cardinality(p_cells) not between 1 and 2 then raise exception 'invalid_input'; end if;
  -- One short critical section for the budget and the leases.
  perform pg_advisory_xact_lock(hashtextextended('patrioty.weather', 0));
  v_now := private.decision_now();
  delete from private.weather_attempts where attempted_at <= v_now - interval '1 hour';
  foreach v_cell in array p_cells loop
    v_lease := null;
    select * into w from public.weather_cache where cell = v_cell;
    select * into l from private.weather_leases where cell = v_cell and expires_at > v_now;
    if w.cell is not null and v_now - w.fetched_at < interval '30 minutes' then
      v_action := 'fresh';
    elsif l.cell is not null then
      v_action := 'wait';
      v_lease := l.lease;
    elsif (select count(*) from private.weather_attempts) < 300 then
      v_action := 'fetch';
      v_lease := gen_random_uuid();
      insert into private.weather_attempts (attempted_at) values (v_now);
      insert into private.weather_leases (cell, lease, expires_at) values (v_cell, v_lease, v_now + interval '10 seconds')
      on conflict (cell) do update set lease = excluded.lease, expires_at = excluded.expires_at;
    else
      v_action := 'exhausted';
    end if;
    v_result := v_result || jsonb_build_object(v_cell, jsonb_build_object('action', v_action, 'lease', v_lease, 'payload', w.payload));
  end loop;
  return v_result;
end $$;

-- Ends a refresh. A null payload means that it failed, and the cached entry keeps its age.
create function public.service_weather_finish(p_cell text, p_lease uuid, p_payload jsonb) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from private.weather_leases where cell = p_cell and lease = p_lease;
  if found and p_payload is not null then
    insert into public.weather_cache (cell, payload, fetched_at) values (p_cell, p_payload, private.decision_now())
    on conflict (cell) do update set payload = excluded.payload, fetched_at = excluded.fetched_at;
  end if;
end $$;

-- What a waiting call sees: whether that refresh still runs, and the entry with its freshness.
create function public.service_weather_peek(p_cell text, p_lease uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'running', exists (select 1 from private.weather_leases l
                       where l.cell = p_cell and l.lease = p_lease and l.expires_at > private.decision_now()),
    'payload', w.payload,
    'fresh', coalesce(private.decision_now() - w.fetched_at < interval '30 minutes', false))
  from (select 1) one left join public.weather_cache w on w.cell = p_cell
$$;

grant execute on function public.service_weather_begin(text[]) to service_role;
grant execute on function public.service_weather_finish(text, uuid, jsonb) to service_role;
grant execute on function public.service_weather_peek(text, uuid) to service_role;

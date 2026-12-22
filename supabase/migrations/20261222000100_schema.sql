-- M1 schema (SPEC 4.1). Tables, first season and the configuration row.

-- Function privileges. The built-in EXECUTE grant to PUBLIC can only be removed
-- from the global defaults of the creating role: a per-schema REVOKE does not undo it.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;

create schema private;
revoke all on schema private from public;
alter default privileges in schema private revoke execute on functions from public;

create table public.seasons (
  id int generated always as identity primary key,
  name text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz null
);
create unique index seasons_single_open on public.seasons ((1)) where ended_at is null;
insert into public.seasons (name) values ('Сезон 1');

create table public.game_config (
  id int primary key default 1 check (id = 1),
  min_bet int not null default 10,
  daily_floor bigint not null default 10000,
  cooldown_ms int not null default 1000,
  deposit_min bigint not null default 100,
  deposit_max bigint not null default 100000,
  roulette_max_bets int not null default 50,
  bonus_tz text not null default 'Europe/Kyiv',
  terms_version text not null default '1.3',
  terms_date date not null default '2026-12-12',
  satellite_goal bigint not null default 1000000,
  wallet_enabled boolean not null default false
);
insert into public.game_config (id) values (1);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_А-ЩЬЮЯЄІЇҐа-щьюяєіїґ]{3,20}$'),
  role text not null default 'player' check (role in ('player', 'admin')),
  status text not null default 'pending' check (status in ('pending', 'approved', 'blocked')),
  balance bigint not null default 0 check (balance >= 0),
  last_bonus_date date null,
  last_action_at timestamptz null,
  lose_streak_slots int not null default 0,
  lose_streak_roulette int not null default 0,
  total_withdrawn numeric not null default 0
    check (total_withdrawn >= 0 and total_withdrawn = trunc(total_withdrawn)),
  is_test boolean not null default false,
  terms_version text null,
  terms_accepted_at timestamptz null,
  accepted_terms_date date null,
  age_confirmed_at timestamptz null,
  erasure_state text not null default 'none' check (erasure_state in ('none', 'requested', 'auth_pending')),
  erasure_reason text null,
  created_at timestamptz not null default now()
);
create unique index profiles_username_lower_key on public.profiles (lower(username));

create table public.game_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  game text not null check (game in ('slots', 'roulette')),
  request_id uuid not null,
  pocket text not null default 'club' check (pocket in ('club', 'devnet')),
  request_payload jsonb not null,
  rules_version text not null,
  season_id int null references public.seasons (id),
  bet bigint not null check (bet > 0),
  payout bigint not null check (payout >= 0),
  outcome jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);
create index game_rounds_user_created_idx on public.game_rounds (user_id, created_at desc);
create index game_rounds_created_idx on public.game_rounds (created_at);
create index game_rounds_season_user_idx on public.game_rounds (season_id, user_id);

create table public.ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id),
  type text not null check (type in (
    'bet', 'win', 'daily_bonus', 'admin_credit', 'admin_debit',
    'deposit', 'withdraw', 'admin_reset', 'season_reset')),
  amount bigint not null check (amount <> 0),
  balance_after bigint not null check (balance_after >= 0),
  round_id uuid null references public.game_rounds (id),
  ref_id uuid null,
  comment text null,
  season_id int null references public.seasons (id),
  created_by uuid null,
  created_at timestamptz not null default now()
);
create index ledger_user_created_idx on public.ledger (user_id, created_at desc);
create index ledger_round_idx on public.ledger (round_id);

create table public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id),
  amount bigint not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  comment text null,
  reviewed_by uuid null,
  reviewed_at timestamptz null,
  created_at timestamptz not null default now()
);
create unique index deposit_requests_one_pending on public.deposit_requests (user_id) where status = 'pending';

create table public.mascot_phrases (
  id uuid primary key default gen_random_uuid(),
  source_no int null unique,
  mascot text not null check (mascot in ('taras', 'major')),
  situation text not null,
  text text not null check (char_length(text) between 1 and 300),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.admin_log (
  id bigint generated always as identity primary key,
  admin_id uuid null,
  action text not null,
  target_user uuid null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.season_results (
  id bigint generated always as identity primary key,
  season_id int not null references public.seasons (id),
  rank int not null,
  user_id uuid null references public.profiles (id) on delete set null,
  username text not null,
  net numeric not null check (net = trunc(net)),
  rounds bigint not null,
  balance bigint not null
);
create index season_results_season_rank_idx on public.season_results (season_id, rank);

create table public.weather_cache (
  cell text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null
);
create index weather_cache_fetched_idx on public.weather_cache (fetched_at);

-- One row per committed Club command, or a terminal not_applied marker (SPEC 5.4).
create table private.club_receipts (
  actor_id uuid not null,
  kind text not null check (kind in ('club', 'game')),
  request_id uuid not null,
  action text not null,
  target_id uuid null,
  intent jsonb not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, kind, request_id)
);
create index club_receipts_target_idx on private.club_receipts (target_id);

-- Erasable link between an immutable ledger row and the admin who caused it (SPEC 4.1).
create table private.ledger_attribution (
  ledger_id bigint primary key references public.ledger (id) on delete cascade,
  actor_id uuid not null,
  comment text null
);
create index ledger_attribution_actor_idx on private.ledger_attribution (actor_id);

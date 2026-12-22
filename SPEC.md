# «Патріоти» — Technical Specification v1.7

**Status · 2026-12-13 · Revision v1.7.** v1.6 by Codex plus the fixes of the independent review in [REVIEW_RU.md](REVIEW_RU.md). The owner kept the v1.6 design and scheduled one more independent review before M1. No implementation or deployment has started. Only the owner can start a named milestone. Workflow: [START_HERE.md](START_HERE.md).

[Acceptance examples](docs/ACCEPTANCE.md) define common cases for both implementations. [Devnet](docs/DEVNET.md) extends this contract only during W1–W3 after the Club release. A conflict between normative files is a review finding. Report it with a reproducible example before changing either contract. Code structure outside explicit contracts is an implementation choice. Identical interfaces do not establish migration or data compatibility.

---

## 0. Summary

A satirical online casino for a closed group of friends. One Club balance in M1–M6. A second isolated balance follows in W2. Club chips use a satirical dollar sign. From stage W1 (after the closed release), free Devnet units display as tPAT. There is no real money or redeemable prize. Two games: a 5×3 video slot with three base modifiers, two bonuses and a payout cap (RTP 92%, max win 5 000 × bet) and European roulette (RTP 97.3%). The leaderboard ranks the season’s net game result. A lobby bar «Збір на супутник» turns the season’s house take into the Major’s fundraising. Two satirical mascots comment on key moments. Registration creates a pending profile. Club access requires admin approval. An admin panel covers users, chips, deposit requests, ledger, phrases and analytics. The deployment targets free tiers, subject to account availability and quotas at setup: Supabase (Auth, Postgres, Edge Functions) and Vercel (static SPA).

Player UI is **Ukrainian**. Technical deliverables are **English**. The owner review and historical review are in Russian. Existing paths are retained for supporting material.

### 0.1. Non-goals for v1

Real-money payments, chip transfers between players, jackpots, missions/levels, provably fair, sounds, CAPTCHA, admin MFA, native apps, i18n beyond Ukrainian.

### 0.2. Changes vs. plan v1 (from the architecture review)

1. **Game logic moved from SQL to a TypeScript engine** shared by the server, unit tests and the RTP simulation. One implementation, no drift between server math and simulated math. Money still moves in a single Postgres transaction.
2. **New critical invariant:** the settlement RPC is executable **only** by `service_role`. Otherwise a player could call it with any payout.
3. **Idempotency (`requestId`) is in v1**, not stage 2. Network retries to an Edge Function make double charges more likely.
4. **"Max" bet = balance rounded down to a multiple of 10**, so line bets stay integers.
5. **Lose streaks are tracked per game**, because each game has its own mascot.
6. **The starting $10,000 comes from the first daily bonus**: a new profile has balance 0 and no `last_bonus_date`. No special code path.
7. **`check_username` RPC**: errors from an auth trigger are opaque to the client, so username validity is checked before sign-up.
8. **Deposit requests:** amount limits and at most one pending request per user.
9. **Admin self-actions are allowed** (adjust own balance, review own deposit) and logged with `self: true`. **Test accounts** (`is_test`) are hidden from the leaderboard, stats and seasons, can be reset or purged completely, and accept forced outcomes for QA.
10. **Environments.** The owner runs **two independent implementations** (Codex and Claude Code), each with its own isolated Supabase project in an EU region. At M6 the selected project is prepared for the Club release. The other project is reserved for sequential isolated QA after M6. Follow [environment rules](START_HERE.md#environments). Never test against live friend data.
11. **Legal:** Terms of Use, Privacy Policy and Satire Disclaimer (Ukrainian, in `content/legal/`), four mandatory consent checkboxes at registration, versioned acceptance stored on the profile. When the version changes, play is blocked until the player accepts again.

---

### 0.3. Test wallet (after release)

The owner wants a real test-network round trip (wallet → game → wallet) plus the separate Club joke button. Default deployment profile — Solana Devnet, a non-transferable Token-2022 mint, ticker tPAT. Club remains fully usable without a wallet. Sections 1–10 describe Club unless a rule explicitly mentions Devnet. One engine plays both.

**Order:** M1–M6 build and release the Club casino to friends, with **no wallet code**. Two hooks are prepared so the wallet needs no refactor later: `game_rounds.pocket` (default `club`) and `game_config.wallet_enabled` (default `false`). After M6 come W1 (wallet link and free grant), W2 (deposit → roulette → return), W3 (slots on Devnet, seasons and erasure with wallets, legal activation, rollout). docs/DEVNET.md is normative for W1–W3 only.

## 1. Fixed decisions

| Topic | Decision |
|---|---|
| Club currency | Integer chips, shown as `$12 345` (uk-UA grouping). Stored as `bigint`. No decimals anywhere |
| Start balance | 0 at sign-up. First `claim_daily_bonus` after approval raises it to the floor |
| Daily bonus | Once per calendar day in `Europe/Kyiv`. If balance < 10 000, set it to exactly 10 000. Otherwise nothing. Day is consumed either way |
| Other Club credits | Game payouts, admin credit, approved request, player reset and seasonal reset. Record every nonzero change in the Club ledger |
| Club joke | «Вивести на ЗСУ» removes Club chips only and shows the Major’s message. It never invokes a wallet or transfers anything. Confirm the joke before debiting |
| Test wallet | **After M6 (W1–W3).** Network: Solana Devnet (set in configuration). One free grant of 10,000 tPAT to the linked test wallet. Zero in play before deposit. Deposit and return to the same verified wallet. Separate buttons, purse, history and receipts. No Club conversion. Off until `wallet_enabled = true` in the intended installation |
| Leaderboard | **Season net result**: Σ(payout − bet) of the player’s Club rounds in the current season. Bonuses, admin credits, approved requests and the joke debit do not count. Approved non-test players, `dense_rank`, balance shown alongside |
| Registration | Email + password, no email confirmation. New account is `pending` until an admin approves |
| Slots | 5 reels × 3 rows, 10 fixed lines, rules `slots-2.0` (§6.2): RTP 92.0%, hit frequency 30%, medium-high volatility. Features: «Бусифікація», «Блекаут», «Ленд-ліз», «Конверти», «Острів» free spins with sticky sabres, «Золотий батон» top symbol. Max win 5 000 × bet, excess shown as «конфісковано на супутник». Math is fixed by the owner, never tuned by agents |
| Збір на супутник | Lobby bar. `take` = season Club GGR (Σ stake − credited payout, non-test rounds) + the magnitude of season joke debits. Every `satellite_goal` (default 1 000 000) «launches» one satellite: counter +1, the bar shows the remainder (`collected`) and restarts. Negative take shows 0% and the Major’s complaint. Read-only, moves no chips |
| Slot bet | Multiple of 10, ≥ 10, ≤ balance. UI steps: 10, 20, 50, 100, 200, 500, 1 000, 2 000, 5 000, plus «Ва-банк» = balance rounded down to a multiple of 10 |
| Roulette | European, single zero, standard inside and outside bets. Each bet ≥ 10, max 50 bets per spin, total ≤ balance |
| Rate limit | One game action per user per 1 000 ms, enforced in the DB |
| Mascots | Taras Donatenko (slots, deposits), Major Busenko (roulette, withdraw, leaderboard, weather, first login). Lobby greeting and daily bonus: random of the two |
| Weather | Lobby widget: player's location (geolocation, fallback Kyiv) vs. the Major's villa in Marbella. Open-Meteo via an Edge Function with a cache |
| Test accounts | Flag `is_test`. Created by admin with one button. Not in leaderboard, stats or seasons. Forced outcomes allowed only for them |
| Seasons | Admin starts a new season: season net results (with balance) snapshot to «Зал слави», only approved non-test Club balances set to the configured floor (default 10 000) |
| Admin config | Cooldown, daily floor, min bet, deposit limits, roulette max bets and terms version editable in the admin panel, with validation |
| Legal | Texts v1.3 cover Club and, once enabled, the test wallet. Wallet notice version 1.0 is separate. `/terms`, `/privacy`, `/satire` public pages, consent checkboxes, re-acceptance on version change, footer on every page. Contact: email only (placeholder `{{CONTACT_EMAIL}}`) |
| Style | Retro propaganda poster. Black `#0B0B0B`, orange `#FF9000`, cream `#F2E6CF`, gold accents. Fonts: Oswald (headings), Inter (body), self-hosted via `@fontsource` |

---

## 2. Stack *(Contract)*

| Layer | Choice |
|---|---|
| Frontend | Vite + React (current stable) + TypeScript `strict` + Tailwind CSS + React Router + TanStack Query + Framer Motion |
| Validation | `zod` in frontend, Edge Functions (`npm:zod`) and scripts |
| Backend | Supabase: Auth, Postgres with RLS, PostgREST RPC, Edge Functions (Deno, TypeScript) |
| Engine | Pure TypeScript in `supabase/functions/_shared/engine/`, no dependencies, no Node- or Deno-only APIs, relative imports **with `.ts` extensions** so Deno and Vitest can both import it |
| Tests | Vitest (engine + integration). Local development plus hosted checks on the designated isolated QA installation per START_HERE.md |
| Hosting | Vercel Hobby, static build, SPA rewrite |
| Runtime | Node 22 LTS, npm |
| DB changes | Only via SQL migrations in `supabase/migrations/`, applied with Supabase CLI (`npx supabase db push`) |

---

## 3. Architecture

```
Browser (React SPA on Vercel) — holds only the publishable/anon key
 │
 ├── Supabase Auth ............ sign-up / sign-in, user JWT
 │
 ├── PostgREST (RLS) .......... SELECT own rows; player RPCs; admin RPCs
 │      claim_daily_bonus · get_me · get_leaderboard · request_deposit · withdraw · admin_*
 │
 ├── Edge Function `play` ..... POST {game, bet(s), requestId}
 │      1. verify user JWT
 │      2. normalize request · authorize · replay lookup · validate new intent
 │      3. engine: generate outcome with crypto RNG
 │      4. rpc wallet_settle_round (secret key) ─► ONE Postgres transaction:
 │           lock profiles · authorize · check replay · apply limits and funds
 │           debit bet · credit payout · insert round · insert ledger · streaks
 │      5. return saved outcome on replay, otherwise compute events and return balances
 │
 └── Edge Function `weather` .. POST {lat, lon} → Open-Meteo, cached per ~11 km cell
```

**Engine = game server, Postgres = wallet.** This mirrors the industry split between a game engine (RGS) and the wallet/player-account platform. The boundary is the `wallet_settle_round` call.

### 3.1. Security invariants *(Contract — must hold in every milestone)*

1. The browser never decides a balance or payout. All balance changes happen inside `SECURITY DEFINER` functions.
2. RLS applies to **every** public table. Neither players nor admins receive direct table write grants. Use authorized RPCs for writes, including phrase editing (§5.3). Never expose the private schema.
3. `wallet_settle_round` has `EXECUTE` granted **only** to `service_role`. Revoked from `public`, `anon`, `authenticated`.
4. Every balance change holds the relevant profile row FOR UPDATE before touching dependent data, with the acquisition order in §3.2. `CHECK (balance >= 0)` exists as a last line of defence.
5. The role lives only in `profiles.role`. Never read roles from `auth.users.raw_user_meta_data` / `user_metadata` (users can edit it).
6. Helper functions live in schema `private`, which is not exposed by the API. `ALTER DEFAULT PRIVILEGES … REVOKE EXECUTE ON FUNCTIONS FROM public` in both `public` and `private`. Grant `EXECUTE` explicitly per function. Apply revocations to existing overloads and to defaults for the actual function creator. No earlier signature may remain callable with weaker grants. RLS does not authorize a definer RPC.
7. All `SECURITY DEFINER` functions use `SET search_path = ''` and fully qualified names.
8. `ledger` and `game_rounds` are append-only: a trigger raises on UPDATE/DELETE. Permit only controlled deletion under §4.3 and §5.5. Audit attribution for other users is separated from immutable financial data in §4.1.
9. Secret keys never reach the browser and never get a `VITE_` prefix (Vite inlines every `VITE_*` variable into the client bundle). No secrets in git. `.env*.local` is gitignored; `.env.example` lists names only.
10. RNG on the server is `crypto.getRandomValues` with rejection sampling (no modulo bias). `Math.random` is forbidden in engine code paths used by the server.
11. User-generated text (usernames) and phrases are rendered as text. `dangerouslySetInnerHTML` is forbidden.
12. Admin access requires an approved, non-test admin with current terms. This rule applies to RPCs, policies and Edge handlers. Every admin RPC starts with `IF NOT private.is_admin() THEN RAISE EXCEPTION 'forbidden'`, and logs successful changes to `admin_log` within their transaction. Reads do not require audit rows. Never include passwords, wallet proofs, full requests or session values in audit logs.
13. Forced outcomes are honoured **only** when the player's `profiles.is_test = true`, checked server-side in `play`. For anyone else a `force` field is rejected with 403. Forced rounds are stored with `outcome.forced = true`.
14. Every new player action affecting a balance requires an approved player and current terms. Player RPCs use `private.can_play()`. For service-only RPCs use `private.can_play_for(p_user_id uuid)` against the locked target profile. A service credential does not identify the player. Derive the player from the verified JWT. Reconciliation may finish an already signed operation even after suspension. No new player action is allowed then.
15. Accept only exact whole amounts. Player stakes, posted amounts and spendable balances must be JS safe integers. Check the largest possible credited result before drawing and under lock. Use exact wide intermediates and follow §3.2 for non-posted fields. Roll back on arithmetic errors.
16. When promoted to test, a profile with prior real play history could contaminate statistics. Prevent toggling `is_test` on accounts with rounds, wallet associations, active operations or season results. Use fresh QA accounts. Also reject transitions if a ledger entry, a Club receipt or a deposit request exists. Only a player role can be a test profile. Reject ineligible changes with `invalid_input`.

17. Derive identity exclusively from verified authentication. The same current profile, terms and erasure gates apply to direct RPCs, Edge calls and protected row reads. For each admin write recheck the current actor under lock, even on self-actions. If a balance action credits a target, require an approved, current, non-erasing target, except for the explicit seasonal reset population in §5.3. A frozen profile cannot be adjusted. Never trust a client-supplied role, owner, test flag, payout, server clock or season result. For settlement verify both the canonical force request and the outcome marker under the profile lock. Forced outcomes require a Club QA profile at both checks.
18. Before approval, only status, own onboarding data, public resources and consent actions are available to that player. A blocked profile can see its own status and public content. A profile in erasure or a missing profile has no protected access even with a previously issued token. A stale-terms profile can sign out or re-accept but cannot read protected history. Do not reveal a stored receipt or conflict to an unauthorized caller.

---

### 3.2. Shared balance rules *(Contract)*

- The defaults in §1 apply to both builds. The current configuration overrides default limits. Both currencies use **whole visible units**. One displayed unit equals one stored unit. The minimum bet defaults to 10. A slot stake must also be divisible by 10. Each roulette entry is individually checked. Changing the minimum hides invalid preset chips. Always include the configured minimum in each selector, even when absent from its preset list. A Club balance of 9 is still 9 and can be used for the joke. A positive Devnet remainder below minimum can still be returned.
- Never convert a previous tenths-based installation by relabelling amounts. These fixtures target new installations. Changes to real saved data require a separate migration decision.
- **Write order.** Use READ COMMITTED. Season closure first takes FOR NO KEY UPDATE on the expected open season, then locks every participating profile and actor FOR UPDATE in UUID order before computing the snapshot. It never changes the season key. A membership change (approval, block, test flag, erasure freeze) takes FOR SHARE on that season before actor/target profile locks. Every multi-profile writer locks the distinct actor and target profiles in ascending UUID order, including cross-admin credits and self-actions. Determine the target id without locking a dependent row first, then verify its identity again after locking. If a lock wait leaves no matching open row, refresh the lookup. For a close, resolve the actor's prior receipt before reporting a stale expected id. No new season may be opened twice for one predecessor.
- A normal spin or joke debit locks the profile first. It never requests a conflicting season lock. A reference to a season id must remain compatible with the close lock. A writer that wins the profile lock finishes before the close reads totals. A writer that waits sees the successor in a fresh statement. Then lock the purse and dependent operation or request rows as applicable. A config write takes its actor lock before the config row. Read authorization, current version, limits and season together in one fresh post-lock decision snapshot. Do not combine fields from different config revisions. Serialize repeated keys per actor after profile acquisition.
- Capture one decision instant from `clock_timestamp()` after all relevant waits. Use it for cooldown, round, linked ledger entries and the Kyiv date. A close uses one such boundary for the old end, new start and all participating resets. Use the active season id for attribution even when times coincide. Neither the request start nor transaction start determines the Kyiv day. A replay never advances last_action_at. A gap strictly below cooldown is too fast. Equality is allowed.
- Let M = 9,007,199,254,740,991. Check available funds and post-debit balance plus the largest possible gross credit in exact arithmetic. For roulette enumerate all 37 joint payouts, including overlaps. For slots use 5,000 × stake. Reject unsafe posted values before drawing and at settlement. For slots reject a mismatch in raw components, cap, excess, or credited amount. No ledger row has zero amount.
- A capped credit can be safe while its uncapped components are not. Compute non-posted amounts exactly before taking the cap. For non-posted outcome amounts, counters and aggregate integer totals above M in absolute value, use canonical base-10 strings on the wire and exact integer arithmetic in JS. At or below M use ordinary JSON integers. The type `WholeAmount` in §6.2 is this representation. SQL reads such a field with `(outcome->>'field')::numeric`, which accepts both forms. No change to legal stakes, payout rules or RNG draws. The same rule prevents precision loss in analytics and accumulated seasonal results.
- Bonus is the difference to the configured floor, never a second fixed grant. Consume the date even if no credit was needed. After a season reset set the bonus date to the reset's Kyiv day, preventing another top-up after a first loss that day. Snapshot exactly the participants from §5.3, including ties, before changing balances. QA and Devnet are untouched. Ranking uses season net result (owner decision of 12 December); balance resets do not affect it.
- Missing approval, withdrawn access, stale terms and pending erasure block new player actions. A disabled user may view the state screen and public texts. Re-acceptance of current terms must remain possible for eligible authenticated users. Hiding UI never grants or removes authority.

---

## 4. Database *(Contract)*

All tables in schema `public` unless stated. The wallet extension in docs/DEVNET.md places sensitive records in `private`. Use timestamptz. Explicit decision times from §3.2 override the default now() for time-sensitive writes.

### 4.1. Tables

**`profiles`**

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | references `auth.users(id)` on delete cascade |
| `username` | text not null | regex `^[A-Za-z0-9_А-ЩЬЮЯЄІЇҐа-щьюяєіїґ]{3,20}$`; unique index on `lower(username)` |
| `role` | text not null default `'player'` | check in (`player`, `admin`) |
| `status` | text not null default `'pending'` | check in (`pending`, `approved`, `blocked`) |
| `balance` | bigint not null default 0 | check `balance >= 0` |
| `last_bonus_date` | date | Kyiv calendar date of the last bonus claim |
| `last_action_at` | timestamptz | last game round, for rate limiting |
| `lose_streak_slots` | int not null default 0 | |
| `lose_streak_roulette` | int not null default 0 | |
| `total_withdrawn` | numeric (whole) not null default 0 | stats only |
| `is_test` | boolean not null default false | test account |
| `terms_version` | text null | version of the legal documents the user accepted |
| `terms_accepted_at` | timestamptz null | |
| `accepted_terms_date` | date null | publication date of the version accepted, copied from config |
| `age_confirmed_at` | timestamptz null | |
| `erasure_state` | text not null default 'none' | one of `none`, `requested`, `auth_pending`. Only the deletion flow can advance it |
| `erasure_reason` | text null | immutable during a request, cleared with the profile |
| `created_at` | timestamptz | |

**`game_rounds`** (append-only, create seasons first to satisfy the reference)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK default `gen_random_uuid()` | |
| `user_id` | uuid not null → profiles | |
| `game` | text not null | check in (`slots`, `roulette`) |
| `request_id` | uuid not null | unique `(user_id, request_id)` |
| `pocket` | text not null default `'club'` | check in (`club`, `devnet`). Only `club` is accepted until `wallet_enabled` |
| `request_payload` | jsonb not null | normalized game, pocket, stakes and optional force, excluding outcome |
| `rules_version` | text not null | `slots-2.0` or `roulette-1.0`. Immutable; a math change ships under a new value |
| `season_id` | int null → seasons | current season for Club, null for Devnet. Record at the settlement boundary |
| `bet` | bigint not null | check `> 0` |
| `payout` | bigint not null | check `>= 0` |
| `outcome` | jsonb not null | engine outcome object (§6) |
| `created_at` | timestamptz | index `(user_id, created_at desc)`, index `(created_at)`, index `(season_id, user_id)` for season net |

**`ledger`** (append-only)

| Column | Type | Notes |
|---|---|---|
| `id` | bigint identity PK | |
| `user_id` | uuid not null → profiles | index `(user_id, created_at desc)` |
| `type` | text not null | check in (`bet`, `win`, `daily_bonus`, `admin_credit`, `admin_debit`, `deposit`, `withdraw`, `admin_reset`, `season_reset`) |
| `amount` | bigint not null | signed, check `<> 0` |
| `balance_after` | bigint not null | check `>= 0` |
| `round_id` | uuid null → game_rounds | |
| `ref_id` | uuid null | e.g. deposit request id |
| `comment` | text null | non-identifying reason only. Keep identifying free text in erasable private attribution data keyed by ledger id |
| `season_id` | int null → seasons | same as the round for bet/win. Required for the joke debit. Use the successor for season_reset. No timestamp inference |
| `created_by` | uuid null | opaque audit actor reference. Store the identifying admin link separately in private attribution data. Erasure removes the link, leaving historical amounts untouched |
| `created_at` | timestamptz | |

Invariant for each user: `coalesce(sum(ledger.amount),0) = profiles.balance`. The Devnet ledger in docs/DEVNET.md is separate.

**`private.club_receipts`** (M1). `actor_id uuid`, `kind text` (club or game), `request_id uuid`, `action text`, `target_id uuid null`, `intent jsonb`, `result jsonb`, `created_at timestamptz`. Primary key on (actor_id, kind, request_id). Game successes use game_rounds, only final non-execution uses a game marker here. No client grants. Keep the receipt and the successful write in the same transaction. See §5.4.

**`deposit_requests`**

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid not null | partial unique index on `(user_id) where status = 'pending'` |
| `amount` | bigint not null | check between `deposit_min` and `deposit_max` (enforced in RPC) |
| `status` | text not null default `'pending'` | check in (`pending`, `approved`, `rejected`) |
| `comment` | text null | admin comment |
| `reviewed_by` | uuid null | |
| `reviewed_at` | timestamptz null | |
| `created_at` | timestamptz | |

**`mascot_phrases`**

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `source_no` | int unique null | stable seed reference, null on added phrases. An edit never replaces this id |
| `mascot` | text not null | check in (`taras`, `major`) |
| `situation` | text not null | see §8.2 |
| `text` | text not null | length 1–300 |
| `active` | boolean not null default true | |
| `created_at`, `updated_at` | timestamptz | |

Seeded from `seed/mascot_phrases.json` (192 phrases). Generate the seed migration with `scripts/gen-phrases-sql.ts` and commit the generated SQL.

**`admin_log`**: `id bigint identity`, `admin_id uuid null`, `action text`, `target_user uuid null`, `payload jsonb`, `created_at`.

**`game_config`** (single row, `id int primary key check (id = 1)`): `min_bet int default 10`, `daily_floor bigint default 10000`, `cooldown_ms int default 1000`, `deposit_min bigint default 100`, `deposit_max bigint default 100000`, `roulette_max_bets int default 50`, `bonus_tz text default 'Europe/Kyiv'`, `terms_version text default '1.3'`, `terms_date date default '2026-12-12'`, `satellite_goal bigint default 1000000`, `wallet_enabled boolean default false` (controlled by explicit operator SQL only, QA from W1 and friends after W3 sign-off, never in admin patches).

**`seasons`**: `id int identity PK`, `name text not null`, `started_at timestamptz not null default now()`, `ended_at timestamptz null`. Exactly one row has `ended_at is null` (unique index on constant 1 where ended_at is null to enforce at most one, plus transactional creation of its successor). The first migration inserts «Сезон 1».

**`season_results`**: `season_id int → seasons`, `rank int`, `user_id uuid null` (set null when the user is purged), `username text` (replaced with «видалений гравець» on purge), `net numeric` (whole season result, the rank key), `rounds bigint`, `balance bigint` (balance at close). PK `(season_id, user_id)` is not possible after purge, so use `id bigint identity PK` plus index `(season_id, rank)`.

**`weather_cache`**: `cell text PK`, `payload jsonb not null`, `fetched_at timestamptz not null`. Index on `fetched_at`. RLS on, no policies, privileges revoked from `anon` and `authenticated`.

### 4.2. RLS policies

| Table | Player (authenticated) | Admin | anon |
|---|---|---|---|
| `profiles` | SELECT own row for an active, approved profile with current terms. Use get_me for gated onboarding | via RPC | none |
| `game_rounds` | SELECT own rows if approved and terms current | via RPC | none |
| `ledger` | SELECT own display fields if approved and terms current. Exclude actor and private comments | via RPC | none |
| `deposit_requests` | SELECT own display fields if approved and terms current. Exclude reviewer id | via RPC | none |
| `mascot_phrases` | SELECT `active = true` if caller is approved with current terms | SELECT all via admin policy, writes via RPC | none |
| `seasons` | SELECT if approved and terms current | same | none |
| `season_results` | public result fields through get_hall_of_fame only. No direct user_id access | via RPC | none |
| `admin_log`, `game_config`, `weather_cache` | none | via authorized RPC only | none |

Use column grants for display-only projections. RLS restricts rows and cannot by itself exclude individual columns. An admin keeps normal player access to their own records. Cross-player admin access follows the listed RPCs.

### 4.3. Triggers

- `on_auth_user_created` (AFTER INSERT on `auth.users`) → `private.handle_new_user()`: insert `profiles(id, username)` from `raw_user_meta_data->>'username'`. Raise if invalid or taken (the client checks first via `check_username`). If metadata has `terms_version` equal to `game_config.terms_version` and all four JSON booleans `age_confirmed`, `accepted_terms`, `read_privacy`, `acknowledged_satire` are exactly true, set `terms_version`, `accepted_terms_date = game_config.terms_date`, `terms_accepted_at = now()`, `age_confirmed_at = now()`. Otherwise leave them null (the user will be asked to accept in the app).
- `ledger_no_update`, `game_rounds_no_update` always reject UPDATE. Allow DELETE only inside the designated definer purge/reset transaction, for the locked target, using a transaction-local purge flag set only after authorization and reason checks. Missing flags deny deletion.
- `mascot_phrases_touch`: set `updated_at`.

### 4.4. Helper functions (schema `private`, not exposed)

`is_admin() returns boolean` · `is_approved() returns boolean` · `can_play() returns boolean` (calls `can_play_for(auth.uid())`) · `can_play_for(p_user_id uuid) returns boolean` (profile exists, approved, no erasure, version and issue date match config and both acceptance timestamps are present) · `kyiv_today(p_decided_at) returns date` · `apply_ledger(p_user, p_type, p_amount, p_round_id, p_ref_id, p_comment, p_created_by, p_season_id, p_decided_at) returns bigint` (updates balance + inserts ledger; caller must hold the row lock) · `log_admin(p_action, p_target, p_payload)`.

Boolean access helpers always return false for a missing identity or profile. `is_approved()` delegates to can_play for protected reads. `is_admin()` enforces §3.1.12. Use definer rights with fixed empty search paths to avoid recursive profile policies. RLS policies call `private.is_admin()` and `private.is_approved()` as the invoking role, so grant `USAGE ON SCHEMA private` and `EXECUTE` on exactly these two functions to `authenticated`. This is safe because `private` is not in the API's exposed schemas. All other `private` functions stay without grants.

---

## 5. RPC functions *(Contract)*

All `SECURITY DEFINER`, `SET search_path = ''`. Errors are raised as `RAISE EXCEPTION '<code>'` where `<code>` is one of: `forbidden`, `not_approved`, `invalid_input`, `insufficient_funds`, `too_fast`, `not_found`, `already_pending`, `self_action`, `terms_required`, `not_test_account`, `request_conflict`, `erasure_pending`.

"Approved" below means `private.can_play()`: if the status is not `approved` raise `not_approved`; if the terms are not current raise `terms_required`.

### 5.1. Public / player

| Function | Grant | Returns | Behaviour |
|---|---|---|---|
| `check_username(p_username text)` | anon, authenticated | text: `ok` / `invalid` / `taken` | Regex + case-insensitive uniqueness |
| `get_me()` | authenticated | jsonb `{id, username, role, status, is_test, balance, season_net, rank, lose_streak_slots, lose_streak_roulette, terms_ok, terms_version_current, last_bonus_date}` | `rank` and `season_net` are null for non-approved, stale-terms and test users. Return only status and onboarding information during a gate. Use the same ranked population as get_leaderboard |
| `accept_terms(p_version text, p_age_confirmed boolean, p_accepted_terms boolean, p_read_privacy boolean, p_acknowledged_satire boolean)` | authenticated | jsonb `{terms_ok}` | `invalid_input` unless all four flags are true and `p_version` equals the active published `game_config.terms_version` under lock. Check the active config and all four flags at commit eligibility. A blocked, missing or erasing profile cannot accept. An exact repeat preserves the first acceptance timestamp for this version. Sets `terms_version`, `accepted_terms_date = game_config.terms_date`, `terms_accepted_at`, `age_confirmed_at = coalesce(age_confirmed_at, now())` |
| `get_club_receipt(p_request_id uuid, p_kind text default 'club', p_resolve boolean default false)` | authenticated | jsonb `{action, result}` or null | Current approved caller only, actor_id from JWT. Admin results require current admin authorization. Accept only club or game. Default lookup is read-only. Final resolution follows §5.4 |
| `get_hall_of_fame()` | authenticated | jsonb `[{season_id, name, started_at, ended_at, top: [{rank, username, net, balance}]}]` | Approved. Ended seasons, newest first, top 10 rows each, including anonymized rows. Retain the original tie order via snapshot insertion id. Never expose internal identifiers of players |
| `get_public_config()` | anon, authenticated | jsonb `{min_bet, daily_floor, cooldown_ms, deposit_min, deposit_max, roulette_max_bets, terms_version, terms_date}` | anon needs it for the registration form |
| `claim_daily_bonus()` | authenticated | jsonb `{credited, balance}` | Approved only. After locking, derive one date D per §3.2. If `last_bonus_date` is null or < D, if `balance < daily_floor`, credit the difference (`daily_bonus` ledger). For a new day set `last_bonus_date = D` even on zero credit. A same-day repeat never rewrites the date. `credited` = 0 when nothing happened |
| `get_leaderboard(p_limit int default 50)` | authenticated | table `(rank int, username text, net numeric, rounds bigint, balance bigint, is_me boolean)` | Approved caller. All approved non-test users; `net` = Σ(payout − bet) over their `pocket = 'club'` rounds of the current season (0 without rounds). `dense_rank() over (order by net desc)`, assign ranks by net alone. For display within a tie sort by lower(username) ascending under the same database locale, then UTF-8 byte order of username. Persist that order at close. Computed on read, never stored outside `season_results`. Show at most the requested row count |
| `get_satellite()` | authenticated | jsonb `{season_id, take, collected, goal, launches, progress_pct}` | Approved. Use the signed whole-unit calculation below. No mutation |
| `request_deposit(p_amount bigint, p_request_id uuid)` | authenticated | jsonb `{id, amount, status}` | Approved. Amount within config limits. `already_pending` if one exists |
| `withdraw(p_amount bigint, p_request_id uuid)` | authenticated | jsonb `{amount, balance}` | Approved. `1 ≤ amount ≤ balance`. Lock, `withdraw` ledger (negative), `total_withdrawn += amount` |

**Satellite calculation.** In one consistent read take the active season and its configured positive goal. Sum non-test Club stakes minus *credited* gross payouts for that season. Subtract the signed sum of non-test Club withdraw ledger amounts for the same season id. A withdrawal of −300 contributes +300. Aggregate the two sources separately with empty sums zero. Do not add confiscation a second time or include tPAT, QA, bonuses, admin credits or approved funding. Include existing non-test history even if a player is later blocked. Use retained records after erasure.

Return the signed `take`. Set `launches = floor(max(take,0) / goal)`, `collected = max(take,0) mod goal` and `progress_pct = floor(100 × collected / goal)`. `take` is the season total from §1. Only the progress bar uses the remainder (`collected`). Only a negative take selects the complaint. This is a read-time counter, so it can fall as players win. Compare launches only within the same season and goal. On first read or changed season/goal reset the comparison without an announcement. One increase between polls gives one bubble with the new count. The negative message appears once per lobby session on the first negative observation.

### 5.2. Game settlement (server only, Club from M2)

`wallet_settle_round(p_user_id uuid, p_game text, p_request_id uuid, p_bet bigint, p_payout bigint, p_outcome jsonb, p_request_payload jsonb, p_replay_only boolean default false) returns jsonb`

Grant: **`service_role` only.**

The following sequence runs in one transaction.

1. Follow §3.2. For ordinary play lock the target profile with `SELECT … FOR UPDATE` before checking replay or balance. On a replay make the final decision under this lock. Missing profile → `not_found`. Check approved status and current terms. Serialize concurrent calls on this row.
2. Look up `(p_user_id, p_request_id)`. Compare the incoming canonical intent, never a stored payload substituted for it. Different canonical intent → `request_conflict`. Identical intent → return the stored round id and outcome, `replayed: true`, `balance_before: null`, current pocket balance and current streak without mutation. On a miss with `p_replay_only = true` raise `not_found` with no mutation. On a new round reject a forced outcome on a non-test account with `not_test_account`. Before treating any miss as a new round check the terminal marker of §5.4 under the same lock. A unique key guards concurrent attempts.
3. For a new intent validate pocket, game and force eligibility, normalize and sum stakes again against live limits. Verify game, stake, outcome payout and forced marker agree with service arguments. In M2 allow roulette only. Apply the cooldown and funds checks in §3.2. Return `too_fast` for a shorter interval. For a new slots round require slots-2.0 and the cap identities in §6.2. For roulette require roulette-1.0 and recompute the gross payout from the declared number and canonical entries. On either game verify the award matches the outcome and settlement arguments.
4. If `p_bet <= 0`, `p_payout < 0`, or for slots `p_payout > 5000 × p_bet` → `invalid_input`. If `p_bet > balance` → `insufficient_funds`.
5. Insert one round with the normalized request, rules version, decision timestamp and selected pocket. The Club ledger gets bet (−p_bet) and, only for a positive payout, win (+p_payout). From W2 a Devnet round writes only the Devnet ledger. Never write a second row for a feature, envelope, free spin or confiscation.
6. Streak for that game: if `p_payout < p_bet` then `+1`, else reset to 0.
7. Set `last_action_at` to the post-lock decision time.
8. Both paths return `{replayed, round_id, pocket, outcome, balance_before, balance_after, lose_streak}`. Read the winning committed result for an identical concurrent submission. The losing candidate never appears in either response. For replay use null before, current balance after and current streak for this game in this pocket.

### 5.3. Admin (authenticated + `private.is_admin()`)

| Function | Returns | Notes |
|---|---|---|
| `admin_list_users(p_status text default null)` | table `(id, username, role, status, is_test, balance, created_at, last_action_at, erasure_state)` | |
| `admin_set_status(p_user uuid, p_status text)` | void | `self_action` if `p_user = auth.uid()` (the admin must not lock himself out) |
| `admin_set_test(p_user uuid, p_is_test boolean)` | void | Mark or unmark a test account subject to §3.1.16. `self_action` on own account |
| `admin_adjust_balance(p_user uuid, p_amount bigint, p_comment text, p_request_id uuid)` | jsonb `{balance}` | `p_amount ≠ 0`, comment required, cannot go below 0. Allowed on own account, logged with `self: true`. Ledger `admin_credit` / `admin_debit` with `created_by` |
| `admin_reset_player(p_user uuid, p_request_id uuid, p_clear_history boolean default false)` | jsonb `{balance}` | Balance set to `daily_floor` via one `admin_reset` ledger entry (skipped if already equal), both Club streaks 0, `last_bonus_date` set to the current Kyiv date. With `p_clear_history = true` (test accounts only, else `not_test_account`): under `app.purge` delete the user's `ledger`, then `game_rounds` and `deposit_requests`, set balance 0, then credit the floor with `admin_reset`. Ledger stays reconciled |
| `admin_purge_user(p_user uuid, p_reason text)` | jsonb `{state}` | `p_reason` in (`test_cleanup`, `erasure_request`). `test_cleanup` requires a test account. `self_action` on own account. Pause new actions for this profile, resolve outstanding wallet operations, then remove the private wallet data as specified in docs/DEVNET.md. Under `app.purge` delete ledger entries before referenced rounds, then delete deposit requests. In `season_results` set `user_id = null`, `username = 'видалений гравець'`. Follow §5.5 including anonymous audit and the separate Auth deletion. If deferred, persist the state and return normally. The handler checks the state before continuing |
| `admin_new_season(p_name text, p_expected_season_id int, p_request_id uuid)` | jsonb `{closed_season_id, new_season_id, players_reset}` | After replay resolution check the expected current season id under lock, otherwise `request_conflict`. Lock the full eligible set before snapshotting, including eligible admins exactly once. Close the current season, snapshot **all** approved non-test players into `season_results` with `dense_rank` by season net (net, rounds and balance stored), then for each of them: balance to `daily_floor` via `season_reset` ledger (skipped if equal), Club streaks 0, bonus consumed for the Kyiv day of reset. Open a new season named `p_name`. Test accounts untouched |
| `admin_get_config()` | jsonb, all `game_config` columns | |
| `admin_update_config(p_patch jsonb)` | jsonb, new config | Whitelisted keys and ranges: `min_bet` multiple of 10 in 10–1 000; `daily_floor` 1 000–1 000 000; `cooldown_ms` 0–10 000; `deposit_min` ≥ 100, `deposit_max` ≤ 10 000 000, min ≤ max; `roulette_max_bets` 1–100; `satellite_goal` 10 000–100 000 000; `terms_version` non-empty text, `terms_date` date. Update version and issue date together for changed documents. Never reuse a version for different text. Require correctly typed values and validate the entire resulting row. A missing key is unchanged. Explicit null is invalid. Unknown or inconsistent patch → `invalid_input`. Log before/after |
| `admin_list_deposits(p_status text default 'pending')` | table `(id, user_id, username, amount, status, comment, created_at, reviewed_at)` | |
| `admin_review_deposit(p_id uuid, p_approve boolean, p_request_id uuid, p_comment text default null)` | jsonb `{status, balance}` | Resolve receipt first. Lock the pending row after actor and target. Only approval needs the target to be eligible for credit. A rejection adds no ledger entry. A second independent decision returns `request_conflict`. Own request allowed, logged with `self: true`. Approve → ledger `deposit` with `ref_id` |
| `admin_ledger(p_user uuid default null, p_limit int default 100, p_before timestamptz default null, p_before_id bigint default null)` | table of ledger rows + username | Both cursor values or neither. Strictly earlier than (created_at, id) ordered by both descending. Serialize identity and cursor id as exact decimal strings |
| `admin_stats(p_from timestamptz, p_to timestamptz)` | jsonb, see §10 | Non-test Club users only |
| `admin_save_phrase(p_id uuid, p_mascot text, p_situation text, p_text text, p_active boolean)` | jsonb `{id, updated_at}` | M5. Upsert by stable id, allow only seeded pairs and placeholders, validate 1–300 characters. Log the change |
| `admin_reconcile()` | table `(user_id, username, balance, ledger_sum, diff)` | Rows with `diff <> 0` only |

---

### 5.4. Club receipts and recovery *(Contract)*

Covered calls are request_deposit, withdraw, admin_adjust_balance, admin_review_deposit, admin_reset_player and admin_new_season. The game has its own receipt in game_rounds. Assign one UUID when the user confirms, before dispatch. A double tap while submitting reuses the same command or is ignored. A distinct confirmation is a distinct action even when the amount is identical. A UI cannot assign two ids to the same confirmation. Scope receipts by authenticated actor, compare action, target and all normalized arguments except the UUID, including explicit defaults. Serialize matching keys on the actor. Compare complete intent before rechecking mutable limits, pending status or expected season. After resolving an identical retry do not reapply the action. An exact retry returns the original successful RPC result with no further mutation or audit entry. Different intent with that key returns `request_conflict`. Do not cache failed attempts as successes. Always check current caller authorization first. Read the live balance after a receipt instead of treating a historic result as current. Do not reapply the action if the refresh fails.

For deposit review and season changes, two independent submissions with distinct keys still compete on the pending row or expected season id. At most one succeeds. Club receipts are private. Remove identifying records with the affected account in the erasure flow. A QA history clear resets a test fixture only. Quiesce and sign out QA sessions before clearing test history. Reopen a clean session before a new trial. Use fresh action IDs for the next fixture. Clearing test history must not leave a usable old receipt that could reissue a cleared request. Before deleting the history, invalidate its keys under lock, including old game keys. On reuse return request_conflict without a write. Preserve the reset command’s own receipt for retries. Resolve or invalidate pending UI state before a QA reset.

**Lost response after reload.** The original command has one of two key spaces, `club` for §5.4 effects and `game` for §5.2. A normal lookup returns a receipt or null, without mutation. For a game match return action game and the §5.2 replay result to its owner. For Club receipts return the original action and result. A normal read miss remains inconclusive. With `p_resolve = true` the actor profile lock used by every writer serializes final lookup with settlement. Return an existing receipt first. If there is still no commit, record a terminal `not_applied` marker for this actor, kind and id before releasing the lock. Use action not_applied with empty intent, no target and result {"status":"not_applied"}. It is a no-effect resolution, never a successful transaction. Rechecking returns the same marker. Every matching writer checks this marker under the same lock before any new effect and returns request_conflict on a late arrival. A client seeing that conflict for its original action reads the terminal status before offering another confirmation. Never create a marker from a timeout, an unauthorized request or an ordinary read. A different authenticated actor cannot resolve this user's intent. This procedure has no effect on blockchain operations, which use DEVNET §4. Never mint or refund on an absent lookup.

### 5.5. Account deletion *(Contract from M5)*

1. An authorized request checks the reason and self-action rule in §5.3, freezes the target as blocked with state `requested` under lock and records the request once. Commit that state, even when settlement still needs investigation. Keep the account ineligible for reactivation, new play, credits, season membership, admin privileges and further changes outside this flow.
2. Before W1 no wallet checks exist. From W1, settle or safely cancel outstanding token work per DEVNET §4. An unresolved operation returns pending without deleting evidence. Repeat the procedure after resolution. No unconfirmed operation may trigger a second issue or an assumed refund.
3. Under lock, purge dependent rows in the order in §5.3, with Devnet ledger rows before any referenced round. Remove receipts where the user was actor or target. Delete private attribution links involving this user including on other accounts. Redact identifying admin and reviewer references in deposits, logs, comments and payloads, anonymize season records and retain only anonymous deletion audit data. Zero the frozen profile, clear personal display data using a unique valid temporary username and persist `auth_pending` before invoking Auth. Keep the reconciliation invariant even between calls.
4. The authorized Edge handler deletes the Auth account last. On failure retain the block and permit an admin retry from `auth_pending` with no second purge. Confirm absence in both stores before reporting success. Repeated completion on an already missing target must recheck the admin actor and both stores without issuing any new write. A retry with a different reason cannot change the frozen request. Store the accepted reason with the erasure state until deletion. Restrict all actions throughout the process. Track unresolved requests against the notice in the privacy text.

---

## 6. Engine *(Contract)*

Location: `supabase/functions/_shared/engine/`. Pure functions. All money values are integers.

### 6.1. RNG

```ts
export interface Rng {
  /** Uniform integer in [0, maxExclusive). maxExclusive is an integer in [1, 2^32]. */
  int(maxExclusive: number): number;
}
export function cryptoRng(): Rng;          // crypto.getRandomValues (Uint32), rejection sampling below
export function seededRng(seed: number): Rng; // mulberry32 below. Tests, fixtures and simulation only
```

Both implementations share one `int` algorithm over a source of uniform `uint32` values: `limit = Math.floor(2 ** 32 / n) * n`; draw `u`; if `u >= limit` draw again; return `u % n`. The seeded source is exactly:

```ts
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}
// seed 42 → 2581720956, 1925393290, 3661312704, 2876485805, 750819978
```

The **order and count of `rng.int` calls in §6.2 are part of the contract.** With the same seed both builds must produce identical rounds.

### 6.2. Slots · rules version `slots-2.0`

The complete math lives in **[docs/acceptance/slots-2.0-config.json](docs/acceptance/slots-2.0-config.json)**: symbols, paytable, lines, base strips, free-spin strips, feature tables, reference checksums. Load the JSON as data, preserving symbols, indices, order, weights and all values exactly. Reference metadata does not drive the draw. **Strips are not tuned by agents.** Strip checksum: SHA-256 of `JSON.stringify({b: baseStrips, f: freeSpinStrips})` = `23b16480a7ad947090b2f6726343ce42eca55c2a20ccdcf262a56e5e189d8822`. Any math change gets a new `rules_version` and a new owner decision.

**Symbols** (12): `sabre` (wild), `eagle` (scatter → «Острів»), `envelope` (scatter → «Конверти»), `loaf` («Золотий батон», top symbol), `trident`, `mace`, `patriot`, `liberty`, `A`, `K`, `Q`, `J`.

**Paytable** (× line bet, for 3 / 4 / 5 of a kind). Use the following fixed values.

| Symbol | 3 | 4 | 5 |
|---|---|---|---|
| loaf | 60 | 300 | 1 500 |
| sabre (wild-only line) | 40 | 200 | 1 000 |
| trident | 20 | 100 | 400 |
| mace | 16 | 60 | 300 |
| patriot | 12 | 40 | 200 |
| liberty | 8 | 32 | 160 |
| A | 8 | 20 | 60 |
| K | 8 | 20 | 48 |
| Q | 4 | 16 | 40 |
| J | 4 | 12 | 32 |

**Lines** (row index per reel, 0 = top, 1 = middle, 2 = bottom):

| # | Rows | # | Rows |
|---|---|---|---|
| 1 | 1,1,1,1,1 | 6 | 0,0,1,2,2 |
| 2 | 0,0,0,0,0 | 7 | 2,2,1,0,0 |
| 3 | 2,2,2,2,2 | 8 | 1,0,0,0,1 |
| 4 | 0,1,2,1,0 | 9 | 1,2,2,2,1 |
| 5 | 2,1,0,1,2 | 10 | 1,0,1,2,1 |

**Line evaluation** (`evaluateGrid`). Left to right from reel 1. `eagle` and `envelope` break a line. `sabre` substitutes every other symbol including `loaf`. Candidate A: the run of pure `sabre` from reel 1, paid as `sabre`. Candidate B: the first non-wild symbol on the line (none if it is a scatter) and the run of that symbol or `sabre` from reel 1. Pay the higher of A and B (minimum run 3). One win per line. Equal positive pay records A. Line wins sorted by line number. A cell is **winning** if it lies inside the paid run of a paid line.

**Round algorithm.** `lineBet = bet / 10`; `bet` is a positive multiple of 10. All strips have length 36. `window(strip, stop)` = `strip[stop], strip[stop+1], strip[stop+2]` with wrap-around. Exact draw order:

| Step | Draws | Rule |
|---|---|---|
| 1. Spin | `int(36)` × 5, reels 1→5 | Base window from base strips |
| 2. «Бусифікація» | `int(60)`; if 0 then `int(3)` | Use the one already drawn value r for zero-based index 1 + r (reels 2–4). Record a trigger even if no card changes. Every `A/K/Q/J` in its window becomes `sabre`. Scatters and premiums stay |
| 3. Evaluate | — | `evaluateGrid`, record winning cells |
| 4. «Блекаут» | only if step 3 win > 0: `int(18)`; if 0 then `int(36)` × 5 | Hold exactly the union of paid runs, even for overlapping wins. Redraw all five stops from base strips. Keep held cells and replace all others at the same coordinates. Replace the earlier evaluation with the new one. Do not add both. No second Bus or Blackout |
| 5. «Ленд-ліз» | only if final base line win > 0: `int(21)`; if 0 then `int(100)` | `< 60` → ×2, `< 90` → ×3, else ×5, applied to the base line win |
| 6. Scatters | — | Count `eagle` and `envelope` on the **final** base grid |
| 7. «Конверти» | only if envelopes ≥ 3: `int(100)` | Cumulative weights 3/30/25/20/13/7/2 → prize ×1/×2/×3/×5/×10/×20/×50 **of bet**. ×1 is the «Майор забрав собі» consolation |
| 8. «Острів» free spins | only if eagles ≥ 3: per spin `int(36)` × 5 on free-spin strips | 3 / 4 / 5 eagles → 8 / 12 / 20 spins. Start with an empty sticky mask independent of the base. Even on a fully held reel draw a stop. Record the visible grid and updated sticky mask for each spin. Sticky sabres: a `sabre` that lands in a free spin stays in that cell until the bonus ends. Line wins ×2. No Bus, Blackout, Ленд-ліз, Конверти or retrigger inside free spins |
| 9. Cap | — | `raw = base + envelopes + freeSpins`. `totalPayout = min(raw, 5 000 × bet)`. `confiscated = raw − totalPayout` |

Strips keep copies of each scatter at least 3 positions apart including the wrap, so a reel window holds at most one `eagle` and at most one `envelope`. The free-spin strips equal the base strips with all but one `sabre` per reel replaced by `J`.

**Outcome accounting.** `base.win` is the last base grid evaluation before the multiplier. `baseWin` is that amount after the one applicable multiplier. `scatterCount` counts eagles only. Derive both bonuses independently from the final base window. If both occur, draw the envelope first, then resolve the entire Island. A ×1 envelope adds exactly one stake to any other earnings. It does not fix the total payout at one stake. Count component amounts before the cap. Absent components contribute zero. `rawTotal = baseWin + envelopes.amount + freeSpins.win`. Only `totalPayout = min(rawTotal, 5000 × bet)` is posted, used for net result, loss streak and GGR. `confiscated = rawTotal − totalPayout` must equal zero at equality. Reject inconsistent service arguments without a partial write.

Use the default evaluation multiplier 1 for base grids and 2 for free windows. The free multiplier is applied once to each paid line. Evaluate wild substitutions before the tie break. The three cumulative Lend-Lease intervals end at 60, 90 and 100. The seven envelope intervals end at 3, 33, 58, 78, 91, 98 and 100. Include each lower bound and exclude its upper bound. The upper bound 100 never occurs. Do not draw on a skipped branch.

**Envelope pick is cosmetic.** The server resolves the prize in step 7. The player taps one of three envelopes, it opens with the server prize. The other two open as «Розписка: забрав Майор». Never show fake alternative prizes.

**Reference results** (1 billion rounds each, seeds 42 and 2026): RTP 92.01% / 92.02%, hit 30.0%, profit (payout > bet) 18.1%, free spins 1 in 197, envelopes 1 in 125, Bus 1 in 60, Blackout 1 in 62, Ленд-ліз 1 in 73, ≥ 10× 1 in 82, ≥ 50× 1 in 829, cap hit about 1 in 100 million. Before the cap, base rounds contribute 70.7 percentage points and envelopes 4.9 in both runs. Free spins contribute 16.4 and 16.5 percentage points respectively. Use unrounded components and subtract the excess before computing final RTP. Sample standard deviations of credited return divided by bet are 6.650669 and 6.668399 for the two runs respectively. These are reproducibility runs. The 32-bit source cycles after 2³² words, so the two runs do not establish two independent billion-round samples. An independent check with a 64-bit generator (xoshiro256**, five runs of 10⁹ rounds) gives 91.996% with a 95% margin of ±0.018 pp, so the true RTP is 92.0%. See [recalculation](docs/ACCEPTANCE.md#recalculation) for exact counts.

**Exact cross-build check.** `seededRng(42)`, bet 100, cumulative `totalPayout`: 1 000 rounds → 77 080; 10 000 → 851 320; 100 000 → 9 180 240; 1 000 000 → 91 667 700; 10 000 000 → 914 738 000; 100 000 000 → 9 195 808 820 (RTP 91.96%). Seed 2026, 1 000 000 rounds → 91 195 340. First 20 rounds and the first occurrence of each feature: [slots-trace-seed42.json](docs/acceptance/slots-trace-seed42.json).

```ts
export type SlotSymbol =
  | 'sabre' | 'eagle' | 'envelope' | 'loaf' | 'trident' | 'mace' | 'patriot' | 'liberty' | 'A' | 'K' | 'Q' | 'J';
export type Grid = SlotSymbol[][];            // grid[reel][row], 5×3
/** Exact whole amount (§3.2): JSON number when |v| ≤ 9 007 199 254 740 991, otherwise a canonical base-10 string (optional leading minus, no leading zeros, no exponent). */
export type WholeAmount = number | string;
export type Mask = boolean[][];               // same shape

export interface LineWin {
  line: number; symbol: SlotSymbol; count: 3 | 4 | 5;
  multiplier: number;      // paytable value (×2 already applied in free spins)
  amount: WholeAmount;     // lineBet × multiplier
}
export interface GridEvaluation { lineWins: LineWin[]; win: WholeAmount; winningCells: Mask; scatterCount: number; envelopeCount: number }

export interface SlotRoundOutcome {
  rulesVersion: 'slots-2.0';
  bet: number; lineBet: number;
  stops: number[];
  initialGrid: Grid;                                  // before Bus
  bus: { reel: 1 | 2 | 3 } | null;                   // zero-based reel index, i.e. reels 2–4
  blackout: { before: GridEvaluation; respinStops: number[]; held: Mask } | null;
  base: GridEvaluation & { grid: Grid };              // final base grid
  lendLease: { multiplier: 2 | 3 | 5; before: WholeAmount; after: WholeAmount } | null;
  baseWin: WholeAmount;                               // after Ленд-ліз
  envelopes: { count: number; betMultiplier: number; amount: WholeAmount } | null;
  freeSpins: { awarded: 8 | 12 | 20; spins: Array<{ stops: number[]; grid: Grid; sticky: Mask; evaluation: GridEvaluation }>; win: WholeAmount } | null;
  rawTotal: WholeAmount;
  confiscated: WholeAmount;                           // 0 unless capped
  totalPayout: number;                                // always ≤ 5 000 × bet and a safe integer (§3.2)
  forced?: boolean;
}

export function evaluateGrid(grid: Grid, lineBet: number, multiplier?: 1 | 2): GridEvaluation;
export function applyBus(grid: Grid, reel: 1 | 2 | 3): Grid;
export function applyBlackout(grid: Grid, held: Mask, respinWindow: Grid): Grid;
export function applySticky(window: Grid, sticky: Mask): { grid: Grid; sticky: Mask };
export function validateSlotBet(bet: unknown): { ok: true; bet: number } | { ok: false; error: string };
export function playSlots(bet: number, rng: Rng): SlotRoundOutcome;
```

Compute every amount in `bigint` inside the engine and convert to `WholeAmount` only when building the outcome. `bet`, `lineBet` and `totalPayout` are always safe integers. At the reference stake of 100 every amount is a number; acceptance case A32 fixes the wide form. The helper functions are the units exercised by [slots.json](docs/acceptance/slots.json) S01–S15. `playSlots` must call them, not a second copy of the logic.

### 6.3. Roulette

- Numbers 0–36, `rng.int(37)`.
- Red: 1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36. Others except 0 are black.
- Table: column 1 = `n % 3 == 1`, column 2 = `n % 3 == 2`, column 3 = `n % 3 == 0` (n > 0). Dozens 1–12, 13–24, 25–36. Zero loses every outside bet.
- Payout includes the stake: a winning bet returns `amount × (odds + 1)`.

| Type | Shape | Odds |
|---|---|---|
| `straight` | `numbers: [n]`, 0–36 | 35 |
| `split` | `numbers: [a, b]`: \|a−b\| = 3 (both ≥ 1); or \|a−b\| = 1 and `min(a,b) % 3 != 0`; or 0 with 1, 2 or 3 | 17 |
| `street` | `numbers: [n, n+1, n+2]`, `n % 3 == 1`, n ≤ 34 | 11 |
| `corner` | `numbers: [n, n+1, n+3, n+4]`, `n % 3 != 0`, n ≤ 32 | 8 |
| `line` | `numbers: [n … n+5]`, `n % 3 == 1`, n ≤ 31 | 5 |
| `dozen` | `index: 1 \| 2 \| 3` | 2 |
| `column` | `index: 1 \| 2 \| 3` | 2 |
| `red`, `black`, `even`, `odd`, `low` (1–18), `high` (19–36) | — | 1 |

The only valid types and shapes are listed above. All inside numbers must be distinct integers in 0–36. Only straight or an explicit split with 1, 2 or 3 can include zero. Reject unknown fields, empty lists and numeric strings. Sort numbers ascending within each entry before shape validation. Amounts are integers ≥ `min_bet`. At most `roulette_max_bets` entries. Duplicate bets remain separate entries, count toward the limit and contribute to the sum. Entry order is part of the intent. Return a gross payout of zero for each losing entry.

```ts
export type RouletteBet =
  | { type: 'straight' | 'split' | 'street' | 'corner' | 'line'; numbers: number[]; amount: number }
  | { type: 'dozen' | 'column'; index: 1 | 2 | 3; amount: number }
  | { type: 'red' | 'black' | 'even' | 'odd' | 'low' | 'high'; amount: number };

export interface RouletteOutcome {
  number: number;
  color: 'green' | 'red' | 'black';
  forced?: boolean;
  bets: Array<RouletteBet & { won: boolean; payout: number }>;
  totalBet: number;
  totalPayout: number;
}

export function validateRouletteBets(
  bets: unknown, opts: { minBet: number; maxBets: number },
): { ok: true; bets: RouletteBet[]; totalBet: number } | { ok: false; error: string };
export function playRoulette(bets: RouletteBet[], rng: Rng): RouletteOutcome;
```

European wheel order (for animation): 0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26.

### 6.4. Mascot events

```ts
export type SlotEvent =
  | 'confiscated' | 'mega_win' | 'big_win' | 'freespins_start' | 'envelopes' | 'golden_loaf'
  | 'lend_lease' | 'blackout' | 'bus' | 'zero_balance' | 'lose_streak' | 'max_bet';
export type RouletteEvent = 'big_win' | 'zero' | 'zero_balance' | 'lose_streak' | 'max_bet';
export function slotEvents(o: SlotRoundOutcome, ctx: { balanceBefore: number; balanceAfter: number; loseStreak: number }): SlotEvent[];
export function rouletteEvents(o: RouletteOutcome, ctx: { balanceBefore: number; balanceAfter: number; loseStreak: number }): RouletteEvent[];
```

Rules: `confiscated` if `confiscated > 0`. `mega_win` payout ≥ 50 × bet. `big_win` payout ≥ 10 × bet and not mega. `freespins_start` if free spins were awarded. `envelopes` if the pick was awarded. `golden_loaf` if any base or free-spin line pays `loaf` with count ≥ 4. `lend_lease`, `blackout`, `bus` if that feature fired. `zero_balance` if `balanceAfter == 0`. `lose_streak` if `loseStreak > 0 && loseStreak % N == 0`, with **N = 10 for slots and 5 for roulette** (a slot round pays less than the stake about 82% of the time: N = 5 would fire every ~9.5 rounds, N = 10 every ~35). `max_bet` if bet = `floor(balanceBefore / 10) × 10` (slots) or total bet = `balanceBefore` (roulette). `zero` if the result number is 0.

Return events in this **priority order**. Slots: confiscated, mega_win, big_win, freespins_start, envelopes, golden_loaf, lend_lease, blackout, bus, zero_balance, lose_streak, max_bet. Roulette: big_win, zero, zero_balance, lose_streak, max_bet. The server returns all triggered events in this order. The client selects at most one primary game bubble. During the 20 seconds from the last bubble's display start remove low-priority events first, then choose the highest remaining event. The exempt set is confined to `confiscated`, `mega_win`, `big_win`, `freespins_start` and `zero_balance`. Exemption bypasses cooldown. Priority among eligible events stays unchanged. At exactly 20 seconds all events are eligible again. Never suppress feature animation because of bubble cooldown. The free-spin end message is a separate client event selected once from the free-spin subtotal. Never repeat game bubbles on recovery. A server `envelopes` event maps to the Major's `envelopes_major` pool for ×1 and `envelopes` otherwise.

### 6.5. Forced outcomes (test accounts only)

```ts
export type SlotForce = 'mega_win' | 'big_win' | 'freespins' | 'envelopes' | 'bus' | 'blackout' | 'lend_lease' | 'loss';
export type RouletteForce = 'zero' | 'win' | 'loss' | { number: number };

export function forceSlots(force: SlotForce, bet: number, rng: Rng, maxTries?: number): SlotRoundOutcome;
export function forceRoulette(force: RouletteForce, bets: RouletteBet[], rng: Rng): RouletteOutcome;
```

- `forceSlots` calls the real `playSlots` in a loop until the predicate holds (`mega_win`: payout ≥ 50 × bet; `big_win`: 10 × bet ≤ payout < 50 × bet; `freespins`, `envelopes`, `bus`, `blackout`, `lend_lease`: that feature fired; `loss`: payout = 0). Default offline `maxTries` 500 000; hosted `play` uses 20 000 (mega_win, the rarest, has estimated exhaustion probability about 3.3 × 10⁻¹¹ under independent draws at the observed frequency). Exhaustion returns `force_failed` with no settlement. Never silently substitute a different result. No special code paths inside the game math. The cap cannot be forced.
- `forceRoulette` picks the result number: `zero` → 0; `{number}` → that number; `win` → a uniformly random number for which `totalPayout > 0`; `loss` → a uniformly random number with `totalPayout = 0`. If none exists, throw `force_failed`. Then evaluates bets with the normal evaluator.
- The returned outcome gets `forced: true`. Roulette force number must be an integer from 0 through 36. A positive return includes break-even or partially losing mixed bets, so the QA control reads «Є виплата» for win and «Без виплати» for loss.

---

## 7. Edge Functions *(Contract)*

Shared helpers in `supabase/functions/_shared/http.ts`: CORS from secret `ALLOWED_ORIGINS` (comma-separated, echo the matching `Origin`), JSON responses, `getUser(req)`.

Server key: use `SUPABASE_SERVICE_ROLE_KEY` if present, otherwise `JSON.parse(SUPABASE_SECRET_KEYS).default`. Keep `verify_jwt = true` for player and admin endpoints. Require a verified user identity from the Authorization bearer token in the handler. A project API key alone is insufficient. Only the internal W1 worker uses the separate policy in DEVNET §7.1.

### 7.1. `play`

`POST /functions/v1/play`

Request:

```json
{ "game": "slots", "bet": 100, "requestId": "uuid" }
{ "game": "roulette", "bets": [ { "type": "red", "amount": 50 } ], "requestId": "uuid" }
{ "game": "slots", "bet": 100, "requestId": "uuid", "force": "mega_win" }
```

`pocket` is optional, default `club`. While `wallet_enabled = false`, any other value → `400 {"error":"invalid_request"}`. `force` is optional: `SlotForce` for slots, `RouletteForce` for roulette. Before generating anything, `play` reads `profiles.is_test` with the secret key. If `force` is present and the user is not a test account → `403 {"error":"force_not_allowed"}`.

Response `200`:

```json
{
  "roundId": "uuid",
  "game": "slots",
  "outcome": { "...": "SlotRoundOutcome | RouletteOutcome" },
  "balanceBefore": 12000,
  "balance": 11900,
  "loseStreak": 1,
  "events": [],
  "replayed": false
}
```

Errors: `400 {"error":"invalid_request"}` (schema or bet validation), `401 {"error":"unauthorized"}`, `403 {"error":"not_approved" | "terms_required" | "force_not_allowed"}`, `422 {"error":"force_failed"}`, `409 {"error":"insufficient_funds" | "request_conflict"}`, `429 {"error":"too_fast"}`, `500 {"error":"internal"}`. Never return stack traces. Log a sanitized operation reference and error class. Omit request bodies, tokens and personal data.

Verify auth, status, terms and force eligibility. Validate structure and normalize intent. For an existing request use the locked replay path in §5.2 before checking mutable limits. On a preflight hit use p_replay_only with the incoming canonical request and the stored settlement values. Keep the incoming game, pocket, stakes and force unchanged for comparison. Neither a second draw nor a new client-supplied outcome is a replay source. If the prior record has disappeared during a QA reset, abort instead of inserting a new row. Recheck authorization for all reads.

For a new request check current limits, §3.2 numeric bounds, cooldown and funds before drawing, generate the outcome via `cryptoRng()` (hosted `forceSlots` uses `maxTries` 20 000), check `totalPayout ≤ 5000 × bet` and `rulesVersion` for slots, then call the service-only settlement RPC with canonical request and outcome. The RPC rechecks under lock, including current limits for a new round. Compute events only for a newly settled result. Map a vanished QA replay to 409 request_conflict. A replay always returns the stored outcome and current pocket balance, `balanceBefore: null`, events `[]`.

Validate the selected game and pocket against the normalized intent. Preserve the order of roulette bets, sort numbers within each bet, and make the default pocket explicit before comparing JSON. Never use a fresh draw for a replay response. A valid identical request that arrives after an optimistic miss must still see an intervening commit. Recheck the receipt before any mutable rejection due to limits, funds, cooldown or a failed QA draw. An uncommitted candidate never overwrites an existing result.

Validate exactly one game-specific shape, one UUID and the supported pocket. Reject unknown fields. Compare the authenticated player's intent after normalization. On a new request evaluate eligibility before force, static validation before mutable limits, then cooldown and funds. Use the same error mapping before and during settlement. Map invalid_input to 400 invalid_request, not_test_account to 403 force_not_allowed and erasure or missing profile to 403 not_approved. At W2 include pocket in every successful play response. A disabled Devnet pocket rejects new play, but an already settled result remains available via authorized history.

**Recovery boundary.** A confirmed action is a single attempt with one id. Concurrent same-id calls that both reach settlement serialize. After reload, if no result is visible, a missing read is not a decision. For a game or Club write, use the owner-scoped receipt check with explicit final resolution as described in §5.4. Never replay a pending stake into a new season solely because a page reloaded.

### 7.2. `weather`

`POST /functions/v1/weather`, body `{ "lat": number, "lon": number }` → `200 { "here": Weather, "villa": Weather }` where `Weather = { temperature: number, code: number, time: string, cached?: boolean, stale?: boolean }`. Errors: 400 / 401 / 403 / 405 / `502 {"error":"weather_unavailable"}`.

The [weather guide](docs/weather-lesson.ru.md) (English; the historical file name is kept) is normative for weather behavior, cache, budget and mascot selection. On conflict this section wins. Require approved users only, coordinates rounded to 0.1° cells, TTL 30 min, stale fallback on API failure or HTTP 429, budget 300 fresh cells per hour. Villa: Marbella `36.51, -4.88`. Open-Meteo `current=temperature_2m,weather_code&timezone=auto`. Attribution "Погода: Open-Meteo" with a link is mandatory (CC BY 4.0).

Use the seed keys `{here}`, `{there}`, `{diff}`. Never log precise coordinates. With denied location use Kyiv. If both fresh and cached data are unavailable, show a short unavailable state and keep games usable. Use migrations under supabase/migrations. Reserve the hourly fresh-cell budget atomically and combine simultaneous requests for the same cell. Use shared auth, the configured server key fallback and CORS from §7.

### 7.3. `admin-users`

Needed because creating and deleting auth users requires the secret key, which only exists on the server. Require a verified user JWT and §3.1.12 authorization, otherwise 401 for missing identity or 403 for denied access. Record successful actions without sensitive fields.

`POST /functions/v1/admin-users`

| Request | Response | Behaviour |
|---|---|---|
| `{ "action": "create_test_user", "username": "test_1" }` | `{ "userId", "email", "password" }` | `auth.admin.createUser` with email `test+<8 random chars>@patrioty.invalid`, `email_confirm: true`, random 16-char password, metadata `{username}`. Complete the test profile with is_test, approved status, and the current QA acceptance fields in one authorized operation. On partial creation keep it pending and clean up the orphan before retry. The password is shown once in the admin UI with a copy button |
| `{ "action": "delete_user", "userId", "reason": "test_cleanup" \| "erasure_request" }` | `{ "deleted": true }` | Call `admin_purge_user` **with the caller's JWT** (so `is_admin()` and the reason rules apply), then follow §5.5. Use 202 `{"deleted":false,"state":"requested"}` for pending work or 503 with `auth_pending` for a retryable Auth failure. A missing Auth user is success only after verifying both records are absent |

---

## 8. Frontend

### 8.1. Routes

| Route | Access | Content |
|---|---|---|
| `/login`, `/register` | anon | Register: username (live `check_username`), email, password ≥ 8, the four consent checkboxes from `content/legal/consent.uk.md` (button disabled until all are ticked). `signUp` metadata: `{username, terms_version: LEGAL_VERSION, age_confirmed: true, accepted_terms: true, read_privacy: true, acknowledged_satire: true}` |
| `/terms`, `/privacy`, `/satire` | everyone, incl. anon | Render `content/legal/*.uk.md` with `react-markdown` (raw HTML disabled). Replace `{{CONTACT_EMAIL}}`, `{{SUPABASE_REGION}}`, `{{RPC_PROVIDER}}` from `src/content/site.ts`. Replace `{{TERMS_VERSION}}` and `{{TERMS_DATE}}` only from the bundle constants `LEGAL_VERSION` and `LEGAL_DATE` in `src/content/site.ts`, never from the server, so a page always shows the version of the text it renders. Until W1, `RPC_PROVIDER` = «не використовується (функцію гаманця вимкнено)» |
| `/accept-terms` | logged in, `terms_ok = false` | Re-acceptance screen from `consent.uk.md`. «Прийняти» → `accept_terms`; «Вийти з акаунта» → sign out. Protected routes redirect here while terms are outdated. Public documents remain accessible |
| `/pending` | pending | «Ваші дані уточнюються. Майор розгляне заявку найближчим часом.» |
| `/blocked` | blocked | «Вас мобілізовано з казино. Оскарження — у майора, готівкою.» |
| `/` | approved | Lobby: balance and season net, game cards, «Збір на супутник» bar (`get_satellite`, poll 60 s), banner carousel, top-5 leaderboard + my rank, weather widget, mascot greeting |
| `/slots` | approved | Slot game |
| `/roulette` | approved | Roulette |
| `/cashier` | approved | Club requests and joke debit. From W1 on QA and after W3 approval for friends, isolated tPAT actions in a separate Devnet section per docs/DEVNET.md, shown only when `wallet_enabled` |
| `/leaderboard` | approved | Season leaderboard: rank, title, username, «Підсумок сезону» (net, signed), balance in small print |
| `/history` | approved | My rounds and ledger (own rows via RLS) |
| `/rules` | approved | Rules, payouts, fine print, disclaimer |
| `/hall-of-fame` | approved | «Зал слави»: past seasons and their top 10 (`get_hall_of_fame`) |
| `/admin/*` | admin | users · test accounts · deposits · ledger · phrases · stats · reconcile · seasons · config |

**Footer on every page** (including anon pages): links to Умови · Конфіденційність · Сатира and the line «Фішки віртуальні та нічого не варті. 18+. Сайт — сатира, персонажі вигадані.»

When the wallet is enabled append the wallet sentence from `content/legal/consent.uk.md` to the footer. Never request wallet consent to use Club.

**Test accounts in the UI:** an orange «ТЕСТ» badge next to the balance, and in `/slots` and `/roulette` a collapsible «Тестовий сценарій» panel with a select (slots: мегавиграш, великий виграш, фріспіни, конверти, бусифікація, блекаут, ленд-ліз, програш; roulette: зеро, є виплата, без виплати, конкретне число). The chosen value is sent as `force` with the next spin only, then the select resets to «без сценарію». The panel is rendered only when `get_me().is_test` is true; the server enforces it anyway.

**Phone entry and recovery.** Public texts are always available. For an authenticated session resolve erasure or blocked first, then pending, then current consents, then the approved route. The pending screen provides «Перевірити статус» and refreshes get_me on return to the foreground. An offline error keeps the last clear state and offers retry. Approval does not require a new account or sign-in. After approval or consent, resume startup exactly once per entry. A sign-out cancels display of late responses for that identity. Admin routes require §3.1.12. Enforce all gates on the server.

Before presenting a version for consent, compare `LEGAL_VERSION` and `LEGAL_DATE` with `terms_version` and `terms_date` from `get_public_config`. Registration and `accept_terms` send `LEGAL_VERSION`. Do not relabel an older bundle with a new version. On mismatch disable the consent button and prompt «Оновіть сторінку». On failure retain access to public information and sign-out. Public document rendering supports the Markdown tables in the privacy text. Public content is independent of location or wallet availability.

On approved start with current terms recover unresolved confirmations first, then claim the Club bonus and display its returned balance. Refresh get_me and public config after the claim. A positive credit shows the actual credited amount. A new Kyiv date is eligible upon the next claim, without automatic hourly transfers. A lost bonus response must be checked against the current balance and last_bonus_date. First approved visit per account on a device (account-scoped preference): Major `first_login` phrase.

### 8.2. Mascot system

- Load active phrases for player display. Invalidate after admin edits and refresh on lobby entry. Keep the admin list of inactive records out of the display pool.
- Placeholders: `{name}` username, `{rank}` my rank, `{amount}` in the originating unit (Club `$` or `tPAT`), `{leader}` new leader's username, `{here}` / `{there}` / `{diff}` weather temperatures, `{mult}` Ленд-ліз multiplier, `{count}` satellite number.
- Pick randomly within `(mascot, situation)`, exclude the last min(5, N − 1) distinct active phrases for that pair, where N counts active phrases eligible for the current context. Drop deactivated IDs from recent history. At N = 1 reuse the sole phrase. At N = 0 skip the bubble. Never stall the queue.
- Component `<MascotBubble mascot emotion text />`: avatar + speech bubble, slides in, auto-hides after 6 s, tap to dismiss, one at a time (queue).
- Reveal the balance and reaction **after** the animation. A refresh or interrupted animation must never cause another round. Re-read the live balance after showing the saved result.

| Situation | Mascot | Emotion image | Trigger |
|---|---|---|---|
| `lobby_rank1` / `lobby_top3` / `lobby_mid` / `lobby_last` | random | sly | Lobby open, once per session. Tier: rank 1; 2–3; last (if > 3 players); else mid |
| `daily_bonus` | random | money | `credited > 0` |
| `first_login` | major | sly | First approved visit |
| `big_win` | taras / major | taras happy / major angry | Event |
| `mega_win` | taras | happy | Event |
| `freespins_start` | taras | happy | Event |
| `freespins_end` / `freespins_end_zero` | taras | money | After free-spin playback (win > 0 / = 0) |
| `lose_streak` | taras / major | sly / sly | Event |
| `max_bet` | taras / major | money / money | Event |
| `zero_balance` | taras / major | sly / happy | Event |
| `zero` | major | happy | Event |
| `bus` | major | sly | Event (Бусифікація) |
| `blackout` | taras | angry | Event (Блекаут) |
| `lend_lease` | taras | money | Event, `{mult}` |
| `envelopes` / `envelopes_major` | major | money / happy | Pick awarded: prize > ×1 / prize ×1 «Майор забрав собі» |
| `golden_loaf` | taras | happy | Event |
| `confiscated` | major | money | Event, `{amount}` = confiscated |
| `satellite_launch` / `satellite_negative` | major | happy / angry | Lobby: `launches` grew between polls (`{count}`) / first negative take observed in this lobby session, once per session |
| `deposit_request` | taras | money | Request created |
| `deposit_approved` / `deposit_rejected` | taras | happy / angry | Next app load after review (compare statuses) |
| `withdraw` | major | money | Withdraw success, `{amount}` |
| `leader_change` | major | sly | Leaderboard top changed between polls (poll every 30 s, not on first load) |
| `weather_*` | major | sly | Weather widget, situation table in the weather guide §5 |

Use the credited difference for daily_bonus, net gain for big_win and mega_win, feature subtotal for envelope and free-spin messages, the actual withheld excess for confiscated and the positive debit magnitude for withdraw. Do not offer a Club daily bonus in tPAT feedback. Only use a phrase if its placeholders can be resolved. Rank-one ties share the title. Assign ranks 2 and 3 before considering the last tier. The last tier requires more than three players and the lowest distinct net below the top three ranks. Suppress a leader-change claim when only the alphabetical order of an unchanged tie changes. Cooldown controls a reaction, never a receipt or balance update.

For the supplied seed, apply factual context before the no-repeat rule. Exclude lines 93, 95–98 when a zero result pays. Exclude 57, 61, 124 and 127 on tPAT. Use 36 for exactly three eagles, 109, 110 and 113 for exactly five roulette losses, and 144 only when the current player's rank fell. These numbers refer to source_no in the seed, never a random database row order. Apply a number-specific exception only to the original wording in its original situation. Use the actual rendered copy for edited phrases. Do not display a missing substitution.

Seed timing. Generate the 192 phrases in M2 for roulette and reuse them in M3 and M4. M1 uses the bonus amount in its toast. For QA users skip rank-dependent bubbles because their rank is null. M4 adds the full event queue. Source placeholders are the English keys in the JSON, including for weather.

### 8.3. Slots UI

Reels with staggered stop (total ≈ 1.2 s; `prefers-reduced-motion` → 0.3 s). Highlight winning lines one by one. Play back the returned outcome in this order, with skippable animations shortened under reduced motion. The two-second budget applies to each effect or individual free spin, excluding time waiting for a choice. Skipping the complete sequence reveals the server total and never changes an award.

| Step | Shown when | Playback (≤ 2 s each) |
|---|---|---|
| Бусифікація | `bus` | Bus (`fx_bus`) drives across the chosen reel before it stops; its A/K/Q/J turn into sabres |
| Win lines | pre-Blackout win > 0 or no Blackout and final line win > 0 | If present, show blackout.before as the preliminary evaluation. Otherwise show base. Never add a preliminary subtotal twice |
| Блекаут | `blackout` | Screen goes dark, a generator starts (`fx_blackout`), winning cells stay lit, the other cells respin. Replace the preview with the final base evaluation |
| Ленд-ліз | `lendLease` | Crate (`fx_lendlease`) stamped «×{mult}» lands on the win counter, «дійшло ×{mult}» |
| Конверти | `envelopes` | Overlay `fx_envelopes`: three envelopes on the Major’s desk, player taps one, it shows the server prize; the other two show «Розписка: забрав Майор». ×1 shows «Майор забрав собі. Ставку повернуто» for the envelope component only. A skip shows the already resolved award. The total still includes lines and free spins |
| Острів | `freeSpins` | Background switches to `bg_island`, banner «ОСТРІВ · ФРІСПІНИ ×2», counter, sticky sabres stay highlighted, then the total |
| Конфіскація | `confiscated > 0` | Stamp «КОНФІСКОВАНО НА СУПУТНИК» over the excess amount |

The balance and mascot reaction appear after the last step. Reloading mid-playback shows the saved result, never a new round. Bet control: − / + through the step list, «Ва-банк» button. Disable spin while a request is in flight or animating. A newly confirmed spin generates one `requestId` (`crypto.randomUUID()`). A network retry of the same click reuses it.

### 8.4. Roulette UI

Betting table with chip selector (10, 50, 100, 500, 1 000, 5 000), click a cell / line / corner to place, «Скасувати останню», «Очистити», total bet display. Wheel spin ≈ 4 s ease-out landing on the result using the wheel order. Last 10 numbers strip. Mobile: table scrolls horizontally or rotates to vertical layout.

**Both games and cashier.** Lock confirmation and the pocket selector during submission. Distinguish a rejected input from an unknown result. On timeout show «Перевіряємо результат» and recover the same intent via §5.2 or §5.4. Never retry with a new UUID automatically. Before submitting, save only the opaque pending request id and action kind in account-scoped session state. After reload first look up the matching game_rounds.request_id under RLS, the Club receipt via §5.1 or a wallet operation via DEVNET §4, according to its saved kind. If no result is found and the original intent is unavailable, show an unresolved state with refresh and history. Do not infer failure. Once reconnected and authorized, request final resolution under §5.4 on a game or Club miss. A terminal not_applied means «Дію не виконано» and unlocks controls. If offline, retain the pending id. Never silently initiate a fresh debit. Keep one pending record per outstanding id. Clear that id on resolution or sign-out. Do not store wallet proofs, signed transactions or passwords in browser preferences. Keep previous results scoped to the authenticated account and clear cached views at sign-out.

Show «Ставка», «Виплата» (includes the stake) and «Підсумок» (gross minus stake), plus the currency. A 100 stake returning 40 displays −60. Do not celebrate this as a net win. On Club debit show amount, resulting Club balance, cancel and «Це жарт. Спишуться лише клубні фішки. Переказу не буде.» Confirm once. The server writes a Club ledger entry. No payment, wallet or blockchain endpoint is involved.

### 8.5. Content *(Contract for keys, text editable)*

All UI strings live in `src/content/uk.ts`. Defaults:

| Key | Text |
|---|---|
| `casinoName` | Патріоти |
| `slotsName` | Донат-слоти Тараса |
| `rouletteName` | Рулетка майора Бусенка |
| `spin` | Крутити |
| `maxBet` | Ва-банк |
| `deposit` | Поповнити |
| `withdraw` | Вивести на ЗСУ |
| `leaderboard` | Рейтинг донорів |
| `rankTitle1` | Головний донор |
| `rankTitleTop3` | Почесний спонсор супутника |
| `rankTitleMid` | Мобілізаційний резерв |
| `rankTitleLast` | Кандидат на бус |
| `seasonNet` | Підсумок сезону |
| `satelliteTitle` | Збір на супутник |
| `satelliteLaunches` | Запущено супутників: {count} |
| `satelliteNegative` | Збір у мінусі. Майор продає дачу |
| `featureBus` | Бусифікація |
| `featureBlackout` | Блекаут: працює генератор |
| `featureLendLease` | Ленд-ліз: дійшло ×{mult} |
| `featureEnvelopes` | Обери конверт |
| `envelopeOther` | Розписка: забрав Майор |
| `envelopeMajor` | Майор забрав собі. Ставку повернуто |
| `featureIsland` | Острів · фріспіни ×2 |
| `confiscated` | Конфісковано на супутник |

Banners (headline on the left third of the image, sub-line smaller):

| File | Headline | Sub-line |
|---|---|---|
| `banner_satellite` | ЗБІР НА СУПУТНИК | Ціль: два поверхи, басейн, Марбелья. Зібрано 97%. Звіт — ніколи. |
| `banner_installment` | РОЗСТРОЧКА НА ВІДСТРОЧКУ | 0% першого місяця*. *Далі — 40% річних і бус. |
| `banner_course` | КУРС ТАРАСА «ЯК ВИГРАТИ В КАЗИНО» | Лише $999. Гарантія результату**. **Результат не гарантовано. |
| `banner_bonus` | БОНУС 1000% НА ПЕРШИЙ ДЕПОЗИТ* | *Відіграш ×5000 за 3 хвилини. Діє в дні, яких не існує. |

`/rules` must contain, plainly and **not** as satire, at the top: «Фішки віртуальні: їх не можна купити, продати чи вивести за гроші, вони не мають грошової цінності. Гра лише для розваги, 18+. Сайт — сатира, всі персонажі вигадані, збіги випадкові.» Below it: game rules, paytable, each slot feature with its frequency from §6.2 reference results, the RTP of both games, the 5 000 × bet cap, roulette odds, then a satirical fine-print section (agent may draft it in the same tone as the phrases, max 10 short lines, marked for the owner's review in the milestone report).

The content in this section describes Club. From W1 use the Devnet control labels in docs/DEVNET.md. The source legal texts v1.3 in `content/legal/` include the wallet; the wallet notice text is in `content/legal/wallet-notice.uk.md`.

### 8.6. Assets *(Contract for file names)*

The owner provides PNGs in `assets-src/`. `scripts/optimize-assets.ts` (sharp) converts them to WebP into `public/assets/` keeping names: max width 1600 px for backgrounds and banners, 512 px for mascots, 256 px for symbols.

```
mascots/  major_sly  major_happy  major_angry  major_money
          taras_sly  taras_happy  taras_angry  taras_money
bg/       bg_lobby_wide  bg_lobby_tall  bg_roulette  bg_slots
banners/  banner_satellite  banner_installment  banner_course  banner_bonus
symbols/  sabre eagle envelope loaf trident mace patriot liberty A K Q J   (not provided yet)
bg/       bg_island                       (free spins)
fx/       fx_bus  fx_blackout  fx_lendlease  fx_envelopes  fx_confiscated
ui/       satellite_bar  satellite_rocket
```

Missing symbol images fall back to styled text tiles (letter or emoji: 🗡️ 🦅 ✉️ 🍞 🔱 ⚜️ 🚀 🗽). Missing fx images fall back to a text banner. Prompts for the new images: [docs/art-prompts-v1.6.ru.md](docs/art-prompts-v1.6.ru.md). Use bg_lobby_tall below 768 px and bg_lobby_wide from 768 px inclusive.

### 8.7. Quality bars

Mobile-first, works at 360 px. Tap targets ≥ 44 px. Lighthouse (mobile) Performance ≥ 80, Accessibility ≥ 90. No console errors. Loading and error states for every request. Errors shown in Ukrainian with a mascot where it fits.

---

## 9. Hosting and configuration

`vercel.json`:

```json
{
  "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }],
  "headers": [{
    "source": "/(.*)",
    "headers": [
      { "key": "Content-Security-Policy", "value": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self' https://<PROJECT_REF>.supabase.co wss://<PROJECT_REF>.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
      { "key": "Permissions-Policy", "value": "geolocation=(self), camera=(), microphone=()" }
    ]
  }]
}
```

Environment variables:

| Name | Where | Secret? |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | `.env.local`, Vercel | No (public by design) |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | `.env.local` for scripts and tests only | **Yes** |
| `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` | shell env for CLI only | **Yes** |
| `ALLOWED_ORIGINS` | Supabase Edge Function secrets | No, but set per environment |

Supabase dashboard settings (document in README): create the project in an **EU region** (e.g. Frankfurt) and put that region into `src/content/site.ts` (`SUPABASE_REGION`) for the privacy policy. Auth → disable email confirmation. Before enabling sign-up, document that the admin approves people separately and that the submitted address alone is not proof of identity. Run Security Advisor and fix all errors. `src/content/site.ts` also holds `CONTACT_EMAIL` (placeholder until the owner fills it in; the milestone report must remind him), `LEGAL_VERSION = '1.3'` and `LEGAL_DATE = '2026-12-12'`. Change them together with `content/legal/` and the published config.

Admin bootstrap (README) requires a verified owner-controlled Auth UUID on the intended project, before inviting players. Use an explicit operator step with a one-row assertion and a fresh sign-in to verify permissions. Do not grant admin by a submitted username or by unverified email.

---

## 10. Admin panel and analytics

Pages: **Users** (filter by status, approve / block / unblock, adjust balance with required comment, mark as test, reset player, delete user with reason; destructive actions need a confirm dialog where the admin types the username), **Test accounts** (create with one button, show the generated email and password once, list, reset with or without history, delete), **Seasons** (current season, «Почати новий сезон» with name and a confirm dialog, past seasons), **Config** (form for `admin_update_config` with the allowed ranges shown; changes to document version and date are published together with the matching text, invalidate old consent and require re-acceptance), **Deposits** (pending first, approve / reject with comment), **Ledger** (filter by user, keyset pagination), **Phrases** (list by mascot and situation, edit text, toggle active, add new; show the placeholder legend; preview with sample values), **Stats**, **Reconcile**.

`admin_stats(p_from, p_to)` returns:

```json
{
  "games": {
    "slots":    { "rounds": 0, "bet": 0, "payout": 0, "rtp": null, "ggr": 0, "avg_bet": null },
    "roulette": { "rounds": 0, "bet": 0, "payout": 0, "rtp": null, "ggr": 0, "avg_bet": null }
  },
  "daily_active": [],
  "top_wins": [],
  "slot_features": { "bus": 0, "blackout": 0, "lend_lease": 0, "envelopes": 0, "freespins": 0, "confiscated_rounds": 0, "confiscated_amount": 0 },
  "totals": { "daily_bonus": 0, "admin_credit": 0, "admin_debit": 0, "deposit": 0, "withdraw": 0 }
}
```

Use [from, to) in UTC instants and group by Kyiv calendar day. Only non-test Club rounds contribute. Return `daily_active` rows as `{day, players}` counting distinct players with a round on that day. Omit empty days. Rank positive net rounds by net descending then round id ascending. Return up to ten `top_wins` with `{username,game,bet,payout,net,created_at}`. Use signed ledger totals. `rtp = sum(payout) / sum(bet)`, `ggr = sum(bet) − sum(payout)` and `avg_bet = sum(bet) / rounds`. Missing denominators return null. Format ratios as percentages only at display time. The Stats page shows actual RTP next to the target (92.0% / 97.3%), slot feature counts and a simple daily-active chart. For 10,000 constant-stake rounds a reference SD of 6.65 implies an approximate normal margin of ±13.03 percentage points. Round count and weights matter, not the number of friends. A variable-stake session does not inherit this margin. Count each feature once per qualifying paid round even when events coincide. A confiscation is rawTotal above the cap. Sum only the excess in confiscated_amount. This statistic never moves funds.

---

## 11. Testing *(required in every milestone)*

**Engine unit tests (Vitest):** each line pattern; wild substitution and wild-only lines; eagle and envelope breaking lines; scatter counting and free-spin awards; ×2 in free spins; slots.json S01–S15 through `evaluateGrid`, `applyBus`, `applyBlackout`, `applySticky`; strip checksum; the seed-42 trace and checksums of §6.2; cap arithmetic on a synthetic raw total; payout sums; roulette validation (valid and invalid shapes for every type); payouts per type for winning and losing numbers; zero vs outside bets; `cryptoRng` bounds and rejection sampling; seeded RNG determinism.

**Simulation:** `npm run sim:slots -- --spins 10000000 --seed 42` uses `playSlots` with `seededRng`. Prints and writes to `docs/rtp-report.md`: cumulative total payout, RTP with 95% confidence interval, hit and profit frequency, frequency of each feature, contribution of base / envelopes / free spins, max win multiple, capped rounds, standard deviation per round, win-multiple buckets. **Acceptance is exact:** the cumulative totals equal §6.2 (10M → 914 738 000). The 10M result is 91.4738%. Its sample SD is 6.398013. The approximate 95% interval is 91.0772%–91.8704%. This particular interval excludes 92%. The check is exact reproducibility, not containment of a rounded target in a single interval. Also `npm run sim:roulette` sanity check (≈ 97.3%).

**Integration tests** against the agent's Supabase project (`tests/integration`, test users created and deleted via the admin API with `SUPABASE_SECRET_KEY`):

1. Direct `update profiles set balance = …` as a player → denied.
2. Direct insert into `ledger` / `game_rounds` as a player → denied.
3. `rpc('wallet_settle_round')` as a player → permission denied.
4. Admin RPCs as a player → `forbidden`.
5. 10 parallel `play` requests with bets summing above the balance → balance never negative, ledger reconciles.
6. Same `requestId` twice → one charge, second response `replayed: true`.
7. Second request within 1 s → `too_fast`.
8. `claim_daily_bonus` twice on the same day → second credits 0. Balance ≥ floor → credits 0.
9. Pending and blocked users cannot play, claim, deposit or withdraw.
10. `admin_reconcile()` returns no rows after the test run.
11. `check_username` cases (invalid, taken in different case, ok).
12. Weather function: 401 without auth, 400 on bad coords, second call returns `cached: true`.
13. Deposits: second pending request → `already_pending`; amount outside limits → `invalid_input`; admin reviewing own request is allowed and logged with `self: true`; approval credits once.
14. Valid integer withdrawal above balance → `insufficient_funds`. Zero or malformed amount → `invalid_input`. A valid withdrawal reconciles.

15. `force` from a non-test account → 403 `force_not_allowed`. `wallet_settle_round` with `forced: true` for a non-test user → `not_test_account`.
16. Each forced scenario on a test account produces an outcome that satisfies it, settles through the wallet, and reconciles.
17. Test accounts are absent from `get_leaderboard`, `admin_stats` and new-season snapshots.
18. `admin_reset_player` with and without `p_clear_history`: balance = floor, reconcile empty. `p_clear_history` on a non-test account → `not_test_account`.
19. `admin_purge_user`: `test_cleanup` on a non-test account → error; own account → `self_action`; after successful deletion both identities and personal rows are gone, hall-of-fame rows anonymised. Also exercise §5.5 partial failure.
20. `admin_new_season`: snapshot ranks correct, approved non-test balances = floor, test, pending and blocked profiles unchanged, reconcile empty.
21. `admin_update_config`: out-of-range and unknown keys rejected; valid patch applied and logged.
22. Publishing the new terms version and issue date together → `play`, `claim_daily_bonus`, `withdraw`, `request_deposit` return `terms_required` until `accept_terms` with the new version.
23. Sign-up without consent metadata → profile has `terms_version` null → `terms_required` after approval.
24. `admin-users` Edge Function as a non-admin → 403.

25. Simultaneous identical requests, different payload under one id, and a lost HTTP response after commit. Assert one round, no duplicate entries, stable result and explicit conflict on mismatch.
26. Verify phrase selection with 0, 1, 2, 5 and 6 active texts, and after deactivation.
27. From W1: verify every scenario W01–W12 from docs/DEVNET.md at its assigned stage.
28. Until W1: `play` with `pocket: "devnet"` → 400. No Devnet tables, functions or secrets exist in M1–M6 builds.

**Shared checks.** [ACCEPTANCE.md](docs/ACCEPTANCE.md) assigns additional examples to their first stage. Run the applicable Club cases on both builds and the W cases only on the selected implementation. Reference data does not constitute a passing run.

**CI:** GitHub Actions on push: `npm ci`, lint, typecheck, unit tests, build. Integration tests are run by the agent locally (they need secrets).

---

## 12. Milestones

After an explicit start, the agent implements **one named milestone per run**, then stops and writes `docs/milestones/<ID>.md`: what was built, how to verify step by step, test results, deviations from the spec with reasons, open questions for the owner, anything the owner must do (dashboard settings, secrets, assets).

| | Scope | Acceptance |
|---|---|---|
| **M1. Foundation** | Scaffold, tooling, CI, schema, RLS, triggers, config (incl. `wallet_enabled = false`), first season, all §5.1 except Hall of Fame and get_satellite, admin list/status/test/adjust, §5.4 receipts for these writes, admin-users create only. Include game_rounds.pocket in schema now. Deposit and joke RPCs exist without cashier UI until M4. Registration, four consents, legal routes, footer, pending, blocked, lobby, daily floor, top five, Users and Test accounts. README for setup and bootstrap. No game or Devnet code | Tests 1, 2, 4, 8, 9, 11, 22, 23, 24 on implemented paths. Use a config fixture for 22. First approved visit shows 10,000 Club chips, reload adds zero. Create and sign in as QA |
| **M2. Roulette** | RNG, roulette engine, force, Club settlement using the prepared pocket, reconcile, play, history, mobile wheel, initial phrase seed and Major events | Tests 3, 5–7, 10, 15, 16 for roulette, 25, 28 and game paths of 9 and 22. Check every bet across all 37 outcomes. Separate cooldown and concurrency tests |
| **M3. Slots** | Slot engine `slots-2.0` from the config file, all features and playback, forced Club trials for every `SlotForce`, UI, Taras | Test 16 for slots. S01–S15, strip checksum, seed-42 trace and every §6.2 checksum reproduced exactly. No strip or paytable edits |
| **M4. Cashier and content** | Club deposit requests, admin review and review page, satire debit with a confirmation, full mascot and weather flows, banners, rules, optimized assets | Tests 12–14 and 26. Check all events and the 192 unique source texts. Use the saved cap case locally. Never wait for a random cap on a phone. For A12 use controlled seed data until the M5 editor exists. Lobby satellite bar with get_satellite and season leaderboard. Only the Club RPC and Club refresh are allowed on the joke path. Zero wallet, chain or payment calls |
| **M5. Admin and analytics** | Ledger, phrases, stats, reconcile, seasons, config, reset, purge, deletion, Hall of Fame | Tests 17–21. Verify totals against independent SQL and check deleted profiles, season boundaries and test isolation |
| **M6. Closed release** | Mobile and accessibility QA, reduced motion, recovery drills, CSP, advisor, docs. Friends are invited after this milestone | §13 and complete §11 (except 27) pass. Record pending external dependencies honestly. Do not invite players while any required check remains open |
| **W1. Wallet and grant** | Devnet infrastructure (docs/DEVNET.md §7), wallet notice, verified binding, non-transferable mint, free grant, durable operations, worker, status. `wallet_enabled` stays false for friends | W01–W05 on a QA installation, never a live player key |
| **W2. Test-token round trip** | Deposit, Devnet purse, roulette on both pockets, return, reconciliation, retry and outage recovery | W06–W10, including a live Devnet round trip on the QA installation. Label fixtures separately |
| **W3. Wallet completion and rollout** | Slots on Devnet, Devnet diagnostics and audit views in admin, seasons/erasure with wallets, mobile wallet QA, §13 wallet checklist, then `wallet_enabled = true` for friends | W11, W12 and a full regression of applicable §11 checks including wallet-disabled mode. The M6 absence-of-wallet-code check applies to the M6 artifact only. Owner signs off the wallet checklist |

Run applicable lint, typecheck, unit, integration and build checks for each milestone. Report every unimplemented future path with its first applicable milestone. A skipped, simulated or blocked check is never a pass. Tests 9 and 22 first cover Club RPCs in M1 and expand as new routes land. All admin writes are logged from their first milestone. Use a small direct SQL assertion for ledger reconciliation until the M2 RPC is available. W1–W3 extend §4–§8 as defined in docs/DEVNET.md. For Devnet implement all applicable controls, with forced outcomes always disabled.

Apply all [common acceptance cases](docs/ACCEPTANCE.md) no later than their listed stage, only on capabilities available by then. Use isolated data for setup when the admin UI is scheduled later. Apply the W register in addition to those cases when the wallet stage starts.

## 13. Launch checklist

- [ ] New account cannot play before approval
- [ ] Direct API attempts to change balance are denied
- [ ] Parallel spins never push a balance below zero
- [ ] Invalid and oversized bets are rejected server-side
- [ ] Daily bonus once per Kyiv day, only below $10 000
- [ ] Withdraw above balance is rejected
- [ ] A player cannot open admin data via URL or API
- [ ] `admin_reconcile()` is empty
- [ ] Slot math reproduces the §6.2 checksums and strip checksum exactly; `/rules` shows RTP 92%, features and the cap
- [ ] Security Advisor: no errors
- [ ] Registration UI requires all four consents. Auth records without consent cannot play until acceptance. The profile stores the document version, issue date and acceptance time
- [ ] `/terms`, `/privacy`, `/satire` open without login, footer on every page, `CONTACT_EMAIL` and `SUPABASE_REGION` filled in (no `{{…}}` left on the live site)
- [ ] Test accounts hidden from leaderboard and stats. Remove QA data from the friends installation before launch per START_HERE
- [ ] No secrets in the repo or in the built JS bundle (`grep` the `dist/` folder for `sb_secret`, `service_role`)
- [ ] Usable on a 360 px phone
- [ ] Rules page shows the plain disclaimer
- [ ] Open-Meteo attribution visible
- [ ] The joke confirmation is clear to a new player on a 360 px screen
- [ ] M6 artifact only — `wallet_enabled = false`, no Devnet integration code, worker, token secrets or wallet data structures beyond §0.3. Static legal text may mention the future feature

**Wallet release checklist (end of W3, before enabling it for friends).** Recheck the Club list above except the M6-only artifact constraint.

- [ ] Only the configured cluster and mint are accepted. Other mints and user-supplied RPCs are rejected. Both ledgers reconcile and unresolved operations have been investigated
- [ ] Legal texts v1.3 and the wallet notice still match the implementation (RPC provider named, limits, retention). If anything changed, the version was advanced and players re-accepted
- [ ] The two balance labels and the joke confirmation are clear to a new player on a 360 px screen
- [ ] Wallet linking, deposit and return tested on the friends' actual phones

---

## Appendix A. Repository layout

```
/
├─ AGENTS.md  CLAUDE.md  SPEC.md  START_HERE.md  README.md  .env.example
├─ docs/       DEVNET.md  ACCEPTANCE.md  acceptance/ (incl. slots-2.0-config.json)  milestones/  rtp-report.md  weather-lesson.ru.md  art-prompts-v1.6.ru.md
├─ seed/       mascot_phrases.json
├─ content/legal/ terms.uk.md  privacy.uk.md  satire.uk.md  consent.uk.md  wallet-notice.uk.md
├─ assets-src/ (the owner's original PNGs)
├─ public/assets/ (optimised WebP)
├─ src/
│  ├─ app/ (router, providers, guards)
│  ├─ pages/ (+ pages/admin/)
│  ├─ components/ (ui/, mascot/, slots/, roulette/, banners/, weather/)
│  ├─ lib/ (supabase.ts, api.ts, format.ts, phrases.ts)
│  ├─ hooks/
│  └─ content/uk.ts
├─ supabase/
│  ├─ config.toml
│  ├─ migrations/
│  └─ functions/
│     ├─ _shared/engine/ (rng.ts, slots/, roulette/, events.ts, index.ts)
│     ├─ _shared/http.ts
│     ├─ play/index.ts
│     ├─ admin-users/index.ts
│     ├─ devnet/index.ts and devnet-worker/index.ts (W1 onward only)
│     └─ weather/index.ts
├─ scripts/ (simulate-slots.ts, simulate-roulette.ts, optimize-assets.ts, gen-phrases-sql.ts)
└─ tests/ (engine/, integration/)
```

## Appendix B. Comparing the two implementations (for the owner)

Score each positive-weight criterion 1–5 and multiply by its weight. The iteration scale below applies only to the iterations row. Maximum 65 before penalties. Deduct one per unapproved deviation. Use 5 for first-pass acceptance, 4 for one rework, down to 1 for four or more. A higher score cannot override a failed mandatory test, known accounting defect or missing external evidence.

| Criterion | Weight | How to check |
|---|---|---|
| Acceptance criteria met | 3 | Follow the milestone report's verification steps |
| Security invariants (§3.1) | 3 | Review the negative tests in §11 in isolated QA |
| Tests: coverage and honesty | 2 | Do tests check real behaviour, or just pass? |
| Code clarity | 2 | Can you understand a file in 2 minutes? Ask the other agent to review it |
| UX and visuals on a phone | 2 | Play 10 minutes on your phone |
| Spec deviations | −1 each | Listed in the report? Justified? |
| Iterations needed | 1 | How many times did you have to correct it? |

**Comparison.** Both implementations continue independently through M6. The selected author handles W1–W3 while the other reviews. Do not merge database histories or assume a screen is portable. Compare the same cases across both reports. Only the owner selects the release build. An alternative implementation must prove the upgrade from the selected Club schema, data and receipts on synthetic fixtures before it can be deployed.

## Appendix C. Prompt templates (for the owner)

Milestone prompts are in [START_HERE.md](START_HERE.md#prompts).

Review by the other agent:

> Read SPEC.md. Review this repository against the named milestone and §3.1. List concrete bugs, security issues and spec deviations with file and line. Do not change code.

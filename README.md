# Патріоти

A satirical club casino for a closed group of friends. Chips are virtual and worth nothing.
The contract is [SPEC.md](SPEC.md), the workflow is [START_HERE.md](START_HERE.md), progress is in [docs/milestones](docs/milestones).

Delivered: the Club release, milestones **M1 to M6** (accounts and approval, roulette, slots, cashier, admin panel, closed release). There is no wallet or Devnet code. Before inviting anyone, finish the open items in [docs/milestones/M6.md](docs/milestones/M6.md).

## Local setup

Requires Node 22 and a running Docker.

```sh
npm ci
cp supabase/functions/.env.example supabase/functions/.env
npx supabase start          # Postgres, Auth, REST and Edge Functions on 127.0.0.1:54321
npx supabase status         # prints the local URL and keys
cp .env.example .env.local  # then fill in the values, see below
npm run dev                 # http://127.0.0.1:5173
```

| Variable | Used by | Local value from `supabase status` |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | browser, public | API URL, publishable key |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | integration tests | API URL, secret key |
| `SUPABASE_DB_URL` | integration tests (fixtures) | database URL |
| `TEST_ENV_ALIAS` | integration tests | any name, for example `local-a` |
| `TEST_PROJECT_REF` | integration tests, hosted target only | leave empty |

`npx supabase db reset` rebuilds the local database from the migrations and erases its data.

## Commands

```sh
npm run lint
npm run typecheck             # frontend and tests
npm run typecheck:functions   # Edge Functions, with Deno
npm test                      # unit tests, no network
npm run test:int              # integration tests against the installation in .env.local
                              # the weather tests need WEATHER_API_URL in supabase/functions/.env (see .env.example) and port 18080
npm run assets                # PNG files in assets-src/ to WebP in public/assets/
npm run gen:phrases           # seed/mascot_phrases.json to a SQL migration
npm run sim:slots             # exact slot totals, writes docs/rtp-report.md
npm run sim:roulette
npm run build
npm run check:release         # after build: no secrets, no wallet code, no value left to fill in
```

### Integration tests

They create and delete synthetic accounts and rewrite the configuration row, so never point them at friends' data.
The suite refuses to start unless the target is local, or the host and database match the project named in `TEST_PROJECT_REF`.

## First admin

An admin is never granted by username or by an unverified email. Do this once per project, before inviting anyone:

1. Register through the site with an address you control.
2. Find the UUID of that account in Supabase → Authentication → Users and check that it is yours.
3. Run this as the database owner (SQL editor or `psql`), with your UUID in place of `<AUTH_UUID>`:

```sql
do $$
declare n int;
begin
  update public.profiles set role = 'admin', status = 'approved'
  where id = '<AUTH_UUID>' and role = 'player' and not is_test and erasure_state = 'none';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'expected exactly one row, got %', n; end if;
end $$;
```

4. Sign out, sign in again, and check that «Адмінка» opens.

## Hosted project

Not provisioned yet. When a project exists:

1. Create it in an **EU region** (for example Frankfurt) and write the region into `SUPABASE_REGION` in `src/content/site.ts`. Fill `CONTACT_EMAIL` there too.
2. Authentication → turn **email confirmation off**, set the minimum password length to 8. An admin approves people separately. A submitted address alone does not prove who someone is.
3. `npx supabase link --project-ref <ref>`, then `npx supabase db push` and `npx supabase functions deploy play`, `admin-users` and `weather` (one command each). The CLI reads `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` from the shell.
4. `npx supabase secrets set ALLOWED_ORIGINS=https://<site>`.
5. Replace `<PROJECT_REF>` in `vercel.json` and set the two `VITE_` variables in Vercel.
6. Run Security Advisor and fix every error.
7. `npm run build && npm run check:release` must report 0 problems. Do not set `WEATHER_API_URL` on a hosted project.

Never put a secret key into a `VITE_` variable: Vite copies those into the public bundle.

## Operations

**Backup.** Needs `pg_dump` 17 and the direct database URL. The file holds personal data: keep it private and delete it on the schedule of the privacy policy.

```sh
pg_dump "$SUPABASE_DB_URL" -Fc -n public -n private -n auth -f patrioty.dump
```

**Restore.** Restore into a new, empty project first, never over the live one. A restore as `postgres` reports ownership errors for the platform's own `auth` objects. Then compare the row counts and open «Адмінка → Звірка» there: it must be empty.

**If something breaks**

| Sign | What to do |
|---|---|
| «Відповідь не надійшла» after a spin or a debit | The player taps «Перевірити ще раз» or reloads. The server decides once whether the action happened. Never compensate by hand before that |
| «Завершити видалення» on a user card | Auth did not answer during a deletion. Press it again. The profile stays closed until then |
| «Звірка» shows a row | Stop play for that account («Заблокувати»), keep the data, look at «Рух фішок». Do not edit balances in SQL |
| Sign-up fails for a minute after a database restart | Auth still holds closed connections. Repeat, or restart the project |
| The weather widget says that there is no data | The provider is down or the hourly budget is used up. Nothing else is affected |
| A bad release | Redeploy the previous build in Vercel. Migrations only go forward: fix them with a new one |

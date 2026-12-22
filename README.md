# Патріоти

A satirical club casino for a closed group of friends. Chips are virtual and worth nothing.
The contract is [SPEC.md](SPEC.md), the workflow is [START_HERE.md](START_HERE.md), progress is in [docs/milestones](docs/milestones).

Delivered so far: **M1 Foundation** (accounts, consents, approval, daily floor, lobby, Users and Test accounts). There are no games yet.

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
npm run build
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
3. `npx supabase link --project-ref <ref>`, then `npx supabase db push` and `npx supabase functions deploy admin-users`. The CLI reads `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` from the shell.
4. `npx supabase secrets set ALLOWED_ORIGINS=https://<site>`.
5. Replace `<PROJECT_REF>` in `vercel.json` and set the two `VITE_` variables in Vercel.
6. Run Security Advisor and fix every error.

Never put a secret key into a `VITE_` variable: Vite copies those into the public bundle.

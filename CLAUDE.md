# Claude Code instructions — «Патріоти» · v1.7

Revision **v1.7**. Work starts only when the owner names a milestone (SPEC.md §12). SPEC.md and docs/ACCEPTANCE.md are the shared contract; docs/DEVNET.md extends it for W1–W3, which only the author of the build selected after M6 implements. Read START_HERE.md, SPEC.md and docs/ACCEPTANCE.md fully before each milestone.

## How to work

1. Implement **only the milestone the user names** (SPEC.md §12). Do not start the next one. M1–M6 contain **no Devnet or wallet code**; only `game_rounds.pocket` and `game_config.wallet_enabled = false` are prepared.
2. Anything marked *Contract* in SPEC.md (schema, RPC names and signatures, Edge Function API, engine interfaces, file names, content keys) must be implemented exactly. Record an ambiguous contract as a finding with a minimal example. Do not silently diverge from the other build. Resolve implementation details locally when the shared behavior is unaffected.
3. Do not invent product features, games or satirical content beyond SPEC.md. UI text goes in `src/content/uk.ts`. Mascot phrases come from `seed/mascot_phrases.json` (192 phrases).
   Legal texts in `content/legal/` are used **verbatim** (only the `{{…}}` placeholders are substituted). Never rewrite, shorten or "improve" them.
4. Finish every milestone with: lint, typecheck, unit tests, integration tests, build — record actual results. A blocked or skipped check is never a pass. Then write `docs/milestones/<ID>.md` (what was built, how to verify step by step, test results, deviations, open questions, actions required from the owner) and stop.
5. Small, focused commits with conventional messages (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).

## Security invariants (never break these)

- Keep Club chips and tPAT separate. The browser never decides money. Balances change only inside `SECURITY DEFINER` Postgres functions.
- RLS on every table. Players have no INSERT/UPDATE/DELETE on any table.
- `wallet_settle_round` is executable **only** by `service_role`.
- Follow the section 3.2 lock order and hold the profile row FOR UPDATE before any balance change. `CHECK (balance >= 0)`.
- Roles come only from `profiles.role`, never from user metadata.
- `SET search_path = ''` in every `SECURITY DEFINER` function. Helpers live in schema `private`.
- `ledger` and `game_rounds` are append-only except the scoped deletion paths of SPEC §4.3.
- Server RNG: `crypto.getRandomValues` with rejection sampling. No `Math.random` in server paths.
- Slot math is fixed: load strips, paytable and feature tables from `docs/acceptance/slots-2.0-config.json`, keep the RNG draw order of SPEC §6.2, never tune or edit them. The seed-42 checksums must match to the chip.
- Secret keys never in the frontend, never with a `VITE_` prefix, never committed, never printed in logs or chat output.
- No `dangerouslySetInnerHTML`.
- `force` (forced outcomes) works only for `profiles.is_test = true`, checked on the server. Never force a Devnet round. Test accounts never appear in the leaderboard, stats or seasons.
- Authorize new player actions using the current profile and terms per SPEC §3.1.14.

## Environment

- Use the assigned isolated development project. Read configured secrets only from the designated local or platform secret store. List missing variable names only. Never request secrets in chat, including passwords or wallet material.
- Apply schema changes only via `supabase/migrations/*.sql` and `npx supabase db push`. Deploy functions with `npx supabase functions deploy play` and deploy other functions only when in scope. Use only the intended development environment in START_HERE.md. Refuse test runs targeting friends or an unverified environment.
- If your sandbox blocks network access or a command needs credentials you do not have, complete independent local work, record the command and missing dependency, and mark the external check BLOCKED.

## Commands (set up base scripts in M1, feature scripts with their owning milestone)

```
npm run dev            # Vite dev server
npm run build          # production build
npm run lint           # ESLint
npm run typecheck      # tsc --noEmit
npm test               # Vitest unit tests for delivered features
npm run test:int       # Vitest integration tests against the Supabase project
npm run sim:slots      # RTP simulation, writes docs/rtp-report.md
npm run sim:roulette
npm run assets         # optimise assets-src/ → public/assets/
npm run gen:phrases    # seed/mascot_phrases.json → SQL migration
```

## Language

Use English for code, comments, commits and engineering documents, Ukrainian for UI copy and Russian for owner reviews.

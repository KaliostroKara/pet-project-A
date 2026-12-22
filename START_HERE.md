# Патріоти · v1.7

**Revision v1.7.** The owner scheduled one more independent review of this revision before M1. Work starts only when the owner requests a named milestone. No application code, accounts, migrations or releases are part of this specification package. Read [SPEC.md](SPEC.md), [the acceptance cases](docs/ACCEPTANCE.md) and, from W1, [DEVNET.md](docs/DEVNET.md). [REVIEW_RU.md](REVIEW_RU.md) records the latest independent review, evidence and limits. Files under docs/reviews are historical and have no contractual force.

## Who builds what

| Stage | Implementation | Review |
|---|---|---|
| M1–M6 | Codex and Claude Code each build every Club milestone independently | Each reviews the other build after every milestone |
| After M6 | The owner selects one Club build | Retain both reports |
| W1–W3 | The author of the selected build, whichever agent it is | The other agent reviews each W stage |

Both Club builds share the same contracts, fixtures and slot math. A slot build that does not reproduce the SPEC §6.2 checksums to the chip has a defect, whoever wrote it.

## Environments

- Budget ceiling is zero: free tiers only. Check actual account eligibility, free quotas and provider conditions before setup and document missing capacity. No project is provisioned by this package.
- The test wallet network is a configuration value with Solana Devnet as the default in SPEC §1. Keep the published network, consent texts and deployment metadata consistent. The initial legal package is version 1.3 and the separate wallet notice is 1.0.
- During M1–M6 each agent has an independent repository and isolated development data: one eligible EU Supabase project per agent if available, otherwise a local Supabase installation. A local result cannot certify a hosted dependency.
- For the Club release the owner chooses one build after both M6 reports. Prepare the selected project for friends with a clean dataset, owner-controlled admin and no QA data. Keep integration-test credentials and scripts outside the friends deployment. Never wipe an environment that contains friends' data.
- From W1 the live project serves friends only. Run W-stage QA on a separate isolated installation (the second free project or a local stack), with fresh test credentials, mint and worker configuration. Verify the project reference before migrations or test cleanup.
- Before W3 rollout demonstrate an upgrade of the selected M6 schema on a synthetic copy with two seasons, open Club requests, ties and a ledger check before and after. Rehearse disabling the wallet while Club stays usable. Never replace an upgrade with a destructive rebuild.
- Worker budget: an HTTP call every 30 seconds is 86,400 calls in 30 days even while idle. Check the database for due work first. See [free project policy](https://supabase.com/docs/guides/platform/billing-on-supabase), [Edge quotas](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations), [runtime limits](https://supabase.com/docs/guides/functions/limits) and [Cron](https://supabase.com/docs/guides/cron). Recheck at setup.

## What the owner should be able to repeat

| Order | Stage | Demo |
|---:|---|---|
| 1 | M1 | Register with four consents, wait for approval, approve as admin, reload twice and see exactly 10,000 Club chips. Create a QA account with one button and sign in |
| 2 | M2 | Play roulette on a phone. Lose one response, retry the same round and see one debit. Force «зеро» on the QA account |
| 3 | M3 | On the QA account force each slot feature (Бусифікація, Блекаут, Ленд-ліз, Конверти, Острів). Review the cap locally with the recorded trace. Show the seed-42 checksums from SPEC §6.2 matching to the chip |
| 4 | M4 | Club requests, the Major's joke, the satellite bar, every mascot situation |
| 5 | M5 | Close a season ranked by net result, reset and delete a QA account, reconcile the ledger, check stats against SQL |
| 6 | M6 | Repeat the end-to-end trial at 360 px, including error recovery. Record release readiness |
| 7 | W1 | Link a fresh test wallet and receive 10,000 free non-transferable tPAT exactly once, with zero in play |
| 8 | W2 | Deposit 500 tPAT, bet 100 on red, return the remaining balance and verify both receipts |
| 9 | W3 | Devnet slots, season and erasure with wallets, phone wallet QA, then enable the wallet for friends |

Before M4 confirm artwork per SPEC §8.6 (prompts: [docs/art-prompts-v1.6.ru.md](docs/art-prompts-v1.6.ru.md)). Before M6 confirm contact email, region and legal texts. Before W1 check the test wallet on a supported phone and the availability of free Devnet sponsorship.

## Prompts

**Start a milestone** (same text to both agents during M1–M6):

> Read START_HERE.md, SPEC.md, docs/ACCEPTANCE.md and your agent file fully. Implement milestone M_ only, in this repository and its assigned development environment. Follow every *Contract* exactly. Record ambiguities as findings with a minimal example instead of guessing differently from the other build. Finish with lint, typecheck, unit, integration and build results and docs/milestones/M_.md, then stop. Never paste or request secrets.

**Review the other build** (after each milestone):

> Read SPEC.md and docs/ACCEPTANCE.md. Review this repository against milestone M_ and SPEC §3.1, §11, §12. List concrete bugs, security issues and spec deviations with file and line, the broken behavior, the fix and the missing regression test. Mark evidence as observed, absent or blocked. Do not change code.

**W stages** (only the author of the selected build):

> Read docs/DEVNET.md fully in addition to the above. Implement stage W_ only on the isolated QA installation. Stop at the stage report.

## Milestone reports

Record the revision (v1.7), commit, environment alias, PM demo steps, commands, actual results, missing evidence, deviations and rollback. A blocked or skipped check is never a pass. The owner compares builds with SPEC Appendix B. Re-run failed cases on the corrected commit.

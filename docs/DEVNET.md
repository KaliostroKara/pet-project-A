# Devnet wallet contract (v1.7)

**Who builds it.** Only the author of the build selected for the Club release implements W1–W3. The other agent reviews each W stage against this document and SPEC §3.1. Slots on Devnet (W3) reuse the `slots-2.0` engine unchanged; the 5 000 × bet cap applies to both pockets.

**Scope.** The owner wants a wallet, free tokens of no value, deposits, play and returns to the wallet. The joke remains a separate Club button. **Timing:** this document is normative for stages W1–W3, which start only after M6 (the Club casino is already released to friends). Nothing here is built in M1–M6, except the two hooks in SPEC §0.3 (`game_rounds.pocket`, `game_config.wallet_enabled`). The environment plan is in [START_HERE.md](../START_HERE.md#environments). The cluster is an installation setting. Solana Devnet is the current profile. The examples and Ukrainian notices describe that profile. Any owner-selected network change must be reflected in the matching versioned texts before use.

## 1. Player experience

The existing email and admin approval flow remains. Default to Club. Show the selected balance above the bet control and lock the selector until the result is displayed. Changing the selection clears an unsubmitted bet with confirmation. Losing the wallet connection must never cause a switch to Club with a pending bet. Display a clear network warning on the wallet screen. Put all new UI copy into src/content/uk.ts.

| Ukrainian control | Meaning | Effect |
|---|---|---|
| Клубні фішки | Club, satirical dollar display | Existing bonus, admin requests, rank and seasons |
| Тестові токени | Devnet game balance, tPAT | Spend only finalized deposits and game returns |
| Підключити тестовий гаманець | Link a dedicated testing address | Sign a readable message, no transaction |
| Отримати 10 000 tPAT | Free one-time grant to the wallet | Creates no playable credit until a deposit |
| Внести tPAT | Move test units into play | Burn wallet units and credit the same integer amount once |
| Повернути tPAT у гаманець | Move available units back | Debit the Devnet purse and mint the same number to the linked address |
| Вивести на ЗСУ | Club joke only | Confirm «Це жарт. Спишуться лише клубні фішки. Переказу не буде.» No wallet call |

Show «Тільки Solana Devnet. Токени безкоштовні й не мають грошової цінності.» before linking. Label separate figures «У гаманці», «У грі» and «В обробці». Show the pending amount only once. When confirmation is delayed show «Очікуємо підтвердження» and an operation status link. On cancellation stay in the current mode. Never ask for a seed phrase, private key, token approval over unrelated assets or a payment.

### Numerical acceptance example

All amounts are integers. After a one-time grant, a player deposits 500, bets 100 on red, and returns all available tPAT. A winning red bet pays **200 including the stake**. The number 7 is a deterministic fixture in isolated tests. A live Devnet round always draws normally.

| Event | External tPAT | Playable tPAT | Pending return | Club |
|---|---:|---:|---:|---:|
| Free grant complete | 10,000 | 0 | 0 | 10,000 |
| Deposit finalized | 9,500 | 500 | 0 | 10,000 |
| Stake recorded | 9,500 | 400 | 0 | 10,000 |
| Result 7, gross return 200 | 9,500 | 600 | 0 | 10,000 |
| Return reserved | 9,500 | 0 | 600 | 10,000 |
| Mint finalized, receipt recorded | 10,100 | 0 | 0 | 10,000 |
| Same return request repeated | 10,100 | 0 | 0 | 10,000 |

The stake and payout are two entries in one atomic round. For number 0 the player keeps 400 in play and returns it to finish with 9,900 in the wallet. A definitive return failure restores 600 to play in the red example. A timeout leaves the hold in place. Club stays at 10,000. For a full deposit of 10,000 the same bet leaves 10,100 or 9,900 in play before return.

External holdings are read from the network. During finality lag label each snapshot with its freshness. Never sum external, pending and playable as a single guaranteed total. Keep the two isolated currency labels visible.

## 2. Asset and trust boundaries

- Network: Solana Devnet. The cluster is a configuration value (`DEVNET_RPC_URL` + `DEVNET_GENESIS_HASH`, §7.3), not hard-coded. One Token-2022 mint per installation, zero decimals and NonTransferable at creation. The server accepts only the configured cluster and mint: any other mint is rejected even when the ticker matches (protection against look-alike tokens). A holder can burn tokens outside this app, but only an authorized matching deposit can earn game credit.
- The project issues free tPAT. The project’s free Devnet SOL covers transaction fees and any required account funding in the approved templates. Fund the isolated project fee payer via a free [Devnet faucet](https://faucet.solana.com/). Sponsor the allowed templates so friends need no purchase or fee balance. If sponsorship is unavailable pause new operations with a retry message.
- Verify the RPC endpoint and independently configured expected cluster genesis hash. Pin the mint, decimals, extensions, token program and authority on boot and before signing. Never let clients supply an RPC, cluster, token program, mint or return destination. When the wallet exposes a network, reject an incompatible selection. Server checks remain mandatory regardless of wallet UI.
- The server holds the project’s Devnet mint authority and fee payer credentials, stored as described in §7.2, strictly outside the client and repository. Do not use keys from another environment. The browser signs only as the linked player. Use an authenticated wallet adapter with message and transaction signing. Validate support on a phone in W1.
- Use server-generated templates only. Exact checks cover signer set, instructions, programs, fee payer, source account, destination account, amount, recent blockhash and opaque operation reference. Reject extra instructions. Do not sponsor an arbitrary client transaction. Never put email, username, profile ID or session data in a transaction.
- The game engine never calls a blockchain RPC. Randomness, paytables, limits, cooldown and one-round settlement remain server-side. A network receipt proves a token operation. It does not prove the random result of a round.

## 3. State and accounting

Start W1 with an isolated QA installation. The default for a new deployment is wallet disabled until configuration passes. W1 schema includes the following objects. Apply RLS, empty search paths, schema-qualified names, explicit grants and the append-only patterns from SPEC §3.1. Revoke direct writes from players including admins. Return only the authenticated user’s sanitized view through authorized endpoints.

| Record | Required fields and constraints |
|---|---|
| private.wallet_bindings | user_id PK, public_key unique, cluster, linked_at, wallet_notice_version, notice_at. One address per user and one user per address. No self-service reassignment (admin only) |
| private.wallet_challenges | id UUID, user_id, session fingerprint, public_key, origin, cluster, purpose, notice_version, normalized intent, message_hash, random nonce unique, expires_at, consumed_at. Bind the originating verified session without storing a raw token. Lifetime 5 minutes, single use |
| private.token_operations | id UUID, user_id, request_id, immutable intent, kind grant/deposit/return, integer amount > 0, cluster, mint, public_key snapshot, state, signature, opaque reference, blockhash expiry, timestamps, failure code, lease_owner, lease_generation, lease_until. Unique (user_id, request_id), unique (cluster, signature) when present. One active operation per user including prepared, queued, submitted and review, enforced atomically. Keep one account-level lock across admission and eligibility checks. Enforce two separate grant constraints per installation, one per user and one per wallet address, across in-flight and successful grants. A definitive failure frees the reservation. Address changes cannot reset a completed user grant while records exist. Do not retain a deleted identity solely to prevent future grants. After erasure use manual approval on a new registration per owner decision D3 |
| private.token_outbox | operation_id PK, signed transaction bytes under §7.4, signature, expiry height, retry count and next attempt. Commit the signature and the exact authorized payload before first broadcast. Delete secret-bearing payloads after final resolution |
| private.token_events | Append-only state transitions by operation, time, reason and actor. Never log private keys, raw signatures of auth challenges, or signed transaction bytes |

W2 adds the following records and fields.

| Record | Required fields and constraints |
|---|---|
| private.devnet_accounts | user_id PK, balance bigint default 0 check >= 0, independent streaks for each game. Pending returns are already deducted |
| private.devnet_ledger | id identity, user_id, kind, signed amount, balance_after, round_id or operation_id, created_at. Exactly one source is present. Use separate uniqueness for (round_id, kind) on non-null rounds and (operation_id, kind) on non-null operations. Check source ownership and amount. A null alternate source must not permit duplicate entries. Append only except controlled erasure. Kind is deposit, bet, win, return_hold or return_release |
| public.game_rounds | `pocket` already exists since M1 (SPEC §4.1). Keep the cross-pocket unique key (user_id, request_id). Add explicit pocket filtering to every Club query that does not have it yet |
| public.profiles | Original balance, streaks, bonus, satirical withdrawal total and ranks remain Club only. Share the profile lock, terms and cooldown across both modes |

**Settlement.** Extend the service-only wallet_settle_round in SPEC §5.2 to dispatch on the normalized request pocket. Keep a single game engine. The original play endpoint takes optional pocket = club or devnet, default club for a fresh action only. Keep the original pocket immutable on recovery. Return the pocket and its balances. The server locks the profile, checks status and terms, checks binding and restrictions for Devnet, then locks its purse. Order all writes consistently. Check the replay key under lock before mutable limits. Evaluate a single round, insert the correct ledger records, update the pocket and streaks in one database transaction. No fallback between purses. Reserve capacity for any possible release of a held return and any admitted deposit credit when checking the maximum safe resulting balance. The held amount is never spendable. A queued admission cannot be rendered unpostable by a concurrent win.

**Independent checks.** The sum of Club ledger entries equals profiles.balance. The sum of Devnet entries equals the Devnet playable balance. Empty sums are zero. For a settled deposit expect exactly one credit. For a successful return expect one negative hold and no release. For a definitively failed reserved return expect one hold and one equal release. For an unresolved return expect one hold and no release. Neither grant nor successful mint confirmation changes playable balance. Audit operations against finalized receipts separately. Arbitrary wallet holdings cannot serve as the ledger because a player can discard tokens.

**Scope of controls.** No direct Devnet adjustments, bonus, joke debit, season reset, rank or Club stats. Devnet rounds must have a separate history filter. QA accounts and forced outcomes are limited to Club. In an isolated QA installation use an approved, ordinary, non-forced account and a separate mint for real Devnet tests. Automated fixtures never count as live receipts.

## 4. Edge API and recovery

Use POST /functions/v1/devnet with an authenticated user JWT and the same origin policy as play. Derive the user id on the server. Enforce approved status, current terms, separate wallet notice acceptance, operation limits and a linked address before new balance operations. Issues in wallet access must leave Club functional. For challenge and link, verify the actor, allowed origin, session, purpose, notice version and stored single-use intent. New balance operations additionally require a current binding. A renewal on the same address is possible even when the old notice is stale. Keep actor and operation ownership checks for reads independently of the wallet flag. Use a private, service-only internal worker for broadcasting and reconciliation. No client invocation may supply a settlement result.

| Action | Input after authentication | Success |
|---|---|---|
| challenge | publicKey, purpose, noticeVersion. Require all four wallet acknowledgements for link or renewed consent. For a return also bind amount and requestId | challengeId, exact readable message with domain, origin, configured cluster, public key, purpose, notice version, random nonce and expiry. For returns also show the exact integer tPAT amount, bound destination, mint and requestId inside the signed bytes |
| link | challengeId, signature | verify the exact message and originating session, consume nonce and persist the notice in one commit. Same key with a fresh proof can renew a notice without resetting eligibility. Return publicKey |
| grant | requestId | issue 10,000 tPAT once to the linked wallet via the durable queue |
| prepare_deposit | requestId, amount | operationId, inspectable unsigned burn template, expiry. No credit |
| sign_deposit | operationId, walletSignedTransaction | verify matching signature and intent, add isolated sponsor signature, persist then broadcast |
| return | requestId, amount, challengeId, signature | verify fresh return intent, reserve once, enqueue a mint to the stored address |
| cancel_deposit | operationId | cancel only a prepared deposit without sponsor signature or broadcast, then return the operation state |
| status | operationId or original requestId, exactly one | own operationId, state, kind, amount, public transaction id if sent, updatedAt and balances |
| balances | none | linked address, external tPAT with freshness, playable tPAT, pending return, Club balance separately and any active operation id for recovery |

For token actions compare immutable (kind, server identity, installed mint, verified address, amount, requestId) before consuming proofs. Return an existing operation to its authorized owner on exact retry. A fresh submission consumes its challenge in the same transaction as binding or admission, strictly before expiry. At the five-minute boundary reject unused proofs. For an exact authorized retry of an admitted operation, return the original receipt even after expiry. Link proofs are single-use. On a lost link response check the existing binding via balances before prompting again. Compare the same request before consuming a second nonce or creating a second reservation. A changed intent under that ID returns HTTP 409 request_conflict. Amounts are whole, positive, safe integers within source funds and protocol bounds. Keep sponsor quotas configurable per user and globally. Enforce one active token operation per user. Return 400 for invalid payload, 401 for unauthenticated, 403 for access or proof failure, 409 for conflicts or insufficient funds, 429 for throttling and 503 for temporary chain unavailability. Provide a stable operation id when work was accepted.

1. **Grant.** Create an operation, reserve grant eligibility transactionally and issue to the linked Token-2022 associated account. Only the exact grant or return template may initialize the canonical associated token account for the pinned program, mint and linked owner. Both use idempotent creation when needed. A return never grants starter tokens. A missing account is not authority to change the destination. Persist a signed payload before submission. Record the receipt. An error or refresh cannot grant twice.
2. **Deposit.** The wallet signs a burn of the project token for the selected amount. The sponsor signs last. The browser cannot broadcast without it. Verify the full finalized transaction on the pinned cluster with a successful result, exact burn, owner, mint, source delta, program and operation reference. In one DB transaction consume the receipt, credit the ledger once and mark settled. No credit for an unrecognized burn.
3. **Return.** Verify the signed amount and bound destination. In one DB transaction lock, check funds, write return_hold and the durable operation. The worker obtains an exclusive lease and persists the signed mint transaction before submitting. Only persisted bytes can ever be broadcast. At successful finalization verify the associated account and exact mint delta, then mark settled without another debit. Release the hold exactly once only after proving failure or cancellation before broadcast. Prevent a worker from signing a cancelled record.
4. **Uncertainty.** Sequence prepared, queued, submitted, settled. Start at queued for grants and returns. Use failed for definitive failures and review for ambiguous ones. Player status lookup is scoped to the initiating user. An offline client keeps its pending action kind and id. A miss in status is inconclusive. Do not use Club non-execution markers for token requests. Administrative diagnostics are separate. Re-submit only the same signed bytes while valid. On timeout, restart, expired blockhash or missing RPC history, reconcile by signature before deciding anything. Never mint again or refund solely because a response was lost. Status must come from durable records even with the RPC offline. Mark the external figure stale or unknown. Do not display zero as a replacement for missing data. Schedule recovery independently of the browser. A second worker must respect a lease and compare-and-set state. A missing network result alone is not proof of failure.
5. **Recovery drill.** Pause new wallet operations on a mint mismatch, reset, exhausted fee balance or untrusted endpoint. Keep existing records, reconcile in-flight signatures and expose unresolved items to the operator. Do not change the network or replace the mint automatically: both change only through configuration by the owner. Never reconstruct credits from client balances. A replacement installation cannot inherit an unresolved operation or issue against an old receipt by ticker alone. A Devnet reset may require a new documented test installation. Keep Club isolated.

### 4.1. State transitions and release boundaries

| Persisted state | Allowed next step | Effect on playable amount |
|---|---|---|
| prepared | W2 deposit awaiting a player signature. Cancel or expire to failed before any sponsored payload exists, or atomically persist the authorized payload and move to queued | None |
| queued | Grant or return awaits signing, or a sponsored deposit is durable. Store the exact signed bytes before submission. Enter submitted before attempting the network call | A return hold was created once at admission. The outbox row may not yet exist for an unsigned mint |
| submitted | Reconcile by signature. Resubmit only the same still-valid bytes. Move to settled, proven failed or review | Never release on timeout |
| review | Unknown outcome. Reconcile to settled or proven failed with evidence. Remain active until resolved | Keep any hold |
| settled | Terminal. Return existing status on authorized retry | One credit for deposit. No extra movement on grant or return |
| failed | Terminal. Include the failure code and allow a new intent with a fresh id when safe | Release an existing return hold exactly once. No credit on failed grant or deposit |

Preparation expires at the stored server deadline or loss of blockhash validity, whichever comes first. Cancellation, signing and expiry serialize on the same operation after the profile and purse locks. Commit authorized bytes, signature and queued state atomically. A late cancellation cannot mark a sendable payload failed. Once an operation may have been sent, neither cancellation nor expiry proves failure. If a signed deposit response is lost, use status before asking for another signature. An expired untouched preparation cannot block the user permanently. Define prepared deadlines in the response. A second active operation with a different key returns 409 `operation_pending` and the owner's existing operation id.

The flag is installation-specific. Run reconciliation independently of the public flag. Claiming a lease alone does not authorize signing. When off, deny new links, grants, deposits, returns and Devnet plays. Keep read-only owner status and authorized reconciliation for previously admitted work. Already submitted operations are reconciled even if the player is later blocked. Do not initiate new signing for a suspended player. Under the operation lock, recheck the lease generation, actor eligibility, network identity, binding, stage and flag before persisting a newly signed payload. If eligibility has been lost before any broadcast, cancel only after excluding all other senders, then release any return hold once. If status is submitted or uncertain, verify the existing signature and never assume cancellation. While disabled, keep monitoring sent work without initiating another send. Prevent broadcasting during a cluster or mint mismatch. No silent transfer to Club.

At W1 the authenticated configuration exposes wallet_enabled, active W stage and wallet_notice_version. W1 is link, notice, grant, balances and status in isolated QA. No playable purse yet. W2 adds deposit, return, cancel and roulette. W3 adds slots and completes rollout checks. A real W3 spin cannot be forced. Use the supplied isolated feature fixture to examine free spins and a separate unforced live test for the integration. At every stage reject unsupported actions on the server. Use a service-controlled stage setting in addition to the feature flag. A replay lookup for an already completed action does not initiate a new one. Expose current feature availability and notice version through the authenticated configuration from W1. If wallet-specific support is unavailable keep Club working.

A linked wallet change requires a documented admin review. Pause pending work first, resolve operations against their original address, require proof of the new address and check its uniqueness. Recheck the stored address and original operation intent under lock. Do not move a pending return or grant another starter balance. Do not change the address with a nonzero balance. Escalate lost access with a balance for owner decision. No automated reassignment in this revision.

## 5. Acceptance register

| ID | First stage | Evidence required |
|---|---|---|
| W01 | W1 | With Devnet disabled, Club works. A different genesis hash, program, authority or mint blocks signing before the wallet prompts |
| W02 | W1 | Verify one fresh proof. Reuse, expiry, other origin, other session and changed address fail. Concurrent binding to a second account fails |
| W03 | W1 | Grant once despite two concurrent requests and a reload. Exactly 10,000 appear externally and zero in play. A peer transfer fails. An updated wallet notice requires fresh acceptance but cannot issue a second grant |
| W04 | W1 | Decline connection or signature on a phone. Retry cleanly. No seed phrase, fee purchase or unapproved action. Fees come from the test sponsor |
| W05 | W1 | An unapproved, blocked, outdated, QA or unauthenticated account cannot initiate an operation or read another player’s details |
| W06 | W2 | Deposit 500. Delay finality, replay receipt in parallel and reload. Credit exactly 500 once. Wrong signer, mint, network, delta, instruction or unrelated burn gives zero. Exercise expiry, cancellation, signing races and a second attempt |
| W07 | W2 | Bet 100 on red. Deterministic offline fixtures give 600 on 7, 400 on 0 or 2. Live game accepts no force. Repeated request id is harmless. Club stays 10,000. Verify final external balances of 10,100 and 9,900 in the paired return fixtures |
| W08 | W2 | Return the available amount to the verified wallet only. Simultaneous bet and return cannot overspend. No second debit or duplicate mint on retry |
| W09 | W2 | Stop the worker after broadcast before recording success, then restart. No second issue. Timeout preserves the hold. Proven failure releases once. Test fee depletion, a second worker, worker loss before signing, and resumption while disabled |
| W10 | W2 | Club adjustments, daily credit and the joke never fund Devnet. Repeat via the real buttons, checking zero wallet requests on the joke path |
| W11 | W3 | An isolated deterministic slot fixture including free spins settles through one pocket only. Separately run an unforced Devnet round. Replay never grants a second payout |
| W12 | W3 | Close a season, query stats and erase an account. Preserve unrelated balances, finish outstanding operations and clear app-side identifying links. Reconcile both ledgers |

## 6. Before enabling the wallet for friends

The legal texts v1.3 in `content/legal/` already cover the test wallet: separate controls, Devnet only, public wallet and transaction identifiers, the RPC provider, purposes, retention and the limits of deletion. The wallet notice that a player accepts before linking is `content/legal/wallet-notice.uk.md` (stored as `wallet_notice_version` on the binding). Before setting `wallet_enabled = true` for friends: fill `{{RPC_PROVIDER}}`, check every statement still matches the implementation, and if anything changed advance `terms_version` so players re-accept. For internal wallet QA use dedicated test identities.

Before account erasure freeze the profile and resolve every active state. Safely cancel an untouched preparation. Verify queued, submitted and review items before deleting evidence. Remove app-side links, private wallet data, outbox and personal records under the controlled erasure flow in the correct foreign-key order. Do not promise to erase public network history. Keep only anonymous totals where appropriate. Document how disconnected wallets, unresolved operations and network resets are supported.

## 7. Infrastructure decisions

### 7.1. Background worker

- Edge Function `devnet-worker`, deployed with `verify_jwt = false`. It accepts a request only with header `X-Worker-Secret` equal to the secret `DEVNET_WORKER_SECRET` (constant-time comparison), otherwise 401.
- Scheduled by **Supabase Cron** (`pg_cron` + `pg_net`) every 30 seconds. Each tick performs a database-only check for due work including unsigned grants, outstanding signatures and expired leases. Skip HTTP if none is due. If work is due use `net.http_post` to the function URL. The worker secret for the cron job is stored in **Supabase Vault**, never in the migration file.
- Each run claims up to 10 due operations under short database transactions. Store lease owner, generation and expiry on the operation itself, including before any outbox row exists. Each subsequent write must match the lease generation. Stop before 100 s of wall time and enforce a separate measured CPU limit. After lease expiry reconcile any saved signature first. Never issue a different payload to replace one with unknown status.
- The `devnet` function may additionally trigger the worker right after enqueueing (fire-and-forget) to cut latency. Cron provides the retry path. Alert on a stale heartbeat. Idle ticks update the scheduler heartbeat separately from successful worker runs.
- Health: `admin` diagnostics show last successful run, queue length by state, oldest pending operation, fee-payer SOL balance.

### 7.2. Keys

- Two Solana keypairs per installation, generated at W1 setup by a script in `scripts/devnet-setup.ts`: **mint authority** and **fee payer**. Never reused across installations or environments.
- Stored only as Edge Function secrets `DEVNET_MINT_AUTHORITY_KEY` and `DEVNET_FEE_PAYER_KEY`. Never in the database, repository, logs, client bundle or chat.
- Supabase function secrets are visible to every function in the project, so isolation is enforced in code: only `supabase/functions/_shared/devnet/signer.ts` reads them, and only `devnet` and `devnet-worker` import that module. Test the import boundary and confirm other functions never log the environment. This convention does not isolate a compromised function from project-wide secrets.
- The fee payer holds only free faucet SOL. Compromise drill: pause (`wallet_enabled = false`), create a new mint and fee payer, document the reset; Club is unaffected.

### 7.3. RPC

- One server-side endpoint in secret `DEVNET_RPC_URL` (it may contain a provider key). QA may use the public Devnet endpoint. For friends use a provider's free Devnet plan chosen at W1 setup, and put its name into `src/content/site.ts` → `RPC_PROVIDER` for the privacy policy.
- Expected genesis hash in `DEVNET_GENESIS_HASH`, checked on boot and before every signing (W01).
- The browser never calls an RPC endpoint of ours. It builds no transactions: it only asks the wallet to sign server-generated templates. Balances come from the `balances` action.

### 7.4. Outbox data

- `private.token_outbox` stores signed transaction bytes **without extra encryption**: the table is in the non-exposed `private` schema with no grants, the bytes contain signatures but no private keys, and they are deleted after final resolution.
- Keep the database tables private. Use narrowly scoped service-only operations. Never echo transaction bytes into logs or analytics.

### 7.5. Evidence boundaries

Test both orders of expiry versus signing, cancellation versus signing and old versus new worker lease. A worker can claim in a short transaction, then release its locks before server work. Each later write follows SPEC §3.2 and compares the lease generation again. Do not hold a database lock during a network request. A submitted transaction can have reached the network even if the process never got a reply. Check the finalized transaction on the configured cluster before posting a result. A null response alone is not a failure.

A player may close an empty token account after a full deposit. A successful return may recreate only that same canonical account. Prove a single mint and a single hold even on retry. If sponsor funding is unavailable before admission, leave playable funds untouched. If processing is already in flight, retain its evidence and resolve it as above.

## Technical references

- [Solana clusters](https://solana.com/developers/docs/references/clusters) and [free test SOL](https://solana.com/developers/cookbook/development/airdrops-and-faucets)
- [Non-transferable Token-2022 mints](https://solana.com/developers/docs/tokens/extensions/non-transferrable-tokens)
- [Message signing and verification](https://solana.com/developers/docs/frontend/messages-and-auth)
- [Cluster identity](https://solana.com/developers/docs/rpc/http/getgenesishash), [submission](https://solana.com/developers/docs/rpc/http/sendtransaction) and [finalized receipts](https://solana.com/developers/docs/rpc/http/gettransaction)
- [Supabase Edge authorization](https://supabase.com/docs/guides/functions/auth-headers)
- [Scheduling Edge Functions with pg_cron](https://supabase.com/docs/guides/functions/schedule-functions)

- [Token account closure](https://solana.com/docs/tokens/basics/close-account) and [associated accounts](https://solana.com/docs/tokens/basics/create-token-account)

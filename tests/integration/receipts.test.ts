import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, cleanUp, createUser, db, failure, fund, ledgerOf, one, sql, success, unreconciled, type TestUser } from './support.ts';

let admin: TestUser;
beforeAll(async () => {
  admin = await createUser({ role: 'admin', balance: 10_000 });
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const adjust = (target: string, amount: number, id: string, comment = 'корекція', by = admin) =>
  by.client.rpc('admin_adjust_balance', { p_user: target, p_amount: amount, p_comment: comment, p_request_id: id });
const receipt = (user: TestUser, id: string, resolve = false, kind = 'club') =>
  user.client.rpc('get_club_receipt', { p_request_id: id, p_kind: kind, p_resolve: resolve });
const audits = (target: string) =>
  sql<{ payload: Record<string, unknown> }>("select payload from public.admin_log where target_user = $1 and action = 'admin_adjust_balance'", [target]);

describe('admin_adjust_balance', () => {
  it('applies one credit and one audit entry over repeats (A05)', async () => {
    const user = await createUser({ balance: 10_000 });
    const id = randomUUID();
    expect(await success(adjust(user.id, 300, id))).toEqual({ balance: 10_300 });
    expect(await success(adjust(user.id, 300, id))).toEqual({ balance: 10_300 });
    expect(await success(adjust(user.id, 300, id))).toEqual({ balance: 10_300 });
    expect(await failure(adjust(user.id, 301, id))).toBe('request_conflict');
    expect(await failure(adjust(user.id, 300, id, 'інша причина'))).toBe('request_conflict');
    expect(await failure(adjust(admin.id, 300, id))).toBe('request_conflict');
    expect(await balanceOf(user.id)).toBe(10_300);
    expect(await audits(user.id)).toHaveLength(1);
    expect(await success(adjust(user.id, 300, randomUUID()))).toEqual({ balance: 10_600 });
    expect(await audits(user.id)).toHaveLength(2);
  });

  it('serializes parallel identical requests', async () => {
    const user = await createUser({ balance: 1_000 });
    const id = randomUUID();
    const results = await Promise.all(Array.from({ length: 6 }, () => success(adjust(user.id, 50, id))));
    expect(results).toEqual(Array(6).fill({ balance: 1_050 }));
    expect(await balanceOf(user.id)).toBe(1_050);
  });

  it('keeps the admin and the comment out of the player-visible history', async () => {
    const user = await createUser();
    await success(adjust(user.id, 200, randomUUID(), 'приватна нотатка'));
    const row = await one('select id, created_by, comment from public.ledger where user_id = $1', [user.id]);
    expect(row.comment).toBeNull();
    expect(row.created_by).not.toBeNull();
    expect(row.created_by).not.toBe(admin.id);
    expect(await one('select actor_id, comment from private.ledger_attribution where ledger_id = $1', [row.id]))
      .toEqual({ actor_id: admin.id, comment: 'приватна нотатка' });
    expect(JSON.stringify(await audits(user.id))).not.toContain('приватна');
  });

  it('allows an adjustment of the own balance and marks it', async () => {
    const before = await balanceOf(admin.id);
    expect(await success(adjust(admin.id, 40, randomUUID()))).toEqual({ balance: before + 40 });
    expect((await audits(admin.id)).at(-1)!.payload).toMatchObject({ self: true, amount: 40 });
  });

  it('validates amount, comment, key and funds', async () => {
    const user = await createUser({ balance: 100 });
    expect(await failure(adjust(user.id, 0, randomUUID()))).toBe('invalid_input');
    expect(await failure(adjust(user.id, 5, randomUUID(), '   '))).toBe('invalid_input');
    expect(await failure(admin.client.rpc('admin_adjust_balance', { p_user: user.id, p_amount: 5, p_comment: 'x', p_request_id: null }))).toBe('invalid_input');
    expect(await failure(adjust(user.id, -101, randomUUID()))).toBe('insufficient_funds');
    expect(await failure(adjust(user.id, Number.MAX_SAFE_INTEGER, randomUUID()))).toBe('invalid_input');
    expect(await failure(adjust(randomUUID(), 5, randomUUID()))).toBe('not_found');
    expect(await success(adjust(user.id, -100, randomUUID()))).toEqual({ balance: 0 });
  });

  it('credits only an eligible target and never touches a frozen one', async () => {
    const user = await createUser({ status: 'pending', balance: 100 });
    expect(await failure(adjust(user.id, 10, randomUUID()))).toBe('not_approved');
    await sql("update public.profiles set status = 'approved', terms_version = '1.2' where id = $1", [user.id]);
    expect(await failure(adjust(user.id, 10, randomUUID()))).toBe('terms_required');
    await sql("update public.profiles set status = 'blocked' where id = $1", [user.id]);
    expect(await success(adjust(user.id, -10, randomUUID()))).toEqual({ balance: 90 });
    await sql("update public.profiles set erasure_state = 'requested' where id = $1", [user.id]);
    expect(await failure(adjust(user.id, -10, randomUUID()))).toBe('erasure_pending');
  });

  it('survives two admins crediting each other at once', async () => {
    const second = await createUser({ role: 'admin', balance: 10_000 });
    const first = await createUser({ role: 'admin', balance: 10_000 });
    await Promise.all(Array.from({ length: 8 }, (_, i) => success(
      i % 2 ? adjust(second.id, 300, randomUUID(), 'x', first) : adjust(first.id, 300, randomUUID(), 'x', second))));
    expect(await balanceOf(first.id)).toBe(11_200);
    expect(await balanceOf(second.id)).toBe(11_200);
  });
});

describe('withdraw', () => {
  const withdraw = (user: TestUser, amount: unknown, id: string) =>
    user.client.rpc('withdraw', { p_amount: amount, p_request_id: id });

  it('debits once per request id', async () => {
    const user = await createUser({ balance: 10_100 });
    const id = randomUUID();
    expect(await success(withdraw(user, 300, id))).toEqual({ amount: 300, balance: 9_800 });
    await fund(user.id, 50);
    // A replay returns the original result, not the live balance.
    expect(await success(withdraw(user, 300, id))).toEqual({ amount: 300, balance: 9_800 });
    expect(await failure(withdraw(user, 200, id))).toBe('request_conflict');
    const debits = (await ledgerOf(user.id)).filter((l) => l.type === 'withdraw');
    expect(debits).toMatchObject([{ amount: -300, balance_after: 9_800 }]);
    expect(debits[0]!.season_id).not.toBeNull();
    expect(await one('select total_withdrawn from public.profiles where id = $1', [user.id])).toEqual({ total_withdrawn: '300' });
  });

  it('checks amount and funds (test 14 on the RPC)', async () => {
    const user = await createUser({ balance: 9 });
    expect(await failure(withdraw(user, 10, randomUUID()))).toBe('insufficient_funds');
    for (const bad of [0, -5, null]) expect(await failure(withdraw(user, bad, randomUUID())), String(bad)).toBe('invalid_input');
    expect(await success(withdraw(user, 9, randomUUID()))).toEqual({ amount: 9, balance: 0 });
  });

  it('never overdraws under parallel requests', async () => {
    const user = await createUser({ balance: 1_000 });
    const results = await Promise.all(Array.from({ length: 8 }, () => withdraw(user, 300, randomUUID())));
    expect(results.filter((r) => !r.error)).toHaveLength(3);
    expect(results.filter((r) => r.error).map((r) => r.error!.message)).toEqual(Array(5).fill('insufficient_funds'));
    expect(await balanceOf(user.id)).toBe(100);
  });

  // Finding F-01: the cast happens before the function runs, so the contract code is unreachable.
  it('returns the Postgres cast error for a fractional amount', async () => {
    const user = await createUser({ balance: 100 });
    const { error } = await withdraw(user, 1.5, randomUUID());
    expect(error!.code).toBe('22P02');
    expect(await balanceOf(user.id)).toBe(100);
  });
});

describe('request_deposit', () => {
  const deposit = (user: TestUser, amount: number, id: string) =>
    user.client.rpc('request_deposit', { p_amount: amount, p_request_id: id });

  it('keeps one pending request and replays its receipt (test 13 on the RPC)', async () => {
    const user = await createUser();
    const id = randomUUID();
    const first = await success(deposit(user, 500, id));
    expect(first).toMatchObject({ amount: 500, status: 'pending' });
    expect(await success(deposit(user, 500, id))).toEqual(first);
    expect(await failure(deposit(user, 600, id))).toBe('request_conflict');
    expect(await failure(deposit(user, 500, randomUUID()))).toBe('already_pending');
    // The receipt keeps naming the original request after its review.
    await sql("update public.deposit_requests set status = 'rejected' where user_id = $1", [user.id]);
    expect(await success(deposit(user, 500, id))).toEqual(first);
    expect(await balanceOf(user.id)).toBe(0);
  });

  it('enforces the configured limits', async () => {
    const user = await createUser();
    for (const amount of [99, 100_001, 0, -100]) expect(await failure(deposit(user, amount, randomUUID()))).toBe('invalid_input');
    await success(deposit(user, 100_000, randomUUID()));
  });
});

describe('get_club_receipt', () => {
  it('reads without writing and resolves a miss for good', async () => {
    const user = await createUser({ balance: 500 });
    const id = randomUUID();
    expect(await success(receipt(user, id))).toBeNull();
    expect(await sql('select 1 from private.club_receipts where actor_id = $1', [user.id])).toEqual([]);
    const marker = { action: 'not_applied', result: { status: 'not_applied' } };
    expect(await success(receipt(user, id, true))).toEqual(marker);
    expect(await success(receipt(user, id, true))).toEqual(marker);
    // The late original must not execute.
    expect(await failure(user.client.rpc('withdraw', { p_amount: 100, p_request_id: id }))).toBe('request_conflict');
    expect(await balanceOf(user.id)).toBe(500);
    expect(await success(receipt(user, id))).toEqual(marker);
  });

  it('gives exactly one outcome when resolution races the command', async () => {
    const user = await createUser({ balance: 10_000 });
    for (let i = 0; i < 12; i++) {
      const id = randomUUID();
      const before = await balanceOf(user.id);
      const [command, resolved] = await Promise.all([
        user.client.rpc('withdraw', { p_amount: 10, p_request_id: id }),
        success<{ action: string }>(receipt(user, id, true)),
      ]);
      if (resolved.action === 'withdraw') expect(command.error).toBeNull();
      else expect(command.error?.message).toBe('request_conflict');
      expect(await balanceOf(user.id)).toBe(resolved.action === 'withdraw' ? before - 10 : before);
    }
  });

  it('returns the original action and result to its owner only', async () => {
    const user = await createUser({ balance: 500 });
    const stranger = await createUser();
    const id = randomUUID();
    await success(user.client.rpc('withdraw', { p_amount: 100, p_request_id: id }));
    expect(await success(receipt(user, id))).toEqual({ action: 'withdraw', result: { amount: 100, balance: 400 } });
    expect(await success(receipt(stranger, id))).toBeNull();
  });

  it('shows an admin receipt only to a current admin', async () => {
    const former = await createUser({ role: 'admin' });
    const user = await createUser();
    const id = randomUUID();
    await success(adjust(user.id, 10, id, 'x', former));
    expect(await success(receipt(former, id))).toEqual({ action: 'admin_adjust_balance', result: { balance: 10 } });
    await sql("update public.profiles set role = 'player' where id = $1", [former.id]);
    expect(await failure(receipt(former, id))).toBe('forbidden');
  });

  it('returns a settled game round under the game kind', async () => {
    const user = await createUser({ balance: 900 });
    const id = randomUUID();
    const round = await one(`insert into public.game_rounds
      (user_id, game, request_id, request_payload, rules_version, season_id, bet, payout, outcome)
      values ($1, 'roulette', $2, '{}', 'roulette-1.0', (select id from public.seasons where ended_at is null), 100, 0, '{"number": 0}')
      returning id`, [user.id, id]);
    await sql('update public.profiles set lose_streak_roulette = 3 where id = $1', [user.id]);
    expect(await success(receipt(user, id, true, 'game'))).toEqual({
      action: 'game',
      result: { replayed: true, round_id: round.id, pocket: 'club', outcome: { number: 0 }, balance_before: null, balance_after: 900, lose_streak: 3 },
    });
    expect(await success(receipt(user, id, false, 'club'))).toBeNull();
  });

  it('rejects an unknown kind', async () => {
    expect(await failure(receipt(admin, randomUUID(), true, 'devnet'))).toBe('invalid_input');
  });
});

it('leaves every ledger reconciled', async () => {
  expect(await unreconciled()).toEqual([]);
});

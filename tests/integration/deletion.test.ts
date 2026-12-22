import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { balanceOf, cleanUp, createUser, db, failure, fund, invoke, ledgerOf, one, play, round, service, sql, success, unreconciled, type TestUser } from './support.ts';

let admin: TestUser;
beforeAll(async () => { admin = await createUser({ role: 'admin', balance: 10_000 }); });
afterAll(async () => {
  await cleanUp();
  await db.end();
});

async function qa(balance = 0): Promise<TestUser> {
  const user = await createUser({ balance });
  await sql('update public.profiles set is_test = true where id = $1', [user.id]);
  return user;
}
const reset = (user: string, clear = false, requestId: string = randomUUID()) =>
  admin.client.rpc('admin_reset_player', { p_user: user, p_request_id: requestId, p_clear_history: clear });
const remove = (userId: string, reason = 'test_cleanup', by = admin) => invoke('admin-users', by, { action: 'delete_user', userId, reason });
const count = async (table: string, user: string) => Number((await one<{ n: string }>(`select count(*) as n from ${table} where user_id = $1`, [user])).n);

describe('admin_reset_player (test 18)', () => {
  it.each([[12_345, -2_345], [40, 9_960]])('brings %i to the floor with one entry', async (balance, delta) => {
    const user = await createUser({ balance });
    await sql('update public.profiles set lose_streak_slots = 7, lose_streak_roulette = 2 where id = $1', [user.id]);
    const requestId = randomUUID();
    expect(await success(reset(user.id, false, requestId))).toEqual({ balance: 10_000 });
    expect(await success(reset(user.id, false, requestId))).toEqual({ balance: 10_000 });
    expect((await ledgerOf(user.id)).slice(1)).toMatchObject([{ type: 'admin_reset', amount: delta, balance_after: 10_000 }]);
    expect(await one('select lose_streak_slots, lose_streak_roulette, last_bonus_date = private.kyiv_today(now()) as today from public.profiles where id = $1', [user.id]))
      .toEqual({ lose_streak_slots: 0, lose_streak_roulette: 0, today: true });
    expect(await sql("select 1 from public.admin_log where target_user = $1", [user.id])).toHaveLength(1);
  });

  it('adds no entry when the balance is already the floor', async () => {
    const user = await createUser({ balance: 10_000 });
    expect(await success(reset(user.id))).toEqual({ balance: 10_000 });
    expect(await ledgerOf(user.id)).toHaveLength(1);
  });

  it('clears the history of a test account and keeps its keys taken (A45)', async () => {
    const user = await qa(10_000);
    const spin = { game: 'roulette', bets: [{ type: 'red', amount: 100 }], requestId: randomUUID() };
    expect((await play(user, spin)).status).toBe(200);
    const debit = { p_amount: 50, p_request_id: randomUUID() };
    await success(user.client.rpc('withdraw', debit));
    await success(user.client.rpc('request_deposit', { p_amount: 500, p_request_id: randomUUID() }));
    const requestId = randomUUID();
    expect(await success(reset(user.id, true, requestId))).toEqual({ balance: 10_000 });
    expect(await success(reset(user.id, true, requestId))).toEqual({ balance: 10_000 });
    expect(await failure(reset(user.id, false, requestId))).toBe('request_conflict');
    expect(await ledgerOf(user.id)).toMatchObject([{ type: 'admin_reset', amount: 10_000 }]);
    expect([await count('public.game_rounds', user.id), await count('public.deposit_requests', user.id)]).toEqual([0, 0]);

    expect(await play(user, spin)).toMatchObject({ status: 409, body: { error: 'request_conflict' } });
    expect(await failure(user.client.rpc('withdraw', debit))).toBe('request_conflict');
    expect(await success(user.client.rpc('get_club_receipt', { p_request_id: spin.requestId, p_kind: 'game' }))).toEqual({ action: 'cleared', result: { status: 'cleared' } });
    expect(await balanceOf(user.id)).toBe(10_000);
    expect(await unreconciled()).toEqual([]);
  });

  it('refuses to clear a real player, unknown users and players', async () => {
    const user = await createUser({ balance: 500 });
    expect(await failure(reset(user.id, true))).toBe('not_test_account');
    expect(await failure(reset(randomUUID()))).toBe('not_found');
    expect(await failure(user.client.rpc('admin_reset_player', { p_user: admin.id, p_request_id: randomUUID() }))).toBe('forbidden');
    expect(await balanceOf(user.id)).toBe(500);
  });
});

describe('deleting accounts (test 19, A15, A45)', () => {
  it('checks the reason, the actor and the caller', async () => {
    const user = await createUser({ balance: 100 });
    expect(await remove(user.id)).toEqual({ status: 409, body: { error: 'not_test_account' } });
    expect(await remove(admin.id, 'erasure_request')).toEqual({ status: 409, body: { error: 'self_action' } });
    expect((await remove(user.id, 'boredom')).status).toBe(400);
    expect(await remove(admin.id, 'erasure_request', user)).toEqual({ status: 403, body: { error: 'forbidden' } });
    expect(await failure(user.client.rpc('admin_purge_user', { p_user: admin.id, p_reason: 'erasure_request' }))).toBe('forbidden');
    expect(await balanceOf(user.id)).toBe(100);
  });

  it('removes a test account from both stores, and again without a write', async () => {
    const user = await qa(1_000);
    await round(user.id, 100, 200);
    expect(await remove(user.id)).toEqual({ status: 200, body: { deleted: true } });
    expect(await sql('select 1 from public.profiles where id = $1', [user.id])).toEqual([]);
    expect(await sql('select 1 from auth.users where id = $1', [user.id])).toEqual([]);
    const logs = () => one('select count(*) from public.admin_log');
    const before = await logs();
    expect(await remove(user.id)).toEqual({ status: 200, body: { deleted: true } });
    expect(await logs()).toEqual(before);
    expect(await failure(user.client.rpc('get_me'))).toBe('not_found');
  });

  it('keeps a frozen, reconciled profile when Auth fails, and finishes on retry', async () => {
    const user = await createUser({ balance: 1_000 });
    const other = await createUser({ balance: 2_000 });
    await round(user.id, 100, 0);
    await success(user.client.rpc('withdraw', { p_amount: 10, p_request_id: randomUUID() }));
    await success(admin.client.rpc('admin_adjust_balance', { p_user: user.id, p_amount: 5, p_comment: `для ${user.username}`, p_request_id: randomUUID() }));
    // A foreign key from outside makes the Auth deletion fail.
    await sql('create table public.it_blocker (id uuid references auth.users (id))');
    try {
      await sql('insert into public.it_blocker values ($1)', [user.id]);
      expect(await remove(user.id, 'erasure_request')).toEqual({ status: 503, body: { error: 'auth_pending', deleted: false, state: 'auth_pending' } });
    } finally {
      await sql('drop table public.it_blocker');
    }
    const frozen = await one<{ username: string }>('select username, status, balance, erasure_state, erasure_reason from public.profiles where id = $1', [user.id]);
    expect(frozen).toMatchObject({ status: 'blocked', balance: '0', erasure_state: 'auth_pending', erasure_reason: 'erasure_request' });
    expect(frozen.username).not.toContain(user.username);
    expect(await unreconciled()).toEqual([]);
    expect([await count('public.ledger', user.id), await count('public.game_rounds', user.id)]).toEqual([0, 0]);
    expect(await sql('select 1 from private.club_receipts where actor_id = $1 or target_id = $1', [user.id])).toEqual([]);
    expect(await sql(`select 1 from public.admin_log where admin_id = $1 or target_user = $1 or payload::text like '%' || $2 || '%'`, [user.id, user.username])).toEqual([]);

    for (const call of [
      admin.client.rpc('admin_set_status', { p_user: user.id, p_status: 'approved' }), reset(user.id),
      admin.client.rpc('admin_adjust_balance', { p_user: user.id, p_amount: 5, p_comment: 'x', p_request_id: randomUUID() }),
    ]) expect(await failure(call)).toBe('erasure_pending');
    expect(await failure(user.client.rpc('claim_daily_bonus'))).toBe('not_approved');
    expect((await remove(user.id, 'test_cleanup')).body).toEqual({ error: 'request_conflict' });
    const purges = () => one("select count(*) from public.admin_log where action = 'admin_purge_user'");
    const before = await purges();
    expect(await remove(user.id, 'erasure_request')).toEqual({ status: 200, body: { deleted: true } });
    expect(await purges()).toEqual(before);
    expect(await balanceOf(other.id)).toBe(2_000);
  });

  it('deletes an admin without touching the totals of other players', async () => {
    const leaving = await createUser({ role: 'admin' });
    const player = await createUser({ balance: 100 });
    await success(leaving.client.rpc('admin_adjust_balance', { p_user: player.id, p_amount: 300, p_comment: 'від адміна', p_request_id: randomUUID() }));
    await success(player.client.rpc('request_deposit', { p_amount: 500, p_request_id: randomUUID() }));
    const { id } = await one<{ id: string }>('select id from public.deposit_requests where user_id = $1', [player.id]);
    await success(leaving.client.rpc('admin_review_deposit', { p_id: id, p_approve: true, p_request_id: randomUUID(), p_comment: 'я' }));
    const before = await ledgerOf(player.id);
    expect((await remove(leaving.id, 'erasure_request')).status).toBe(200);
    expect(await ledgerOf(player.id)).toEqual(before);
    expect(await one('select status, comment, reviewed_by from public.deposit_requests where id = $1', [id])).toEqual({ status: 'approved', comment: null, reviewed_by: null });
    expect(await sql('select 1 from private.ledger_attribution where actor_id = $1', [leaving.id])).toEqual([]);
    expect(await sql('select action, admin_id from public.admin_log where target_user = $1 order by id', [player.id]))
      .toEqual([{ action: 'admin_adjust_balance', admin_id: null }, { action: 'admin_review_deposit', admin_id: null }]);
    expect(await unreconciled()).toEqual([]);
  });

  it('gives the server key no way around the admin check', async () => {
    expect(await failure(service.rpc('admin_purge_user', { p_user: admin.id, p_reason: 'erasure_request' }))).toMatch(/permission denied/);
  });
});

it('lets two admins credit each other without a deadlock (A44)', async () => {
  const [a, b] = [await createUser({ role: 'admin', balance: 10_000 }), await createUser({ role: 'admin', balance: 10_000 })];
  const credit = (by: TestUser, to: TestUser, requestId: string) =>
    success(by.client.rpc('admin_adjust_balance', { p_user: to.id, p_amount: 300, p_comment: 'навзаєм', p_request_id: requestId }));
  const ids = [randomUUID(), randomUUID()] as const;
  for (let i = 0; i < 2; i++) {
    expect(await Promise.all([credit(a, b, ids[0]), credit(b, a, ids[1])])).toEqual([{ balance: 10_300 }, { balance: 10_300 }]);
  }
  await success(a.client.rpc('request_deposit', { p_amount: 500, p_request_id: randomUUID() }));
  const { id } = await one<{ id: string }>('select id from public.deposit_requests where user_id = $1', [a.id]);
  const reviews = await Promise.all([a, b].map((by) => by.client.rpc('admin_review_deposit', { p_id: id, p_approve: true, p_request_id: randomUUID() })));
  expect(reviews.map((r) => r.error?.message ?? 'ok').sort()).toEqual(['ok', 'request_conflict']);
  expect([await balanceOf(a.id), await balanceOf(b.id)]).toEqual([10_800, 10_300]);
  expect(await sql('select 1 from public.admin_log where admin_id = any($1)', [[a.id, b.id]])).toHaveLength(3);
  await fund(a.id, 1); // the fixture helper still reconciles
  expect(await unreconciled()).toEqual([]);
});

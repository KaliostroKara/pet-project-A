import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actAs, balanceOf, cleanUp, createUser, db, failure, ledgerOf, one, sql, success, unreconciled, whileLocked, type TestUser } from './support.ts';

let admin: TestUser;
let second: TestUser;
beforeAll(async () => {
  admin = await createUser({ role: 'admin' });
  second = await createUser({ role: 'admin' });
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

async function ask(user: TestUser, amount = 5_000, requestId: string = randomUUID()) {
  await success(user.client.rpc('request_deposit', { p_amount: amount, p_request_id: requestId }));
  return (await one<{ id: string }>("select id from public.deposit_requests where user_id = $1 and status = 'pending'", [user.id])).id;
}
const review = (by: TestUser, id: string, approve: boolean, requestId: string = randomUUID(), comment: string | null = null) =>
  by.client.rpc('admin_review_deposit', { p_id: id, p_approve: approve, p_request_id: requestId, p_comment: comment });

describe('admin_review_deposit (tests 12 and 14)', () => {
  it('credits an approved request once and replays the receipt', async () => {
    const player = await createUser({ balance: 100 });
    const id = await ask(player);
    const requestId = randomUUID();
    const answer = await success(review(admin, id, true, requestId, ' ок '));
    expect(answer).toEqual({ status: 'approved', balance: 5_100 });
    expect(await success(review(admin, id, true, requestId, 'ок'))).toEqual(answer);
    expect((await ledgerOf(player.id)).filter((l) => l.type === 'deposit')).toMatchObject([{ amount: 5_000, balance_after: 5_100 }]);
    expect(await one(`select l.ref_id, a.actor_id from public.ledger l
      join private.ledger_attribution a on a.ledger_id = l.id where l.user_id = $1 and l.type = 'deposit'`, [player.id]))
      .toEqual({ ref_id: id, actor_id: admin.id });
    expect(await one('select status, comment, reviewed_by from public.deposit_requests where id = $1', [id]))
      .toEqual({ status: 'approved', comment: 'ок', reviewed_by: admin.id });
    expect(await sql('select payload from public.admin_log where target_user = $1', [player.id]))
      .toEqual([{ payload: { deposit_id: id, status: 'approved', amount: 5_000, self: false } }]);
    expect(await failure(review(admin, id, false, requestId, 'ок'))).toBe('request_conflict');
  });

  it('rejects without a ledger row and lets the player ask again', async () => {
    const player = await createUser({ balance: 100 });
    const id = await ask(player);
    expect(await success(review(admin, id, false))).toEqual({ status: 'rejected', balance: 100 });
    expect((await ledgerOf(player.id)).map((l) => l.type)).toEqual(['admin_credit']);
    await ask(player, 200);
  });

  it('lets one of two concurrent decisions win', async () => {
    const player = await createUser();
    const id = await ask(player);
    const results = await Promise.all([review(admin, id, true), review(second, id, false)]);
    const lost = results.filter((r) => r.error);
    expect(lost.map((r) => r.error!.message)).toEqual(['request_conflict']);
    const { status } = await one<{ status: string }>('select status from public.deposit_requests where id = $1', [id]);
    expect(await balanceOf(player.id)).toBe(status === 'approved' ? 5_000 : 0);
  });

  it('allows an own request and marks it in the log', async () => {
    const id = await ask(admin);
    await success(review(admin, id, true));
    expect(await sql('select payload from public.admin_log where target_user = $1', [admin.id])).toMatchObject([{ payload: { self: true } }]);
  });

  it.each([
    ['blocked', "status = 'blocked'", 'not_approved'],
    ['on old terms', "terms_version = '1.2'", 'terms_required'],
  ])('refuses to credit a player who is %s, but can reject', async (_name, patch, error) => {
    const player = await createUser();
    const id = await ask(player);
    await sql(`update public.profiles set ${patch} where id = $1`, [player.id]);
    expect(await failure(review(admin, id, true))).toBe(error);
    expect(await success(review(admin, id, false))).toMatchObject({ status: 'rejected' });
    expect(await balanceOf(player.id)).toBe(0);
  });

  it('rechecks the player after waiting for the lock', async () => {
    const player = await createUser();
    const id = await ask(player);
    expect(await whileLocked(player.id, () => failure(review(admin, id, true)),
      (c) => c.query("update public.profiles set status = 'blocked' where id = $1", [player.id]))).toBe('not_approved');
    expect(await one('select status from public.deposit_requests where id = $1', [id])).toEqual({ status: 'pending' });
  });

  it('refuses players, unknown requests and bad input', async () => {
    const player = await createUser();
    const id = await ask(player);
    expect(await failure(review(player, id, true))).toBe('forbidden');
    expect(await failure(player.client.rpc('admin_list_deposits'))).toBe('forbidden');
    expect(await failure(review(admin, randomUUID(), true))).toBe('not_found');
    expect(await failure(review(admin, id, true, randomUUID(), 'x'.repeat(501)))).toBe('invalid_input');
    expect(await failure(admin.client.rpc('admin_list_deposits', { p_status: 'new' }))).toBe('invalid_input');
  });

  it('lists pending requests by default and all of them on request', async () => {
    const player = await createUser();
    const rejected = await ask(player, 300);
    await success(review(admin, rejected, false, randomUUID(), 'ні'));
    const pending = await ask(player, 400);
    const list = async (args?: object) => (await success<Array<{ id: string; user_id: string; username: string; amount: number; comment: string }>>(
      admin.client.rpc('admin_list_deposits', args))).filter((d) => d.user_id === player.id);
    expect(await list()).toMatchObject([{ id: pending, username: player.username, amount: 400 }]);
    expect((await list({ p_status: null })).map((d) => d.id)).toEqual([pending, rejected]);
  });
});

describe('request receipts after a review (A11)', () => {
  it('answers the original UUID with the original receipt and creates nothing', async () => {
    const player = await createUser();
    const requestId = randomUUID();
    const send = () => player.client.rpc('request_deposit', { p_amount: 5_000, p_request_id: requestId });
    const first = await success(send());
    const { id } = await one<{ id: string }>('select id from public.deposit_requests where user_id = $1', [player.id]);
    await success(review(admin, id, true));
    expect(await success(send())).toEqual(first);
    expect(await sql('select status from public.deposit_requests where user_id = $1', [player.id])).toEqual([{ status: 'approved' }]);
  });

  it('debits the joke once for a repeated UUID (test 13)', async () => {
    const player = await createUser({ balance: 1_000 });
    const requestId = randomUUID();
    const send = () => player.client.rpc('withdraw', { p_amount: 400, p_request_id: requestId });
    expect(await success(send())).toEqual(await success(send()));
    expect(await balanceOf(player.id)).toBe(600);
    expect(await failure(player.client.rpc('withdraw', { p_amount: 601, p_request_id: randomUUID() }))).toBe('insufficient_funds');
  });

  it('keeps every balance equal to its ledger', async () => expect(await unreconciled()).toEqual([]));
});

interface Fixture { rounds?: Array<[bet: number, payout: number]>; qa?: number; withdraw?: number; goal?: number }

/** Reads the counter for a season that exists only inside a rolled back transaction. */
async function satellite({ rounds = [], qa = 0, withdraw = 0, goal = 100_000 }: Fixture) {
  const player = await createUser();
  const tester = await createUser();
  const c = await db.connect();
  try {
    await c.query('begin');
    await c.query('update public.seasons set ended_at = clock_timestamp() where ended_at is null');
    const season = (await c.query<{ id: number }>("insert into public.seasons (name) values ('fixture') returning id")).rows[0]!.id;
    await c.query('update public.game_config set satellite_goal = $1', [goal]);
    await c.query('update public.profiles set is_test = true where id = $1', [tester.id]);
    const round = (user: string, bet: number, payout: number) => c.query(
      `insert into public.game_rounds (user_id, game, request_id, request_payload, rules_version, bet, payout, outcome, season_id)
       values ($1, 'slots', gen_random_uuid(), '{}', 'slots-2.0', $2, $3, '{}', $4)`, [user, bet, payout, season]);
    for (const [bet, payout] of rounds) await round(player.id, bet, payout);
    if (qa) await round(tester.id, qa, 0);
    if (withdraw) {
      await c.query(`insert into public.ledger (user_id, type, amount, balance_after, season_id) values ($1, 'withdraw', $2, 0, $3)`,
        [player.id, -withdraw, season]);
    }
    // A player who is blocked later still counts.
    await c.query("update public.profiles set status = 'blocked' where id = $1", [player.id]);
    await actAs(c, admin.id);
    return (await c.query<{ r: Record<string, unknown> }>('select public.get_satellite() as r')).rows[0]!.r;
  } finally {
    await c.query('rollback');
    c.release();
  }
}

describe('get_satellite (test 26, A24, A35)', () => {
  it('counts Club stakes, payouts and the joke, without QA accounts', async () => {
    expect(await satellite({ rounds: [[1_000_000, 1_380_000], [500_000, 0]], withdraw: 30_000, qa: 50_000 }))
      .toEqual({ season_id: expect.any(Number), take: 150_000, collected: 50_000, goal: 100_000, launches: 1, progress_pct: 50 });
  });

  it.each([
    [99_999, 0, 99], [100_000, 1, 0], [200_000, 2, 0], [-5_000, 0, 0], [0, 0, 0],
  ])('shows take %i as %i launches and %i %%', async (take, launches, pct) => {
    expect(await satellite({ rounds: [[1_000_000, 1_000_000 - take]] })).toMatchObject({ take, launches, progress_pct: pct });
  });

  it('counts a capped round at its credited payout', async () => {
    expect(await satellite({ rounds: [[100, 500_000]] })).toMatchObject({ take: -499_900, collected: 0, launches: 0 });
  });

  it('returns decimal strings beyond the safe range', async () => {
    const max = 9_007_199_254_740_991;
    expect(await satellite({ rounds: [[max, 0], [max, 0]], goal: 1 })).toMatchObject({
      take: '18014398509481982', launches: '18014398509481982', collected: 0,
    });
  });

  it('needs an approved player', async () => {
    const pending = await createUser({ status: 'pending' });
    expect(await failure(pending.client.rpc('get_satellite'))).toBe('not_approved');
  });
});

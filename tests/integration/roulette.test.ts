import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { rouletteCases } from '../roulette-cases.ts';
import {
  balanceOf, cleanUp, createUser, db, failure, ledgerOf, one, play, resetConfig, rpcAt, service, setConfig, sql, success, unreconciled, type TestUser,
} from './support.ts';

let admin: TestUser;
beforeAll(async () => {
  admin = await createUser({ role: 'admin' });
});
afterEach(resetConfig);
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const red = (amount: number) => ({ type: 'red', amount });
const black = (amount: number) => ({ type: 'black', amount });
const roulette = (bets: unknown[], extra: Record<string, unknown> = {}) =>
  ({ game: 'roulette', bets, requestId: randomUUID(), ...extra });
const player = (balance: number) => createUser({ balance });
async function qa(balance: number): Promise<TestUser> {
  const user = await createUser({ balance });
  await sql('update public.profiles set is_test = true where id = $1', [user.id]);
  return user;
}
const rounds = (id: string) => sql<{ bet: string; payout: string; request_payload: unknown }>(
  'select bet, payout, request_payload from public.game_rounds where user_id = $1 order by created_at', [id]);
/** Lets the next round of this profile start without waiting. */
const cool = (id: string) => sql('update public.profiles set last_action_at = null where id = $1', [id]);

/** Settlement arguments of a losing or winning red bet, as the play function would send them. */
const settleArgs = (userId: string, o: Record<string, unknown> = {}) => ({
  p_user_id: userId, p_game: 'roulette', p_request_id: randomUUID(), p_bet: 100, p_payout: 200,
  p_outcome: { number: 7, color: 'red', bets: [{ ...red(100), won: true, payout: 200 }], totalBet: 100, totalPayout: 200 },
  p_request_payload: { game: 'roulette', pocket: 'club', bets: [red(100)] }, ...o,
});
const settle = (args: Record<string, unknown>) => service.rpc('wallet_settle_round', args);

describe('play', () => {
  it('settles one round with its ledger rows', async () => {
    const user = await player(10_000);
    const { status, body } = await play(user, roulette([red(100)]));
    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['balance', 'balanceBefore', 'events', 'game', 'loseStreak', 'outcome', 'replayed', 'roundId']);
    const payout = body.outcome.totalPayout;
    expect(body).toMatchObject({ game: 'roulette', balanceBefore: 10_000, balance: 9_900 + payout, replayed: false, loseStreak: payout ? 0 : 1 });
    expect(await balanceOf(user.id)).toBe(9_900 + payout);
    const rows = (await ledgerOf(user.id)).slice(1);
    expect(rows.map((r) => [r.type, r.amount])).toEqual(payout ? [['bet', -100], ['win', 200]] : [['bet', -100]]);
    const round = await one('select * from public.game_rounds where user_id = $1', [user.id]);
    expect(round).toMatchObject({ pocket: 'club', rules_version: 'roulette-1.0', bet: '100', season_id: rows[0]!.season_id });
    expect(rows[0]!.created_at).toEqual(round.created_at);
  });

  it('follows the demo: 100 on red, forced 7, balance 10,100', async () => {
    const user = await qa(10_000);
    const { body } = await play(user, roulette([red(100)], { force: { number: 7 } }));
    expect(body).toMatchObject({ balance: 10_100, outcome: { number: 7, totalPayout: 200, forced: true } });
  });

  it.each([
    [[red(100), black(100)], 0, 0], [[red(100), black(100)], 7, 200], [[red(100), red(100)], 7, 400],
  ])('pays %j on %i with %i (A07)', async (bets, number, payout) => {
    const user = await qa(1_000);
    const { body } = await play(user, roulette(bets, { force: { number } }));
    expect(body.balance).toBe(800 + payout);
    expect(await rounds(user.id)).toMatchObject([{ bet: '200', payout: String(payout) }]);
  });

  it('charges a repeated request once, before and after limits change (test 6, A06, A28)', async () => {
    const user = await player(10_000);
    const request = roulette([{ type: 'split', numbers: [2, 1], amount: 20 }]);
    const [a, b] = await Promise.all([play(user, request), play(user, request)]);
    expect([a.body.replayed, b.body.replayed].sort()).toEqual([false, true]);
    expect(a.body.outcome).toEqual(b.body.outcome);
    expect(a.body.roundId).toBe(b.body.roundId);
    await setConfig({ min_bet: 30, roulette_max_bets: 1 });
    const again = await play(user, { ...request, bets: [{ type: 'split', numbers: [1, 2], amount: 20 }] });
    expect(again).toMatchObject({ status: 200, body: { replayed: true, balanceBefore: null, events: [], outcome: a.body.outcome, balance: a.body.balance } });
    expect(await rounds(user.id)).toHaveLength(1);
  });

  it('rejects another intent under the same id (A28, test 25)', async () => {
    const user = await player(10_000);
    const request = roulette([red(10), { type: 'dozen', index: 1, amount: 10 }]);
    expect((await play(user, request)).status).toBe(200);
    for (const bets of [[...request.bets].reverse(), [black(10), request.bets[1]], [red(20), request.bets[1]]]) {
      expect(await play(user, { ...request, bets })).toEqual({ status: 409, body: { error: 'request_conflict' } });
    }
    expect(await rounds(user.id)).toHaveLength(1);
  });

  it('never overdraws under ten parallel bets (test 5)', async () => {
    await setConfig({ cooldown_ms: 0 });
    const user = await player(1_000);
    const results = await Promise.all(Array.from({ length: 10 }, () => play(user, roulette([red(300)]))));
    const accepted = results.filter((r) => r.status === 200);
    for (const r of results.filter((x) => x.status !== 200)) expect(r.body).toEqual({ error: 'insufficient_funds' });
    expect(accepted.length).toBeGreaterThanOrEqual(3);
    const rows = await ledgerOf(user.id);
    expect(Math.min(...rows.map((r) => r.balance_after))).toBeGreaterThanOrEqual(0);
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(await balanceOf(user.id));
    expect(await rounds(user.id)).toHaveLength(accepted.length);
  });

  it('rejects a second round within a second (test 7)', async () => {
    const user = await player(1_000);
    expect((await play(user, roulette([red(10)]))).status).toBe(200);
    expect(await play(user, roulette([red(10)]))).toEqual({ status: 429, body: { error: 'too_fast' } });
    expect(await rounds(user.id)).toHaveLength(1);
  });

  it('rejects all 19 invalid lists before any change', async () => {
    const user = await player(1_000);
    const { cases } = JSON.parse(readFileSync('docs/acceptance/roulette-invalid.json', 'utf8')) as { cases: Array<{ id: string; bets: unknown[] }> };
    expect(cases).toHaveLength(19);
    for (const c of cases) expect(await play(user, roulette(c.bets)), c.id).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(await rounds(user.id)).toEqual([]);
  });

  it('applies the live limits (A08)', async () => {
    const user = await player(10_000);
    expect((await play(user, roulette(Array(51).fill(red(10))))).status).toBe(400);
    expect((await play(user, roulette(Array(50).fill(red(10))))).status).toBe(200);
    await setConfig({ min_bet: 30 });
    for (const [amount, status] of [[20, 400], [30, 200], [31, 200]] as const) {
      await cool(user.id);
      expect((await play(user, roulette([red(amount)]))).status, String(amount)).toBe(status);
    }
  });

  it('rejects unknown fields, pockets, games and methods (test 28)', async () => {
    const user = await player(1_000);
    const bad = [
      roulette([red(10)], { pocket: 'devnet' }), roulette([red(10)], { payout: 5 }), roulette([red(10)], { requestId: 'x' }),
      { ...roulette([red(10)]), game: 'poker' }, { ...roulette([red(10)]), bet: 10 }, null, [],
    ];
    for (const body of bad) expect(await play(user, body), JSON.stringify(body)).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect((await play(null, roulette([red(10)]))).status).toBe(401);
    expect(await rounds(user.id)).toEqual([]);
  });

  it('stops pending, blocked and stale-terms players (tests 9 and 22)', async () => {
    const user = await player(1_000);
    for (const status of ['pending', 'blocked']) {
      await sql('update public.profiles set status = $2 where id = $1', [user.id, status]);
      expect(await play(user, roulette([red(10)]))).toEqual({ status: 403, body: { error: 'not_approved' } });
    }
    await sql("update public.profiles set status = 'approved' where id = $1", [user.id]);
    await setConfig({ terms_version: '1.4', terms_date: '2026-12-20' });
    expect(await play(user, roulette([red(10)]))).toEqual({ status: 403, body: { error: 'terms_required' } });
    expect(await rounds(user.id)).toEqual([]);
  });

  it('plays down to zero and no further (A30)', async () => {
    const user = await qa(10);
    const { body } = await play(user, roulette([red(10)], { force: 'loss' }));
    expect(body).toMatchObject({ balance: 0, events: expect.arrayContaining(['zero_balance', 'max_bet']) });
    await cool(user.id);
    expect(await play(user, roulette([red(10)]))).toEqual({ status: 409, body: { error: 'insufficient_funds' } });
    expect((await ledgerOf(user.id)).filter((l) => l.type === 'bet')).toHaveLength(1);
  });

  it('counts losses in a row and resets on break-even', async () => {
    await setConfig({ cooldown_ms: 0 });
    const user = await qa(10_000);
    for (let i = 1; i <= 5; i++) {
      const { body } = await play(user, roulette([red(10)], { force: 'loss' }));
      expect(body.loseStreak).toBe(i);
      expect(body.events.includes('lose_streak')).toBe(i === 5);
    }
    const even = await play(user, roulette([red(10), black(10)], { force: { number: 7 } }));
    expect(even.body.loseStreak).toBe(0);
  });
});

describe('forced results (tests 15 and 16)', () => {
  it('refuses force to an ordinary player at both checks', async () => {
    const user = await player(1_000);
    for (const force of ['zero', 'nonsense', null]) {
      expect(await play(user, roulette([red(10)], { force })), String(force)).toEqual({ status: 403, body: { error: 'force_not_allowed' } });
    }
    const args = settleArgs(user.id);
    expect(await failure(settle({ ...args, p_outcome: { ...args.p_outcome, forced: true } }))).toBe('not_test_account');
    expect(await failure(settle({ ...args, p_request_payload: { ...args.p_request_payload, force: 'win' } }))).toBe('not_test_account');
    expect(await balanceOf(user.id)).toBe(1_000);
  });

  it('settles every scenario on a QA account', async () => {
    await setConfig({ cooldown_ms: 0 });
    const user = await qa(10_000);
    for (const force of ['zero', 'win', 'loss', { number: 36 }]) {
      const { status, body } = await play(user, roulette([red(10)], { force }));
      expect(status).toBe(200);
      const { number, totalPayout, forced } = body.outcome;
      expect(forced).toBe(true);
      if (force === 'zero') expect(number).toBe(0);
      else if (force === 'win') expect(totalPayout).toBe(20);
      else if (force === 'loss') expect(totalPayout).toBe(0);
      else expect(number).toBe(36);
    }
    expect((await rounds(user.id)).map((r) => (r.request_payload as { force: unknown }).force)).toEqual(['zero', 'win', 'loss', { number: 36 }]);
  });

  it('reports an impossible scenario without a round', async () => {
    const user = await qa(1_000);
    const all = [red(10), black(10), { type: 'straight', numbers: [0], amount: 10 }];
    expect(await play(user, roulette(all, { force: 'loss' }))).toEqual({ status: 422, body: { error: 'force_failed' } });
    expect((await play(user, roulette([red(10)], { force: { number: 37 } }))).status).toBe(400);
    expect(await rounds(user.id)).toEqual([]);
  });
});

describe('wallet_settle_round', () => {
  it('is closed to players (test 3)', async () => {
    const user = await player(1_000);
    expect(await failure(user.client.rpc('wallet_settle_round', settleArgs(user.id)))).toMatch(/permission denied/);
    expect(await failure(admin.client.rpc('wallet_settle_round', settleArgs(user.id)))).toMatch(/permission denied/);
  });

  it('computes the same payouts as the engine fixtures', async () => {
    for (const { id, bet, payouts } of rouletteCases()) {
      const { p } = await one<{ p: number[] }>('select private.roulette_payouts($1::jsonb)::int[] as p', [JSON.stringify([bet])]);
      expect(p, id).toEqual(payouts);
    }
    const { cases } = JSON.parse(readFileSync('docs/acceptance/roulette-invalid.json', 'utf8')) as { cases: Array<{ id: string; bets: unknown[] }> };
    // N01 is an empty list and N14 breaks the live minimum. Both are checked at settlement.
    for (const c of cases.filter((x) => x.id !== 'N01' && x.id !== 'N14')) {
      await expect(sql('select private.roulette_payouts($1::jsonb)', [JSON.stringify(c.bets)]), c.id).rejects.toThrow('invalid_input');
    }
  });

  it('refuses arguments that contradict the entries or the outcome', async () => {
    const user = await player(1_000);
    const a = settleArgs(user.id);
    const bad: Array<[string, Record<string, unknown>]> = [
      ['payout', { p_payout: 300, p_outcome: { ...a.p_outcome, totalPayout: 300 } }],
      ['outcome payout', { p_outcome: { ...a.p_outcome, totalPayout: 100 } }],
      ['stake', { p_bet: 50 }],
      ['zero stake', { p_bet: 0 }],
      ['number', { p_outcome: { ...a.p_outcome, number: 8 } }],
      ['missing number', { p_outcome: { totalBet: 100, totalPayout: 200 } }],
      ['game', { p_game: 'slots' }],
      ['pocket', { p_request_payload: { ...a.p_request_payload, pocket: 'devnet' } }],
      ['empty bets', { p_request_payload: { ...a.p_request_payload, bets: [] } }],
      ['small bet', { p_bet: 9, p_payout: 18, p_outcome: { number: 7, totalBet: 9, totalPayout: 18 }, p_request_payload: { ...a.p_request_payload, bets: [red(9)] } }],
      ['extra field', { p_request_payload: { ...a.p_request_payload, note: 1 } }],
    ];
    for (const [name, patch] of bad) expect(await failure(settle({ ...a, ...patch })), name).toBe('invalid_input');
    expect(await balanceOf(user.id)).toBe(1_000);
    expect(await rounds(user.id)).toEqual([]);
    expect(await success(settle(a))).toMatchObject({ replayed: false, balance_before: 1_000, balance_after: 1_100, lose_streak: 0 });
  });

  it('only looks up in replay mode', async () => {
    const user = await player(1_000);
    expect(await failure(settle({ ...settleArgs(user.id), p_replay_only: true }))).toBe('not_found');
    expect(await failure(settle(settleArgs(randomUUID())))).toBe('not_found');
    expect(await rounds(user.id)).toEqual([]);
  });

  it('refuses a balance whose largest win would be unsafe', async () => {
    const user = await player(9_007_199_254_740_991);
    const a = settleArgs(user.id, { p_payout: 0, p_outcome: { number: 2, totalBet: 100, totalPayout: 0 } });
    expect(await failure(settle(a))).toBe('invalid_input');
    expect((await play(user, roulette([red(100)]))).status).toBe(400);
    // Red and black together cannot raise the balance.
    expect((await play(user, roulette([red(100), black(100)]))).status).toBe(200);
  });

  it('measures the cooldown from the last committed decision (A30)', async () => {
    const user = await player(1_000);
    const at = (time: string) => {
      const a = settleArgs(user.id);
      return rpcAt(time, user.id, `public.wallet_settle_round('${a.p_user_id}', 'roulette', '${a.p_request_id}', 100, 200,
        '${JSON.stringify(a.p_outcome)}', '${JSON.stringify(a.p_request_payload)}')`, true, 'service_role');
    };
    await at('2026-12-20T10:00:00.000Z');
    await expect(at('2026-12-20T10:00:00.999Z')).rejects.toThrow('too_fast');
    await at('2026-12-20T10:00:01.000Z');
    expect(await rounds(user.id)).toHaveLength(2);
  });
});

describe('recovery of a game request (A29)', () => {
  const receipt = (user: TestUser, id: string, resolve: boolean) =>
    user.client.rpc('get_club_receipt', { p_request_id: id, p_kind: 'game', p_resolve: resolve });

  it('returns a settled round and never closes it', async () => {
    const user = await player(1_000);
    const stranger = await player(1_000);
    const request = roulette([red(10)]);
    const { body } = await play(user, request);
    expect(await success(receipt(stranger, request.requestId, false))).toBeNull();
    expect(await success(receipt(user, request.requestId, true))).toEqual({ action: 'game', result: {
      replayed: true, round_id: body.roundId, pocket: 'club', outcome: body.outcome, balance_before: null,
      balance_after: body.balance, lose_streak: body.loseStreak,
    } });
  });

  it('blocks a late original after resolution', async () => {
    const user = await player(1_000);
    const request = roulette([red(10)]);
    expect(await success(receipt(user, request.requestId, false))).toBeNull();
    expect(await success(receipt(user, request.requestId, true))).toMatchObject({ action: 'not_applied' });
    expect(await play(user, request)).toEqual({ status: 409, body: { error: 'request_conflict' } });
    expect(await balanceOf(user.id)).toBe(1_000);
  });

  it('agrees on one outcome in a race', async () => {
    await setConfig({ cooldown_ms: 0 });
    const user = await player(10_000);
    for (let i = 0; i < 6; i++) {
      const request = roulette([red(10)]);
      const [played, resolved] = await Promise.all([play(user, request), success<{ action: string }>(receipt(user, request.requestId, true))]);
      expect(played.status).toBe(resolved.action === 'game' ? 200 : 409);
    }
  });
});

describe('phrases', () => {
  it('seeds the 192 source texts unchanged', async () => {
    const seed = JSON.parse(readFileSync('seed/mascot_phrases.json', 'utf8')) as unknown[];
    expect(seed).toHaveLength(192);
    expect(await sql('select source_no, mascot, situation, text from public.mascot_phrases where source_no is not null order by source_no')).toEqual(seed);
  });

  it('shows only active phrases to a player and all to an admin', async () => {
    const user = await player(1);
    const count = async (u: TestUser) => (await success<unknown[]>(u.client.from('mascot_phrases').select('id'))).length;
    await sql('update public.mascot_phrases set active = false where source_no = 1');
    try {
      expect(await count(user)).toBe(191);
      expect(await count(admin)).toBe(192);
    } finally {
      await sql('update public.mascot_phrases set active = true where source_no = 1');
    }
  });
});

describe('reconciliation (test 10)', () => {
  it('is empty after play, finds a planted difference and is admin-only', async () => {
    const user = await player(500);
    expect(await failure(user.client.rpc('admin_reconcile'))).toBe('forbidden');
    expect(await success(admin.client.rpc('admin_reconcile'))).toEqual([]);
    expect(await unreconciled()).toEqual([]);
    await sql('update public.profiles set balance = balance + 7 where id = $1', [user.id]);
    expect(await success(admin.client.rpc('admin_reconcile'))).toEqual([
      { user_id: user.id, username: user.username, balance: 507, ledger_sum: 500, diff: 7 }]);
    await sql('update public.profiles set balance = balance - 7 where id = $1', [user.id]);
  });

});

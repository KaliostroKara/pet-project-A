import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  evaluateGrid, playSlots, rngFrom, satisfiesForce, seededRng, type SlotForce, type SlotRoundOutcome,
} from '../../supabase/functions/_shared/engine/index.ts';
import {
  balanceOf, cleanUp, createUser, db, failure, ledgerOf, one, play, resetConfig, service, setConfig, sql, success, unreconciled, type TestUser,
} from './support.ts';

afterEach(resetConfig);
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const slots = (bet: unknown, extra: Record<string, unknown> = {}) => ({ game: 'slots', bet, requestId: randomUUID(), ...extra });
const player = (balance: number) => createUser({ balance });
async function qa(balance: number): Promise<TestUser> {
  const user = await createUser({ balance });
  await sql('update public.profiles set is_test = true where id = $1', [user.id]);
  return user;
}
const roundsOf = (id: string) => sql<{ bet: string; payout: string; rules_version: string }>(
  'select bet, payout, rules_version from public.game_rounds where user_id = $1 order by created_at', [id]);
const settle = (userId: string, o: SlotRoundOutcome, patch: Record<string, unknown> = {}) => service.rpc('wallet_settle_round', {
  p_user_id: userId, p_game: 'slots', p_request_id: randomUUID(), p_bet: o.bet, p_payout: o.totalPayout, p_outcome: o,
  p_request_payload: { game: 'slots', pocket: 'club', bet: o.bet }, ...patch,
});

/** A round of the base game with one grid of slots.json and no feature. */
function fixture(id: string): SlotRoundOutcome {
  const { cases } = JSON.parse(readFileSync('docs/acceptance/slots.json', 'utf8')) as { cases: Array<{ id: string; grid: SlotRoundOutcome['initialGrid'] }> };
  const { grid } = cases.find((c) => c.id === id)!;
  const base = { ...evaluateGrid(grid, 10), grid };
  return { ...playSlots(100, seededRng(1)), initialGrid: grid, bus: null, blackout: null, lendLease: null, envelopes: null, freeSpins: null,
    base, baseWin: base.win, rawTotal: base.win, confiscated: 0, totalPayout: Number(base.win) };
}

/** The recorded round 66,672,421 of seed 42, whose raw win is above the cap. */
function cappedRound(bet: number): SlotRoundOutcome {
  const { edgeRounds } = JSON.parse(readFileSync('docs/acceptance/slots-trace-seed42.json', 'utf8')) as { edgeRounds: Array<{ round: number; stateBefore: number }> };
  let a = edgeRounds.find((r) => r.round === 66_672_421)!.stateBefore;
  return playSlots(bet, rngFrom(() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }));
}

describe('play', () => {
  it('settles one slot round and leaves the roulette streak alone', async () => {
    const user = await player(10_000);
    await sql('update public.profiles set lose_streak_roulette = 3 where id = $1', [user.id]);
    const { status, body } = await play(user, slots(100));
    expect(status).toBe(200);
    const { outcome } = body;
    expect(outcome.rulesVersion).toBe('slots-2.0');
    expect(body.balance).toBe(9_900 + outcome.totalPayout);
    expect(await balanceOf(user.id)).toBe(body.balance);
    expect(await roundsOf(user.id)).toEqual([{ bet: '100', payout: String(outcome.totalPayout), rules_version: 'slots-2.0' }]);
    expect(await one('select lose_streak_slots, lose_streak_roulette from public.profiles where id = $1', [user.id]))
      .toEqual({ lose_streak_slots: outcome.totalPayout < 100 ? 1 : 0, lose_streak_roulette: 3 });
  });

  it('charges a repeated request once and rejects another stake or game under its id', async () => {
    const user = await player(10_000);
    const request = slots(100);
    const [a, b] = await Promise.all([play(user, request), play(user, request)]);
    expect([a.body.replayed, b.body.replayed].sort()).toEqual([false, true]);
    expect(a.body.outcome).toEqual(b.body.outcome);
    await setConfig({ min_bet: 500 });
    expect((await play(user, request)).body).toMatchObject({ replayed: true, balanceBefore: null, events: [], outcome: a.body.outcome });
    for (const other of [{ ...request, bet: 200 }, { game: 'roulette', bets: [{ type: 'red', amount: 100 }], requestId: request.requestId }]) {
      expect(await play(user, other)).toEqual({ status: 409, body: { error: 'request_conflict' } });
    }
    expect(await roundsOf(user.id)).toHaveLength(1);
  });

  it('accepts only multiples of 10 from the minimum up (A08)', async () => {
    const user = await player(10_000);
    await setConfig({ min_bet: 30, cooldown_ms: 0 });
    for (const bet of [20, 31, 35, 0, -10, 10.5, '100', null]) {
      expect(await play(user, slots(bet)), String(bet)).toEqual({ status: 400, body: { error: 'invalid_request' } });
    }
    expect((await play(user, slots(30))).status).toBe(200);
    expect(await play(user, { ...slots(30), bets: [] })).toMatchObject({ status: 400 });
    expect(await play(user, slots(1_000_000))).toEqual({ status: 409, body: { error: 'insufficient_funds' } });
  });

  it('refuses a stake whose cap would leave the safe range before drawing (A32)', async () => {
    const user = await player(1_801_439_850_950);
    expect(await play(user, slots(1_801_439_850_950))).toEqual({ status: 400, body: { error: 'invalid_request' } });
    const rich = await player(9_007_199_254_740_991);
    expect(await play(rich, slots(10))).toEqual({ status: 400, body: { error: 'invalid_request' } });
    expect(await roundsOf(user.id)).toEqual([]);
  });

  it('stops ordinary players from forcing (test 15)', async () => {
    const user = await player(1_000);
    expect(await play(user, slots(100, { force: 'mega_win' }))).toEqual({ status: 403, body: { error: 'force_not_allowed' } });
    expect(await failure(settle(user.id, { ...fixture('S02'), forced: true }))).toBe('not_test_account');
  });
});

it('settles every forced scenario on a QA account (test 16)', async () => {
  await setConfig({ cooldown_ms: 0 });
  const user = await qa(100_000);
  const all: SlotForce[] = ['mega_win', 'big_win', 'freespins', 'envelopes', 'bus', 'blackout', 'lend_lease', 'loss'];
  let expected = 100_000;
  for (const force of all) {
    const { status, body } = await play(user, slots(100, { force }));
    expect(status, force).toBe(200);
    expect(body.outcome.forced).toBe(true);
    expect(satisfiesForce(force, body.outcome), force).toBe(true);
    expected += body.outcome.totalPayout - 100;
    expect(body.balance).toBe(expected);
  }
  expect((await play(user, slots(100, { force: 'zero' }))).status).toBe(400);
  expect(await roundsOf(user.id)).toHaveLength(all.length);
  expect(await unreconciled()).toEqual([]);
}, 60_000);

describe('wallet_settle_round for slots', () => {
  it('counts the streak by the net result (A10)', async () => {
    await setConfig({ cooldown_ms: 0 });
    const user = await player(10_000);
    expect(await success(settle(user.id, fixture('S01')))).toMatchObject({ balance_after: 9_900, lose_streak: 1 });
    expect(await success(settle(user.id, fixture('S02')))).toMatchObject({ balance_after: 10_000, lose_streak: 0 });
    expect(await success(settle(user.id, fixture('S01')))).toMatchObject({ balance_after: 9_900, lose_streak: 1 });
  });

  it('pays a free-spin round as one stake and one return (A09)', async () => {
    const user = await player(10_000);
    const win = fixture('S10');
    const spin = (o: SlotRoundOutcome, amount: number) => ({ stops: [0, 0, 0, 0, 0], grid: o.initialGrid, sticky: [], evaluation: { ...o.base, win: amount } });
    const spins = [spin(win, 400), ...Array.from({ length: 7 }, () => spin(fixture('S01'), 0))];
    const round = { ...fixture('S07'), freeSpins: { awarded: 8, spins, win: 400 }, rawTotal: 400, totalPayout: 400 } as unknown as SlotRoundOutcome;
    expect(await success(settle(user.id, round))).toMatchObject({ balance_after: 10_300, lose_streak: 0 });
    expect((await ledgerOf(user.id)).slice(1).map((r) => [r.type, r.amount])).toEqual([['bet', -100], ['win', 400]]);
  });

  it('credits a capped round without a confiscation entry and rejects a wrong cap (A31)', async () => {
    await setConfig({ cooldown_ms: 0 });
    const user = await player(10_000);
    const o = cappedRound(100);
    expect([o.totalPayout, o.confiscated]).toEqual([500_000, 116_720]);
    const bad: Array<[string, SlotRoundOutcome, Record<string, unknown>?]> = [
      ['no cap', { ...o, totalPayout: 616_720, confiscated: 0 }], ['other excess', { ...o, confiscated: 116_700 }],
      ['other payout', o, { p_payout: 499_980 }], ['lower cap', { ...o, totalPayout: 400_000, confiscated: 216_720 }],
      ['raw total', { ...o, rawTotal: 616_740 }], ['fraction', { ...o, confiscated: 116_720.5 }],
      ['text', { ...o, confiscated: 'x' }],
    ];
    for (const [name, outcome, patch] of bad) expect(await failure(settle(user.id, outcome, patch)), name).toBe('invalid_input');
    expect(await balanceOf(user.id)).toBe(10_000);
    expect(await success(settle(user.id, o))).toMatchObject({ balance_before: 10_000, balance_after: 509_900 });
    expect((await ledgerOf(user.id)).slice(1).map((r) => [r.type, r.amount])).toEqual([['bet', -100], ['win', 500_000]]);
  });

  it('checks each component of the total', async () => {
    const user = await player(10_000);
    const o = fixture('S02');
    const bad: Array<[string, object, Record<string, unknown>?]> = [
      ['rules version', { ...o, rulesVersion: 'slots-1.0' }], ['stake', o, { p_bet: 200 }],
      ['intent stake', o, { p_request_payload: { game: 'slots', pocket: 'club', bet: 200 } }],
      ['intent stake as text', o, { p_request_payload: { game: 'slots', pocket: 'club', bet: '100' } }],
      ['multiplier', { ...o, lendLease: { multiplier: 2, before: 200, after: 400 } }],
      ['envelope', { ...o, envelopes: { count: 3, betMultiplier: 2, amount: 100 }, rawTotal: 300, totalPayout: 300 }, { p_payout: 300 }],
      ['free spins', { ...o, freeSpins: { awarded: 8, spins: [], win: 100 }, rawTotal: 300, totalPayout: 300 }, { p_payout: 300 }],
      ['missing total', { ...o, rawTotal: undefined }],
      ['roulette bets', o, { p_request_payload: { game: 'slots', pocket: 'club', bet: 100, bets: [] } }],
    ];
    for (const [name, outcome, patch] of bad) {
      expect(await failure(settle(user.id, outcome as SlotRoundOutcome, patch)), name).toBe('invalid_input');
    }
    const lent = { ...o, lendLease: { multiplier: 3, before: 200, after: 600 }, baseWin: 600, rawTotal: 600, totalPayout: 600 } as SlotRoundOutcome;
    expect(await success(settle(user.id, lent))).toMatchObject({ balance_after: 10_500 });
  });

  it('keeps amounts above 2^53 exact (A32)', async () => {
    const user = await player(1_500_000_000_000);
    const settled = await success<{ balance_after: number; outcome: SlotRoundOutcome }>(settle(user.id, cappedRound(1_500_000_000_000)));
    expect(settled.balance_after).toBe(7_500_000_000_000_000);
    expect(settled.outcome).toMatchObject({ rawTotal: '9250800000000000', confiscated: 1_750_800_000_000_000 });
    expect(settled.outcome.freeSpins!.win).toBe('9250800000000000');
  });
});

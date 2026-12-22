import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  anon, balanceOf, cleanUp, createUser, db, failure, fund, isolateSeason, ledgerOf, one, play, round, sql, success, unreconciled, whileLocked, type TestUser,
} from './support.ts';

let restore: () => Promise<void>;
beforeAll(async () => { restore = await isolateSeason(); });
afterAll(async () => {
  await cleanUp();
  await restore();
  await db.end();
});

const openSeason = async () => (await one<{ id: number }>('select id from public.seasons where ended_at is null')).id;
const close = (admin: TestUser, expected: number, name = 'Новий сезон', requestId: string = randomUUID()) =>
  admin.client.rpc('admin_new_season', { p_name: name, p_expected_season_id: expected, p_request_id: requestId });
const results = (season: number) => sql<{ rank: number; username: string; net: string; balance: string; rounds: string }>(
  'select rank, username, net::text, balance::text, rounds::text from public.season_results where season_id = $1 order by id', [season]);

describe('admin_new_season (test 20, A13)', () => {
  let one_: TestUser;
  let two: TestUser;
  let three: TestUser;
  let season: number;

  it('lets one of two concurrent closes win and resets exactly the ranked players', async () => {
    one_ = await createUser({ role: 'admin', balance: 10_000 });
    two = await createUser({ role: 'admin', balance: 15_000 });
    three = await createUser({ balance: 10_000 });
    const blocked = await createUser({ status: 'blocked', balance: 700 });
    const pending = await createUser({ status: 'pending', balance: 800 });
    const qa = await createUser({ balance: 900 });
    await sql('update public.profiles set is_test = true where id = $1', [qa.id]);
    await round(one_.id, 1_000, 3_000);
    await round(two.id, 500, 2_500);
    await round(three.id, 100, 0);
    await round(qa.id, 100, 5_000);
    await sql('update public.profiles set lose_streak_slots = 3, lose_streak_roulette = 4 where id = any($1)', [[three.id, qa.id]]);
    season = await openSeason();

    const answers = await Promise.all([close(one_, season), close(two, season)]);
    const won = answers.find((a) => !a.error)!;
    expect(answers.find((a) => a.error)!.error!.message).toBe('request_conflict');
    const next = await openSeason();
    expect(won.data).toEqual({ closed_season_id: season, new_season_id: next, players_reset: 3 });

    const names = [one_.username, two.username].sort();
    expect(await results(season)).toEqual([
      { rank: 1, username: names[0], net: '2000', balance: names[0] === one_.username ? '12000' : '17000', rounds: '1' },
      { rank: 1, username: names[1], net: '2000', balance: names[1] === one_.username ? '12000' : '17000', rounds: '1' },
      { rank: 2, username: three.username, net: '-100', balance: '9900', rounds: '1' },
    ]);
    for (const [user, delta] of [[one_, -2_000], [two, -7_000], [three, 100]] as const) {
      expect((await ledgerOf(user.id)).at(-1)).toMatchObject({ type: 'season_reset', amount: delta, balance_after: 10_000, season_id: next });
      expect(await success(user.client.rpc('get_me'))).toMatchObject({ balance: 10_000, season_net: 0, rank: 1, lose_streak_slots: 0, lose_streak_roulette: 0 });
    }
    expect([await balanceOf(blocked.id), await balanceOf(pending.id), await balanceOf(qa.id)]).toEqual([700, 800, 5_800]);
    expect(await one('select lose_streak_slots from public.profiles where id = $1', [qa.id])).toEqual({ lose_streak_slots: 3 });
    const boundary = await sql(`select s.started_at = p.ended_at as same from public.seasons s, public.seasons p where s.id = $1 and p.id = $2`, [next, season]);
    expect(boundary).toEqual([{ same: true }]);
    expect(await sql("select 1 from public.admin_log where action = 'admin_new_season' and admin_id = any($1)", [[one_.id, two.id]])).toHaveLength(1);
    expect(await unreconciled()).toEqual([]);
  });

  it('gives no second bonus on the day of the reset', async () => {
    await fund(three.id, -100);
    expect(await success(three.client.rpc('claim_daily_bonus'))).toEqual({ credited: 0, balance: 9_900 });
  });

  it('answers a repeated id with the first result and refuses a stale season', async () => {
    const expected = await openSeason();
    const requestId = randomUUID();
    const first = await success(close(one_, expected, ' Третій ', requestId));
    expect(await success(close(one_, expected, 'Третій', requestId))).toEqual(first);
    expect(await failure(close(one_, expected, 'Інший', requestId))).toBe('request_conflict');
    expect(await failure(close(one_, expected))).toBe('request_conflict');
    expect(await failure(close(three, expected))).toBe('forbidden');
    for (const name of ['', '  ', 'x'.repeat(61)]) expect(await failure(close(one_, await openSeason(), name))).toBe('invalid_input');
    expect(await one('select name from public.seasons where ended_at is null')).toEqual({ name: 'Третій' });
  });

  it('shows the hall newest first without internal ids, also after a deletion (A38)', async () => {
    const hall = await success<Array<{ season_id: number; top: Array<Record<string, unknown>> }>>(three.client.rpc('get_hall_of_fame'));
    expect(hall.map((s) => s.season_id)).toEqual((await sql<{ id: number }>('select id from public.seasons where ended_at is not null order by ended_at desc')).map((s) => s.id));
    const first = hall.find((s) => s.season_id === season)!;
    expect(first.top.map((r) => r.rank)).toEqual([1, 1, 2]);
    expect(Object.keys(first.top[0]!).sort()).toEqual(['balance', 'net', 'rank', 'username']);
    expect(await failure(three.client.from('season_results').select('*'))).toMatch(/permission denied/);

    await success(one_.client.rpc('admin_purge_user', { p_user: three.id, p_reason: 'erasure_request' }));
    const after = await success<typeof hall>(two.client.rpc('get_hall_of_fame'));
    expect(after.find((s) => s.season_id === season)!.top[2]).toEqual({ rank: 2, username: 'видалений гравець', net: -100, balance: 9_900 });
    expect(await failure(three.client.rpc('get_hall_of_fame'))).toBe('not_approved');
    expect(await failure(anon().rpc('get_hall_of_fame'))).toMatch(/permission denied/);
  });
});

describe('season boundary (A37)', () => {
  it('puts a paused round into the closing season and a later one into the next', async () => {
    const admin = await createUser({ role: 'admin', balance: 10_000 });
    const player = await createUser({ balance: 10_000 });
    const old = await openSeason();
    await success(admin.client.rpc('withdraw', { p_amount: 50, p_request_id: randomUUID() }));
    // The spin holds the profile when the close arrives.
    const closing = await whileLocked(player.id, () => success<{ new_season_id: number }>(close(admin, old)), async (c) => {
      const { rows } = await c.query(`insert into public.game_rounds (user_id, game, request_id, request_payload, rules_version, bet, payout, outcome, season_id)
        values ($1, 'roulette', gen_random_uuid(), '{}', 'fixture', 400, 0, '{}', $2) returning id`, [player.id, old]);
      await c.query("select private.apply_ledger($1, 'bet', -400, $2, null, null, null, $3, clock_timestamp())", [player.id, rows[0].id, old]);
    });
    expect((await results(old)).find((r) => r.username === player.username)).toMatchObject({ net: '-400', balance: '9600' });

    // Now the close holds everything when a spin, a debit and an approval arrive.
    const newcomer = await createUser({ status: 'pending' });
    const c = await db.connect();
    let late;
    try {
      await c.query('begin');
      await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: admin.id, role: 'authenticated' })]);
      await c.query('select public.admin_new_season($1, $2, gen_random_uuid())', ['Після паузи', closing.new_season_id]);
      late = Promise.all([
        play(player, { game: 'roulette', bets: [{ type: 'red', amount: 100 }], requestId: randomUUID() }),
        admin.client.rpc('withdraw', { p_amount: 50, p_request_id: randomUUID() }),
        admin.client.rpc('admin_set_status', { p_user: newcomer.id, p_status: 'approved' }),
      ]);
      await new Promise((r) => setTimeout(r, 1_000));
      await c.query('commit');
    } finally {
      c.release();
    }
    const [spin, debit, approval] = await late;
    expect([spin.status, debit.error, approval.error]).toEqual([200, null, null]);
    const current = await openSeason();
    expect(spin.body.balanceBefore).toBe(10_000);
    expect(await sql('select season_id from public.game_rounds where user_id = $1 order by created_at', [player.id])).toEqual([{ season_id: old }, { season_id: current }]);
    expect((await ledgerOf(admin.id)).filter((l) => l.type === 'withdraw')).toMatchObject([{ season_id: old }, { season_id: current }]);
    expect((await results(closing.new_season_id)).map((r) => r.username)).not.toContain(newcomer.username);
    expect(await unreconciled()).toEqual([]);
  });
});

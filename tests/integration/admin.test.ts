import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anon, balanceOf, cleanUp, createUser, db, failure, newUsername, one, publishableKey, service, signIn, sql, success, track, url, whileLocked, type TestUser } from './support.ts';

let admin: TestUser;
let player: TestUser;
beforeAll(async () => {
  admin = await createUser({ role: 'admin' });
  player = await createUser();
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const adminCalls = (user: TestUser, target: string) => ({
  list: user.client.rpc('admin_list_users'),
  status: user.client.rpc('admin_set_status', { p_user: target, p_status: 'approved' }),
  test: user.client.rpc('admin_set_test', { p_user: target, p_is_test: true }),
  adjust: user.client.rpc('admin_adjust_balance', { p_user: target, p_amount: 5, p_comment: 'x', p_request_id: randomUUID() }),
});

describe('authorization (test 4)', () => {
  it('forbids admin RPCs to a player', async () => {
    for (const [name, call] of Object.entries(adminCalls(player, admin.id))) expect(await failure(call), name).toBe('forbidden');
  });

  it.each([
    ['blocked', "status = 'blocked'"],
    ['pending', "status = 'pending'"],
    ['stale terms', "terms_version = '1.2'"],
    ['test account', 'is_test = true'],
    ['in erasure', "erasure_state = 'requested'"],
  ])('forbids admin RPCs to an admin who is %s', async (_name, patch) => {
    const lapsed = await createUser({ role: 'admin' });
    await sql(`update public.profiles set ${patch} where id = $1`, [lapsed.id]);
    for (const [name, call] of Object.entries(adminCalls(lapsed, player.id))) expect(await failure(call), name).toBe('forbidden');
  });

  it('rechecks the role after waiting for the lock (A04, A27)', async () => {
    const lapsing = await createUser({ role: 'admin' });
    const target = await createUser({ balance: 100 });
    const revoke = (c: { query: (q: string, v: unknown[]) => Promise<unknown> }) =>
      c.query("update public.profiles set role = 'player' where id = $1", [lapsing.id]);
    expect(await whileLocked(lapsing.id, () => failure(lapsing.client.rpc('admin_adjust_balance', {
      p_user: target.id, p_amount: 5, p_comment: 'x', p_request_id: randomUUID(),
    })), revoke)).toBe('forbidden');
    await sql("update public.profiles set role = 'admin' where id = $1", [lapsing.id]);
    expect(await whileLocked(lapsing.id, () => failure(lapsing.client.rpc('admin_set_status', {
      p_user: target.id, p_status: 'blocked',
    })), revoke)).toBe('forbidden');
    expect(await balanceOf(target.id)).toBe(100);
    expect(await one('select status from public.profiles where id = $1', [target.id])).toEqual({ status: 'approved' });
  });
});

describe('admin_list_users and admin_set_status', () => {
  it('approves a pending player, who then starts at 10,000', async () => {
    const newcomer = await createUser({ status: 'pending' });
    const pending = await success<Array<{ id: string }>>(admin.client.rpc('admin_list_users', { p_status: 'pending' }));
    expect(pending.map((u) => u.id)).toContain(newcomer.id);
    await success(admin.client.rpc('admin_set_status', { p_user: newcomer.id, p_status: 'approved' }));
    expect(await success(newcomer.client.rpc('claim_daily_bonus'))).toEqual({ credited: 10_000, balance: 10_000 });
    expect(await success(newcomer.client.rpc('get_me'))).toMatchObject({ status: 'approved', balance: 10_000, season_net: 0, rank: expect.any(Number) });
    expect(await one('select admin_id, action, payload from public.admin_log where target_user = $1', [newcomer.id]))
      .toEqual({ admin_id: admin.id, action: 'admin_set_status', payload: { from: 'pending', to: 'approved' } });
  });

  it('refuses own account, unknown values, unknown users and frozen accounts', async () => {
    const set = (user: string, status: string) => admin.client.rpc('admin_set_status', { p_user: user, p_status: status });
    expect(await failure(set(admin.id, 'blocked'))).toBe('self_action');
    expect(await failure(set(player.id, 'vip'))).toBe('invalid_input');
    expect(await failure(set(randomUUID(), 'blocked'))).toBe('not_found');
    expect(await failure(admin.client.rpc('admin_list_users', { p_status: 'vip' }))).toBe('invalid_input');
    const frozen = await createUser({ status: 'blocked' });
    await sql("update public.profiles set erasure_state = 'auth_pending' where id = $1", [frozen.id]);
    expect(await failure(set(frozen.id, 'approved'))).toBe('erasure_pending');
  });
});

describe('admin_set_test', () => {
  const setTest = (user: string, value: boolean) => admin.client.rpc('admin_set_test', { p_user: user, p_is_test: value });

  it('toggles a fresh account and logs each change once', async () => {
    const user = await createUser();
    await success(setTest(user.id, true));
    await success(setTest(user.id, true));
    await success(setTest(user.id, false));
    expect(await sql('select payload from public.admin_log where target_user = $1 order by id', [user.id]))
      .toEqual([{ payload: { is_test: true } }, { payload: { is_test: false } }]);
  });

  it('rejects accounts with history and admins (SPEC 3.1.16)', async () => {
    const funded = await createUser({ balance: 5 });
    const requested = await createUser();
    await success(requested.client.rpc('request_deposit', { p_amount: 100, p_request_id: randomUUID() }));
    const resolved = await createUser();
    await success(resolved.client.rpc('get_club_receipt', { p_request_id: randomUUID(), p_kind: 'club', p_resolve: true }));
    const otherAdmin = await createUser({ role: 'admin' });
    for (const user of [funded, requested, resolved, otherAdmin]) expect(await failure(setTest(user.id, true))).toBe('invalid_input');
    expect(await failure(setTest(admin.id, true))).toBe('self_action');
  });
});

describe('leaderboard', () => {
  it('ranks by season net with shared ranks and hides test, pending and blocked users', async () => {
    const [a, b, c, qa, blocked] = await Promise.all([
      createUser({ balance: 5_000 }), createUser({ balance: 100 }), createUser({ balance: 10_000 }), createUser(), createUser(),
    ]);
    const round = (id: string, bet: number, payout: number, pocket = 'club') => sql(`insert into public.game_rounds
      (user_id, game, request_id, pocket, request_payload, rules_version, season_id, bet, payout, outcome)
      values ($1, 'roulette', gen_random_uuid(), $4, '{}', 'roulette-1.0', (select id from public.seasons where ended_at is null), $2, $3, '{}')`,
    [id, bet, payout, pocket]);
    await round(a.id, 1_000_000, 3_000_000);
    await round(b.id, 1_000_000, 3_000_000);
    await round(c.id, 100, 0);
    await round(c.id, 100, 5_000_000, 'devnet');
    await round(qa.id, 100, 9_000_000);
    await round(blocked.id, 100, 9_000_000);
    await sql('update public.profiles set is_test = true where id = $1', [qa.id]);
    await sql("update public.profiles set status = 'blocked' where id = $1", [blocked.id]);

    interface Row { rank: number; username: string; net: number; rounds: number; balance: number; is_me: boolean }
    const rows = await success<Row[]>(a.client.rpc('get_leaderboard', { p_limit: 1000 }));
    const names = rows.map((r) => r.username);
    expect(rows.slice(0, 2).map((r) => [r.rank, r.net])).toEqual([[1, 2_000_000], [1, 2_000_000]]);
    expect(names.slice(0, 2)).toEqual([a.username, b.username].sort());
    expect(rows.find((r) => r.username === c.username)).toMatchObject({ net: -100, rounds: 1, balance: 10_000, is_me: false });
    expect(rows.find((r) => r.username === a.username)!.is_me).toBe(true);
    for (const hidden of [qa, blocked]) expect(names).not.toContain(hidden.username);
    // Ranks are dense: the player right after the tie is second.
    expect(rows.find((r) => r.net < 2_000_000)!.rank).toBe(2);
    expect(await success(a.client.rpc('get_me'))).toMatchObject({ rank: 1, season_net: 2_000_000 });
    expect(await success(qa.client.rpc('get_me'))).toMatchObject({ rank: null, season_net: null, is_test: true });
    expect(await success<Row[]>(a.client.rpc('get_leaderboard', { p_limit: 1 }))).toHaveLength(1);
    expect(await failure(a.client.rpc('get_leaderboard', { p_limit: 0 }))).toBe('invalid_input');
    expect(Object.keys(rows[0]!).sort()).toEqual(['balance', 'is_me', 'net', 'rank', 'rounds', 'username']);
  });

  it('sends a net above 2^53 − 1 exactly', async () => {
    const user = await createUser();
    for (let i = 0; i < 2; i++) {
      await sql(`insert into public.game_rounds
        (user_id, game, request_id, request_payload, rules_version, season_id, bet, payout, outcome)
        values ($1, 'slots', gen_random_uuid(), '{}', 'slots-2.0', (select id from public.seasons where ended_at is null), 1, $2, '{}')`,
      [user.id, i === 0 ? '9007199254740991' : '4']);
    }
    // 9007199254740990 + 3 = 9007199254740993, which a JSON number would round.
    expect(await success(user.client.rpc('get_me'))).toMatchObject({ season_net: '9007199254740993' });
    const rows = await success<Array<{ net: string; is_me: boolean }>>(
      user.client.rpc('get_leaderboard', { p_limit: 1000 }).select('net::text,is_me'));
    expect(rows.find((r) => r.is_me)!.net).toBe('9007199254740993');
  });
});

describe('admin-users function', () => {
  const invoke = async (token: string | null, body: unknown, method = 'POST') => {
    const response = await fetch(`${url}/functions/v1/admin-users`, {
      method,
      headers: { apikey: publishableKey, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() as Record<string, string> };
  };
  const token = async (user: TestUser) => (await user.client.auth.getSession()).data.session!.access_token;
  const create = (username: string) => ({ action: 'create_test_user', username });

  it('rejects visitors and non-admins (test 24)', async () => {
    const username = newUsername();
    expect((await invoke(null, create(username))).status).toBe(401);
    expect((await invoke('not-a-jwt', create(username))).status).toBe(401);
    expect(await invoke(await token(player), create(username))).toEqual({ status: 403, body: { error: 'forbidden' } });
    expect(await success(anon().rpc('check_username', { p_username: username }))).toBe('ok');
  });

  it('creates an approved QA account that can sign in and play as test', async () => {
    const username = newUsername();
    const { status, body } = await invoke(await token(admin), create(username));
    expect(status).toBe(200);
    track(body.userId!);
    expect(Object.keys(body).sort()).toEqual(['email', 'password', 'userId']);
    expect(body.email).toMatch(/^test\+[a-z0-9]{8}@patrioty\.invalid$/);
    expect(body.password).toHaveLength(16);
    const qa = await signIn(body.email!, body.password!);
    expect(await success(qa.rpc('get_me'))).toMatchObject({ username, status: 'approved', is_test: true, terms_ok: true, rank: null });
    expect(await success(qa.rpc('claim_daily_bonus'))).toEqual({ credited: 10_000, balance: 10_000 });
    const log = await one('select admin_id, action, payload from public.admin_log where target_user = $1', [body.userId]);
    expect(log).toEqual({ admin_id: admin.id, action: 'create_test_user', payload: {} });
  });

  it('validates the request', async () => {
    const t = await token(admin);
    for (const body of [{}, create('x'), { ...create(newUsername()), extra: 1 }, { action: 'delete_user', userId: player.id, reason: 'test_cleanup' }]) {
      expect(await invoke(t, body), JSON.stringify(body)).toEqual({ status: 400, body: { error: 'invalid_request' } });
    }
    expect(await invoke(t, create(player.username))).toEqual({ status: 409, body: { error: 'username_taken' } });
    expect((await invoke(t, null, 'PUT')).status).toBe(405);
  });

  it('completes only a fresh account made by the function', async () => {
    const complete = (actor: string, user: string) => service.rpc('service_complete_test_user', { p_actor: actor, p_user: user });
    const ordinary = await createUser({ status: 'pending' });
    expect(await failure(complete(player.id, ordinary.id))).toBe('forbidden');
    expect(await failure(complete(admin.id, ordinary.id))).toBe('invalid_input');
    expect(await failure(admin.client.rpc('service_complete_test_user', { p_actor: admin.id, p_user: ordinary.id }))).toMatch(/permission denied/);
  });
});

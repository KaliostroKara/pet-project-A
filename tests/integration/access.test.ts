import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anon, balanceOf, cleanUp, createUser, db, failure, fund, service, sql, success, type TestUser } from './support.ts';

let player: TestUser;
let other: TestUser;

beforeAll(async () => {
  player = await createUser({ balance: 500 });
  other = await createUser({ balance: 700 });
});
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const DENIED = /permission denied/;

describe('direct table access', () => {
  it('denies balance updates and any profile write (test 1)', async () => {
    expect(await failure(player.client.from('profiles').update({ balance: 1_000_000 }).eq('id', player.id))).toMatch(DENIED);
    expect(await failure(player.client.from('profiles').update({ role: 'admin' }).eq('id', player.id))).toMatch(DENIED);
    expect(await failure(player.client.from('profiles').delete().eq('id', player.id))).toMatch(DENIED);
    expect(await balanceOf(player.id)).toBe(500);
  });

  it('denies inserts into ledger and game_rounds (test 2)', async () => {
    expect(await failure(player.client.from('ledger').insert({
      user_id: player.id, type: 'admin_credit', amount: 5, balance_after: 505,
    }))).toMatch(DENIED);
    expect(await failure(player.client.from('game_rounds').insert({
      user_id: player.id, game: 'slots', request_id: randomUUID(), request_payload: {}, rules_version: 'slots-2.0',
      bet: 10, payout: 0, outcome: {},
    }))).toMatch(DENIED);
  });

  it('shows a player only their own rows and only display columns', async () => {
    const profiles = await success<Array<{ id: string }>>(player.client.from('profiles').select('id, balance'));
    expect(profiles.map((p) => p.id)).toEqual([player.id]);
    const ledger = await success<Array<{ user_id: string }>>(player.client.from('ledger').select('user_id, amount'));
    expect(ledger).toHaveLength(1);
    expect(ledger[0]!.user_id).toBe(player.id);
    for (const column of ['created_by', 'comment']) {
      expect(await failure(player.client.from('ledger').select(column))).toMatch(DENIED);
    }
    expect(await failure(player.client.from('deposit_requests').select('reviewed_by'))).toMatch(DENIED);
    expect(await failure(player.client.from('profiles').select('erasure_reason'))).toMatch(DENIED);
  });

  it('closes the operator tables and the private schema', async () => {
    for (const table of ['admin_log', 'game_config', 'weather_cache', 'season_results']) {
      expect(await failure(player.client.from(table).select('*')), table).toMatch(DENIED);
    }
    expect(await failure(player.client.schema('private').from('club_receipts').select('*'))).toMatch(/schema/i);
    expect(await failure(player.client.schema('private').rpc('is_admin'))).toMatch(/schema/i);
  });

  it('gives anon nothing but the two public functions', async () => {
    const visitor = anon();
    for (const table of ['profiles', 'ledger', 'game_rounds', 'deposit_requests', 'mascot_phrases', 'seasons']) {
      expect(await failure(visitor.from(table).select('*')), table).toMatch(DENIED);
    }
    expect(await failure(visitor.rpc('get_me'))).toMatch(DENIED);
    expect(await failure(visitor.rpc('claim_daily_bonus'))).toMatch(DENIED);
    expect(await success(visitor.rpc('get_public_config'))).toMatchObject({ terms_version: '1.3', daily_floor: 10_000 });
  });

  it('gives the server key no direct writes either', async () => {
    expect(await failure(service.from('profiles').update({ balance: 1 }).eq('id', player.id))).toMatch(DENIED);
    expect(await failure(service.from('ledger').delete().eq('user_id', player.id))).toMatch(DENIED);
  });

  it('hides protected rows from pending, blocked and stale-terms accounts', async () => {
    const seasons = () => other.client.from('seasons').select('id');
    expect(await success<unknown[]>(seasons())).toEqual(await sql('select id from public.seasons'));
    for (const patch of ["status = 'pending'", "status = 'blocked'", "terms_version = '1.2'"]) {
      await sql(`update public.profiles set status = 'approved', terms_version = '1.3' where id = $1`, [other.id]);
      await sql(`update public.profiles set ${patch} where id = $1`, [other.id]);
      expect(await success<unknown[]>(seasons()), patch).toHaveLength(0);
      expect(await success<unknown[]>(other.client.from('profiles').select('id')), patch).toHaveLength(0);
      expect(await success<unknown[]>(other.client.from('ledger').select('id')), patch).toHaveLength(0);
    }
  });
});

describe('history is append-only', () => {
  it('rejects changes even for the table owner without the purge flag', async () => {
    await expect(sql('update public.ledger set amount = 1 where user_id = $1', [player.id])).rejects.toThrow('append_only');
    await expect(sql('delete from public.ledger where user_id = $1', [player.id])).rejects.toThrow('append_only');
    await expect(sql('truncate public.ledger cascade')).rejects.toThrow('append_only');
  });

  it('accepts a purge flag only for the flagged profile', async () => {
    const c = await db.connect();
    try {
      await c.query('begin');
      await c.query("select set_config('app.purge', $1, true)", [other.id]);
      await expect(c.query('delete from public.ledger where user_id = $1', [player.id])).rejects.toThrow('append_only');
    } finally {
      await c.query('rollback');
      c.release();
    }
  });

  it('never lets a balance go below zero', async () => {
    await expect(fund(player.id, -501)).rejects.toThrow('insufficient_funds');
    await expect(sql('update public.profiles set balance = -1 where id = $1', [player.id])).rejects.toThrow('profiles_balance_check');
  });
});

describe('catalog', () => {
  it('enables RLS on every public table', async () => {
    expect(await sql(`select relname from pg_class where relnamespace = 'public'::regnamespace
      and relkind in ('r', 'p') and not relrowsecurity`)).toEqual([]);
  });

  it('fixes an empty search path on every definer function', async () => {
    expect(await sql(`select proname from pg_proc
      where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prosecdef
        and not coalesce(proconfig, '{}') @> array['search_path=""']`)).toEqual([]);
  });

  it('grants exactly the intended functions', async () => {
    const rows = await sql<{ role: string; fn: string }>(`
      select r.rolname as role, n.nspname || '.' || p.proname as fn
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      cross join pg_roles r
      where n.nspname in ('public', 'private') and r.rolname in ('anon', 'authenticated', 'service_role')
        and has_function_privilege(r.oid, p.oid, 'execute') order by 1, 2`);
    const granted = (role: string) => rows.filter((r) => r.role === role).map((r) => r.fn);
    expect(granted('anon')).toEqual(['public.check_username', 'public.get_public_config']);
    expect(granted('service_role')).toEqual([
      'public.service_complete_test_user', 'public.service_weather_begin', 'public.service_weather_finish',
      'public.service_weather_peek', 'public.wallet_settle_round',
    ]);
    expect(granted('authenticated')).toEqual([
      'private.is_admin', 'private.is_approved',
      'public.accept_terms', 'public.admin_adjust_balance', 'public.admin_get_config', 'public.admin_ledger',
      'public.admin_list_deposits', 'public.admin_list_users', 'public.admin_new_season', 'public.admin_purge_user',
      'public.admin_reconcile', 'public.admin_reset_player', 'public.admin_review_deposit', 'public.admin_save_phrase',
      'public.admin_set_status', 'public.admin_set_test', 'public.admin_stats', 'public.admin_update_config',
      'public.check_username', 'public.claim_daily_bonus', 'public.get_club_receipt', 'public.get_hall_of_fame',
      'public.get_leaderboard', 'public.get_me', 'public.get_public_config', 'public.get_satellite',
      'public.request_deposit', 'public.withdraw',
    ]);
  });

  it('keeps new functions closed by default', async () => {
    const c = await db.connect();
    try {
      await c.query('begin');
      await c.query('create function public.probe() returns int language sql as $$ select 1 $$');
      await c.query('create function private.probe() returns int language sql as $$ select 1 $$');
      const { rows } = await c.query(`select r.rolname, p.oid::regprocedure from pg_proc p cross join pg_roles r
        where p.proname = 'probe' and r.rolname in ('anon', 'authenticated', 'service_role')
          and has_function_privilege(r.oid, p.oid, 'execute')`);
      expect(rows).toEqual([]);
    } finally {
      await c.query('rollback');
      c.release();
    }
  });

  it('prepares the two wallet hooks and nothing else', async () => {
    expect(await sql('select wallet_enabled from public.game_config')).toEqual([{ wallet_enabled: false }]);
    expect(await sql(`select column_default from information_schema.columns
      where table_name = 'game_rounds' and column_name = 'pocket'`)).toEqual([{ column_default: "'club'::text" }]);
    expect(await sql(`select relname from pg_class where relnamespace in ('public'::regnamespace, 'private'::regnamespace)
      and relkind = 'r' and relname ~ 'wallet|devnet|token'`)).toEqual([]);
  });
});

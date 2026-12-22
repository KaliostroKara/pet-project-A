import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { actAs, balanceOf, cleanUp, createUser, db, failure, fund, ledgerOf, one, resetConfig, rpcAt, setConfig, sql, success, unreconciled, whileLocked } from './support.ts';

afterEach(resetConfig);
afterAll(async () => {
  await cleanUp();
  await db.end();
});

interface Claim { credited: number; balance: number }
const CLAIM = 'public.claim_daily_bonus()';
const bonusDate = async (id: string) =>
  (await one<{ d: string }>('select last_bonus_date::text as d from public.profiles where id = $1', [id])).d;

describe('claim_daily_bonus', () => {
  it('starts a new player at exactly 10,000 and adds nothing on reload (test 8)', async () => {
    const user = await createUser();
    expect(await success(user.client.rpc('claim_daily_bonus'))).toEqual({ credited: 10_000, balance: 10_000 });
    expect(await success(user.client.rpc('claim_daily_bonus'))).toEqual({ credited: 0, balance: 10_000 });
    expect(await success(user.client.rpc('claim_daily_bonus'))).toEqual({ credited: 0, balance: 10_000 });
    expect(await ledgerOf(user.id)).toMatchObject([{ type: 'daily_bonus', amount: 10_000, balance_after: 10_000 }]);
  });

  it('credits two simultaneous first claims once (A02)', async () => {
    const user = await createUser({ balance: 9_700 });
    const results = await Promise.all([1, 2].map(() => success<Claim>(user.client.rpc('claim_daily_bonus'))));
    expect(results.map((r) => r.credited).sort((a, b) => a - b)).toEqual([0, 300]);
    expect(await balanceOf(user.id)).toBe(10_000);
    expect((await ledgerOf(user.id)).filter((l) => l.type === 'daily_bonus')).toHaveLength(1);
  });

  it('consumes a day without credit and pays again only after Kyiv midnight (A02, A03)', async () => {
    const user = await createUser({ balance: 10_500, lastBonusDate: '2026-12-14' });
    const at = (t: string) => rpcAt<Claim>(t, user.id, CLAIM);
    // Day two at 10,500: no credit, but the day is used.
    expect(await at('2026-12-15T09:00:00+02')).toEqual({ credited: 0, balance: 10_500 });
    expect(await bonusDate(user.id)).toBe('2026-12-15');
    await fund(user.id, -1_000);
    // The UTC date changes at 02:00 Kyiv time, which must not matter.
    expect(await at('2026-12-15T23:59:59.999+02')).toEqual({ credited: 0, balance: 9_500 });
    expect(await at('2026-12-16T00:00:00+02')).toEqual({ credited: 500, balance: 10_000 });
    await fund(user.id, -100);
    expect(await at('2026-12-16T01:59:59+02')).toEqual({ credited: 0, balance: 9_900 });
    expect(await at('2026-12-16T02:00:01+02')).toEqual({ credited: 0, balance: 9_900 });
  });

  it('uses the summer offset of Kyiv', async () => {
    const user = await createUser({ balance: 9_000, lastBonusDate: '2026-07-01' });
    expect(await rpcAt<Claim>('2026-07-01T20:59:59Z', user.id, CLAIM)).toMatchObject({ credited: 0 });
    expect(await rpcAt<Claim>('2026-07-01T21:00:00Z', user.id, CLAIM)).toMatchObject({ credited: 1_000 });
  });

  it('dates a claim by the time after its lock wait (A26)', async () => {
    const user = await createUser({ balance: 9_700, lastBonusDate: '2026-12-12' });
    await sql('create schema test_fixture');
    try {
      await sql("create table test_fixture.clock as select '2026-12-12T23:59:59+02'::timestamptz as at");
      const claim = async (): Promise<Claim> => {
        const c = await db.connect();
        try {
          await c.query('begin');
          await c.query(`create or replace function private.decision_now() returns timestamptz language sql volatile
            set search_path = '' as $$ select at from test_fixture.clock $$`);
          await actAs(c, user.id);
          const { rows } = await c.query<{ r: Claim }>(`select ${CLAIM} as r`);
          await c.query('reset role');
          await c.query(`create or replace function private.decision_now() returns timestamptz language sql volatile
            set search_path = '' as $$ select clock_timestamp() $$`);
          await c.query('commit');
          return rows[0]!.r;
        } finally {
          c.release();
        }
      };
      const result = await whileLocked(user.id, claim, (c) =>
        c.query("update test_fixture.clock set at = '2026-12-13T00:00:01+02'"));
      expect(result).toEqual({ credited: 300, balance: 10_000 });
      expect(await claim()).toEqual({ credited: 0, balance: 10_000 });
      expect(await claim()).toEqual({ credited: 0, balance: 10_000 });
    } finally {
      await sql('drop schema test_fixture cascade');
    }
    expect(await bonusDate(user.id)).toBe('2026-12-13');
    const bonus = (await ledgerOf(user.id)).filter((l) => l.type === 'daily_bonus');
    expect(bonus).toHaveLength(1);
    expect(bonus[0]!.created_at.toISOString()).toBe('2026-12-12T22:00:01.000Z');
  });

  it.each([[10_000], [10_500]])('gives nothing at %i on a new day (A26)', async (balance) => {
    const user = await createUser({ balance, lastBonusDate: '2026-12-12' });
    expect(await rpcAt<Claim>('2026-12-13T10:00:00+02', user.id, CLAIM)).toEqual({ credited: 0, balance });
    expect(await bonusDate(user.id)).toBe('2026-12-13');
  });

  it('follows the configured floor (A43)', async () => {
    await setConfig({ daily_floor: 12_000 });
    const user = await createUser({ balance: 11_700, lastBonusDate: '2026-12-01' });
    expect(await success(user.client.rpc('claim_daily_bonus'))).toEqual({ credited: 300, balance: 12_000 });
    expect(await success(user.client.rpc('claim_daily_bonus'))).toEqual({ credited: 0, balance: 12_000 });
  });
});

describe('access states (test 9, A04 on M1 paths)', () => {
  it.each(['pending', 'blocked'] as const)('denies every protected action to a %s profile', async (status) => {
    const user = await createUser({ status, balance: 300 });
    const calls = {
      claim: user.client.rpc('claim_daily_bonus'),
      withdraw: user.client.rpc('withdraw', { p_amount: 100, p_request_id: randomUUID() }),
      deposit: user.client.rpc('request_deposit', { p_amount: 100, p_request_id: randomUUID() }),
      leaderboard: user.client.rpc('get_leaderboard'),
      receipt: user.client.rpc('get_club_receipt', { p_request_id: randomUUID(), p_kind: 'club', p_resolve: true }),
    };
    for (const [name, call] of Object.entries(calls)) expect(await failure(call), name).toBe('not_approved');
    expect(await balanceOf(user.id)).toBe(300);
    expect(await sql('select 1 from private.club_receipts where actor_id = $1', [user.id])).toEqual([]);
  });

  it('applies terms published while a claim waits (A27)', async () => {
    const user = await createUser({ balance: 9_000 });
    const message = await whileLocked(user.id, () => failure(user.client.rpc('claim_daily_bonus')),
      (c) => c.query("update public.game_config set terms_version = '1.4', terms_date = '2026-12-20'"));
    expect(message).toBe('terms_required');
    expect(await balanceOf(user.id)).toBe(9_000);
  });

  it('applies a block that lands while a claim waits', async () => {
    const user = await createUser({ balance: 9_000 });
    const message = await whileLocked(user.id, () => failure(user.client.rpc('claim_daily_bonus')),
      (c) => c.query("update public.profiles set status = 'blocked' where id = $1", [user.id]));
    expect(message).toBe('not_approved');
    expect(await balanceOf(user.id)).toBe(9_000);
  });
});

it('leaves every ledger reconciled', async () => {
  expect(await unreconciled()).toEqual([]);
});

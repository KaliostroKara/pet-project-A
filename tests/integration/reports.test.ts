import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanUp, createUser, db, failure, one, resetConfig, round, sql, success, type TestUser } from './support.ts';

let admin: TestUser;
let player: TestUser;
let qa: TestUser;
beforeAll(async () => {
  admin = await createUser({ role: 'admin' });
  player = await createUser({ balance: 10_000 });
  qa = await createUser({ balance: 10_000 });
  await sql('update public.profiles set is_test = true where id = $1', [qa.id]);
});
afterEach(async () => {
  await resetConfig();
  await sql("delete from private.published_terms where version <> '1.3'");
  await sql('update public.game_config set satellite_goal = 1000000');
});
afterAll(async () => {
  await sql("delete from public.mascot_phrases where source_no is null");
  await cleanUp();
  await db.end();
});

describe('admin_ledger (A14)', () => {
  interface Row { id: string; type: string; username: string; comment: string | null; created_by_name: string | null; created_at: string }
  const page = (args: object) => success<Row[]>(admin.client.rpc('admin_ledger', args));

  it('pages one by one through entries that share a timestamp', async () => {
    const user = await createUser({ balance: 1_000 });
    await round(user.id, 100, 300, { at: '2026-12-20T10:00:00.123456Z' });
    await round(user.id, 100, 0, { at: '2026-12-20T10:00:00.123456Z' });
    const seen: Row[] = [];
    for (;;) {
      const last = seen.at(-1);
      const [row] = await page({ p_user: user.id, p_limit: 1, p_before: last?.created_at ?? null, p_before_id: last?.id ?? null });
      if (!row) break;
      seen.push(row);
    }
    const all = await sql<{ id: string; type: string }>('select id::text, type from public.ledger where user_id = $1 order by created_at desc, id desc', [user.id]);
    expect(seen.map(({ id, type }) => ({ id, type }))).toEqual(all);
    expect(seen).toHaveLength(4);
    expect(seen.every((r) => typeof r.id === 'string' && r.username === user.username)).toBe(true);
  });

  it('names the admin and the private comment only to admins', async () => {
    const user = await createUser();
    await success(admin.client.rpc('admin_adjust_balance', { p_user: user.id, p_amount: 5, p_comment: 'приватно', p_request_id: randomUUID() }));
    expect(await page({ p_user: user.id })).toMatchObject([{ comment: 'приватно', created_by_name: admin.username }]);
    expect(await failure(user.client.rpc('admin_ledger'))).toBe('forbidden');
  });

  it('needs both cursor values and a sensible page size', async () => {
    for (const args of [{ p_before: '2026-01-01T00:00:00Z' }, { p_before_id: 5 }, { p_limit: 0 }, { p_limit: 501 }]) {
      expect(await failure(admin.client.rpc('admin_ledger', args)), JSON.stringify(args)).toBe('invalid_input');
    }
  });
});

describe('admin_stats (tests 17, A16)', () => {
  const stats = (from: string, to: string) => success<Record<string, never>>(admin.client.rpc('admin_stats', { p_from: from, p_to: to }));
  const slot = (part: object) => ({ bus: null, blackout: null, lendLease: null, envelopes: null, freeSpins: null, confiscated: 0, ...part });

  it('counts only Club rounds of real players inside the window', async () => {
    await round(player.id, 100, 200, { at: '2020-01-01T21:59:00Z' });
    await round(player.id, 300, 0, { at: '2020-01-01T22:00:00Z' }); // already 2 January in Kyiv
    await round(player.id, 5_000, 0, { at: '2020-01-02T10:00:00Z' }); // the excluded end
    await round(qa.id, 100, 900, { at: '2020-01-01T21:00:00Z' });
    const s = await stats('2020-01-01T00:00:00Z', '2020-01-02T10:00:00Z');
    expect(s).toEqual({
      games: {
        roulette: { rounds: 2, bet: 400, payout: 200, rtp: 0.5, ggr: 200, avg_bet: 200 },
        slots: { rounds: 0, bet: 0, payout: 0, rtp: null, ggr: 0, avg_bet: null },
      },
      daily_active: [{ day: '2020-01-01', players: 1 }, { day: '2020-01-02', players: 1 }],
      top_wins: [{ username: player.username, game: 'roulette', bet: 100, payout: 200, net: 100, created_at: expect.any(String) }],
      slot_features: { bus: 0, blackout: 0, lend_lease: 0, envelopes: 0, freespins: 0, confiscated_rounds: 0, confiscated_amount: 0 },
      totals: { daily_bonus: 0, admin_credit: 0, admin_debit: 0, deposit: 0, withdraw: 0 },
    });
  });

  it('counts each slot feature once and sums exact excess', async () => {
    const at = '2021-01-01T10:00:00Z';
    await round(player.id, 10, 0, { game: 'slots', at, outcome: slot({ bus: { reel: 1 }, lendLease: { multiplier: 2 }, freeSpins: { spins: [] } }) });
    await round(player.id, 10, 50, { game: 'slots', at, outcome: slot({ bus: { reel: 2 }, envelopes: { count: 3 }, confiscated: '9007199254740993' }) });
    const s = await stats('2021-01-01T00:00:00Z', '2021-01-02T00:00:00Z') as unknown as { slot_features: unknown };
    expect(s.slot_features).toEqual({
      bus: 2, blackout: 0, lend_lease: 1, envelopes: 1, freespins: 1, confiscated_rounds: 1, confiscated_amount: '9007199254740993',
    });
  });

  it('agrees with independent SQL over everything', async () => {
    const s = await stats('2000-01-01T00:00:00Z', '2100-01-01T00:00:00Z') as unknown as {
      games: Record<string, { bet: number; rounds: number }>; totals: Record<string, number>; top_wins: Array<{ net: number }>;
    };
    const own = await one<{ bet: string; n: string }>(`select coalesce(sum(bet), 0) as bet, count(*) as n from public.game_rounds
      where user_id in (select id from public.profiles where is_test = false)`);
    expect(s.games.slots!.bet + s.games.roulette!.bet).toBe(Number(own.bet));
    expect(s.games.slots!.rounds + s.games.roulette!.rounds).toBe(Number(own.n));
    const credit = await one<{ v: string }>(`select coalesce(sum(amount), 0) as v from public.ledger where type = 'admin_credit'
      and user_id in (select id from public.profiles where is_test = false)`);
    expect(s.totals.admin_credit).toBe(Number(credit.v));
    expect(s.top_wins.map((w) => w.net)).toEqual([...s.top_wins.map((w) => w.net)].sort((a, b) => b - a));
  });

  it('refuses a reversed window and players', async () => {
    const args = { p_from: '2020-01-02T00:00:00Z', p_to: '2020-01-01T00:00:00Z' };
    expect(await failure(admin.client.rpc('admin_stats', args))).toBe('invalid_input');
    expect(await failure(player.client.rpc('admin_stats', args))).toBe('forbidden');
  });
});

describe('admin_update_config (test 21)', () => {
  const update = (patch: unknown) => admin.client.rpc('admin_update_config', { p_patch: patch });

  it.each([
    { min_bet: 15 }, { min_bet: 0 }, { min_bet: 1010 }, { min_bet: '10' }, { min_bet: null }, { min_bet: 10.5 }, { daily_floor: 999 },
    { cooldown_ms: -1 }, { cooldown_ms: 10_001 }, { deposit_min: 99 }, { deposit_max: 10_000_001 }, { deposit_min: 200_000 },
    { roulette_max_bets: 101 }, { satellite_goal: 9_999 }, { terms_version: '' }, { terms_version: ' ' }, { terms_date: '2026-02-30' },
    { terms_date: 20261212 }, { wallet_enabled: true }, { bonus_tz: 'UTC' }, { id: 2 }, { min_bet: 20, unknown: 1 }, [], 'x',
    { terms_date: '2027-01-01' }, { terms_version: '1.4' },
  ])('refuses %j', async (patch) => {
    const before = await success(admin.client.rpc('admin_get_config'));
    expect(await failure(update(patch))).toBe('invalid_input');
    expect(await success(admin.client.rpc('admin_get_config'))).toEqual(before);
  });

  it('applies a valid patch and logs only the change', async () => {
    const config = await success(update({ min_bet: 20, satellite_goal: 50_000, cooldown_ms: 1000 }));
    expect(config).toMatchObject({ min_bet: 20, satellite_goal: 50_000, wallet_enabled: false });
    expect(await success(admin.client.rpc('admin_get_config'))).toEqual(config);
    const log = () => sql("select payload from public.admin_log where admin_id = $1 and action = 'admin_update_config' order by id desc", [admin.id]);
    expect((await log())[0]).toEqual({ payload: { before: { min_bet: 10, satellite_goal: 1_000_000 }, after: { min_bet: 20, satellite_goal: 50_000 } } });
    const entries = (await log()).length;
    await success(update({ min_bet: 20 }));
    await success(update({}));
    expect(await log()).toHaveLength(entries);
    expect(await failure(player.client.rpc('admin_update_config', { p_patch: { min_bet: 10 } }))).toBe('forbidden');
    expect(await failure(player.client.rpc('admin_get_config'))).toBe('forbidden');
  });

  it('publishes a new version once and stops everybody until they accept it', async () => {
    const other = await createUser({ role: 'admin', balance: 10_000 });
    await success(update({ terms_version: '1.4', terms_date: '2027-01-01' }));
    expect(await failure(other.client.rpc('claim_daily_bonus'))).toBe('terms_required');
    expect(await failure(update({ min_bet: 20 }))).toBe('forbidden');
    const accept = { p_version: '1.4', p_age_confirmed: true, p_accepted_terms: true, p_read_privacy: true, p_acknowledged_satire: true };
    await success(admin.client.rpc('accept_terms', accept));
    expect(await failure(update({ terms_date: '2027-02-02' }))).toBe('invalid_input');
    expect(await failure(update({ terms_version: '1.3', terms_date: '2027-02-02' }))).toBe('invalid_input');
    await sql("update public.profiles set terms_version = '1.3', accepted_terms_date = '2026-12-12' where id = $1", [admin.id]);
  });
});

describe('admin_save_phrase', () => {
  const save = (over: object = {}) => admin.client.rpc('admin_save_phrase',
    { p_id: null, p_mascot: 'major', p_situation: 'zero', p_text: 'Зеро, {name}.', p_active: true, ...over });

  it('adds a phrase once per id, edits it and logs both', async () => {
    const id = randomUUID();
    const first = await success(save({ p_id: id, p_text: '  Зеро, {name}.  ' }));
    expect(first).toEqual({ id, updated_at: expect.any(String) });
    expect(await success(save({ p_id: id }))).toEqual(first);
    await success(save({ p_id: id, p_active: false }));
    expect(await sql('select text, active, source_no from public.mascot_phrases where id = $1', [id])).toEqual([{ text: 'Зеро, {name}.', active: false, source_no: null }]);
    expect(await sql("select payload -> 'after' ->> 'active' as active from public.admin_log where payload ->> 'id' = $1 order by id", [id])).toEqual([{ active: 'true' }, { active: 'false' }]);
    // A player sees active phrases only.
    expect(await success<unknown[]>(player.client.from('mascot_phrases').select('id').eq('id', id))).toEqual([]);
  });

  it('keeps the seed number of an edited phrase', async () => {
    const seed = await one<{ id: string; text: string }>('select id, text from public.mascot_phrases where source_no = 93');
    await success(save({ p_id: seed.id, p_text: 'Нова редакція' }));
    expect(await one('select source_no, text from public.mascot_phrases where id = $1', [seed.id])).toEqual({ source_no: 93, text: 'Нова редакція' });
    await success(save({ p_id: seed.id, p_text: seed.text }));
  });

  it.each([
    { p_situation: 'bus', p_mascot: 'taras' }, { p_situation: 'party' }, { p_mascot: 'петро' }, { p_text: ' ' }, { p_text: 'x'.repeat(301) },
    { p_text: '{nmae}' }, { p_text: 'дужка {' }, { p_text: '{{name}}' }, { p_active: null },
  ])('refuses %j', async (over) => {
    expect(await failure(save(over))).toBe('invalid_input');
  });

  it('is closed to players', async () => {
    expect(await failure(player.client.rpc('admin_save_phrase', { p_id: null, p_mascot: 'major', p_situation: 'zero', p_text: 'x', p_active: true }))).toBe('forbidden');
  });
});

import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { anon, cleanUp, consents, createUser, db, failure, newUsername, one, resetConfig, setConfig, sql, success, track } from './support.ts';

afterEach(resetConfig);
afterAll(async () => {
  await cleanUp();
  await db.end();
});

const profile = (id: string) => one('select * from public.profiles where id = $1', [id]);

async function signUp(metadata: Record<string, unknown>) {
  const client = anon();
  const { data, error } = await client.auth.signUp({
    email: `${newUsername()}@patrioty.invalid`, password: `Pw-${randomUUID()}`, options: { data: metadata },
  });
  if (data.user && !error) track(data.user.id);
  return { client, id: data.user?.id ?? '', error };
}

describe('check_username (test 11)', () => {
  it('reports invalid, taken and ok', async () => {
    const visitor = anon();
    const check = (name: string | null) => success<string>(visitor.rpc('check_username', { p_username: name }));
    const user = await createUser();
    expect(await check(user.username.toUpperCase())).toBe('taken');
    expect(await check(newUsername())).toBe('ok');
    expect(await check('Їжак_Ґанок')).toBe('ok');
    for (const bad of ['ab', 'a'.repeat(21), 'має пробіл', 'ёлка', 'name-1', '<b>x</b>', 'abc\n', '', null]) {
      expect(await check(bad), JSON.stringify(bad)).toBe('invalid');
    }
  });

  it('compares Ukrainian letters without case', async () => {
    const name = `Їжак_${randomUUID().slice(0, 6)}`;
    const { id } = await signUp({ username: name, ...consents });
    expect(id).not.toBe('');
    expect(await success(anon().rpc('check_username', { p_username: name.toUpperCase() }))).toBe('taken');
  });
});

describe('sign-up', () => {
  it('creates a pending profile with zero balance and the published consent', async () => {
    const username = newUsername();
    const { client, id } = await signUp({ username, ...consents });
    const p = await profile(id);
    expect(p).toMatchObject({ username, role: 'player', status: 'pending', balance: '0', is_test: false, terms_version: '1.3', last_bonus_date: null });
    expect(p.terms_accepted_at).not.toBeNull();
    expect(p.age_confirmed_at).not.toBeNull();
    // Everything protected is null before approval.
    expect(await success(client.rpc('get_me'))).toEqual({
      id, username, role: 'player', status: 'pending', is_test: false, balance: null, season_net: null, rank: null,
      lose_streak_slots: null, lose_streak_roulette: null, terms_ok: true, terms_version_current: '1.3', last_bonus_date: null,
    });
  });

  it('ignores a role or status supplied in user metadata', async () => {
    const { id } = await signUp({ username: newUsername(), ...consents, role: 'admin', status: 'approved', is_test: true, balance: 5 });
    expect(await profile(id)).toMatchObject({ role: 'player', status: 'pending', is_test: false, balance: '0' });
  });

  it('refuses an invalid or taken username', async () => {
    const taken = await createUser();
    for (const username of ['x', taken.username.toUpperCase(), undefined]) {
      expect((await signUp({ username, ...consents })).error, String(username)).not.toBeNull();
    }
  });

  const incomplete: Array<[string, Record<string, unknown>]> = [
    ['no consent metadata (test 23)', {}],
    ['obsolete version', { ...consents, terms_version: '1.2' }],
    ['string instead of boolean', { ...consents, read_privacy: 'true' }],
    ...(['age_confirmed', 'accepted_terms', 'read_privacy', 'acknowledged_satire'] as const).flatMap(
      (key): Array<[string, Record<string, unknown>]> => [
        [`${key} missing`, { ...consents, [key]: undefined }],
        [`${key} false`, { ...consents, [key]: false }],
      ]),
  ];

  it.each(incomplete)('stores no consent with %s, then requires acceptance (A01)', async (_name, metadata) => {
    const { client, id } = await signUp({ username: newUsername(), ...metadata });
    expect(await profile(id)).toMatchObject({ terms_version: null, terms_accepted_at: null, accepted_terms_date: null, age_confirmed_at: null });
    await sql("update public.profiles set status = 'approved' where id = $1", [id]);
    expect(await failure(client.rpc('claim_daily_bonus'))).toBe('terms_required');
    expect(await success(client.rpc('get_public_config'))).toMatchObject({ terms_version: '1.3' });
    await success(client.rpc('accept_terms', { p_version: '1.3', p_age_confirmed: true, p_accepted_terms: true, p_read_privacy: true, p_acknowledged_satire: true }));
    expect(await success(client.rpc('claim_daily_bonus'))).toEqual({ credited: 10_000, balance: 10_000 });
  });
});

const accept = (version: string, flags: Partial<Record<string, boolean | null>> = {}) => ({
  p_version: version, p_age_confirmed: true, p_accepted_terms: true, p_read_privacy: true, p_acknowledged_satire: true, ...flags,
});

describe('accept_terms', () => {
  it('rejects a missing flag and an unpublished version', async () => {
    const user = await createUser({ metadata: {} });
    for (const flag of ['p_age_confirmed', 'p_accepted_terms', 'p_read_privacy', 'p_acknowledged_satire']) {
      for (const value of [false, null]) {
        expect(await failure(user.client.rpc('accept_terms', accept('1.3', { [flag]: value }))), `${flag} ${value}`).toBe('invalid_input');
      }
    }
    expect(await failure(user.client.rpc('accept_terms', accept('1.4')))).toBe('invalid_input');
    expect(await profile(user.id)).toMatchObject({ terms_version: null });
  });

  it('refuses the old version after a new one is published, then accepts once (A46)', async () => {
    const user = await createUser();
    await setConfig({ terms_version: '1.4', terms_date: '2026-12-20' });
    expect(await failure(user.client.rpc('accept_terms', accept('1.3')))).toBe('invalid_input');
    expect(await success(user.client.rpc('accept_terms', accept('1.4')))).toEqual({ terms_ok: true });
    const first = await profile(user.id);
    expect(await success(user.client.rpc('accept_terms', accept('1.4')))).toEqual({ terms_ok: true });
    expect((await profile(user.id)).terms_accepted_at).toEqual(first.terms_accepted_at);
  });

  it('requires acceptance again when only the issue date changes', async () => {
    const user = await createUser();
    await setConfig({ terms_date: '2026-12-21' });
    expect(await success(user.client.rpc('get_me'))).toMatchObject({ terms_ok: false, balance: null });
    await success(user.client.rpc('accept_terms', accept('1.3')));
    expect(await success(user.client.rpc('get_me'))).toMatchObject({ terms_ok: true });
  });

  it('lets a pending profile accept, but not a blocked or erasing one', async () => {
    const user = await createUser({ status: 'pending', metadata: {} });
    expect(await success(user.client.rpc('accept_terms', accept('1.3')))).toEqual({ terms_ok: true });
    await sql("update public.profiles set status = 'blocked', terms_version = null where id = $1", [user.id]);
    expect(await failure(user.client.rpc('accept_terms', accept('1.3')))).toBe('not_approved');
    await sql("update public.profiles set erasure_state = 'requested' where id = $1", [user.id]);
    expect(await failure(user.client.rpc('accept_terms', accept('1.3')))).toBe('erasure_pending');
  });
});

describe('terms publication (test 22 on M1 paths)', () => {
  it('blocks every balance action until the new version is accepted', async () => {
    const user = await createUser({ balance: 500 });
    await setConfig({ terms_version: '1.4', terms_date: '2026-12-20' });
    expect(await failure(user.client.rpc('claim_daily_bonus'))).toBe('terms_required');
    expect(await failure(user.client.rpc('withdraw', { p_amount: 1, p_request_id: randomUUID() }))).toBe('terms_required');
    expect(await failure(user.client.rpc('request_deposit', { p_amount: 100, p_request_id: randomUUID() }))).toBe('terms_required');
    expect(await failure(user.client.rpc('get_leaderboard'))).toBe('terms_required');
    expect(await failure(user.client.rpc('get_club_receipt', { p_request_id: randomUUID() }))).toBe('terms_required');
    await success(user.client.rpc('accept_terms', accept('1.4')));
    expect(await success(user.client.rpc('claim_daily_bonus'))).toEqual({ credited: 9_500, balance: 10_000 });
  });
});

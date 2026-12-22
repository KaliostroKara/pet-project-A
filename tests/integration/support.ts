import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing variable ${name}. See README, "Integration tests".`);
  return value;
}

export const url = required('SUPABASE_URL');
export const publishableKey = required('VITE_SUPABASE_PUBLISHABLE_KEY');
const secretKey = required('SUPABASE_SECRET_KEY');
const dbUrl = required('SUPABASE_DB_URL');
required('TEST_ENV_ALIAS');

// These tests rewrite the configuration row. Only a local stack, or a hosted project that
// the operator names explicitly in TEST_PROJECT_REF, is an acceptable target.
const apiHost = new URL(url).hostname;
const isLocal = (host: string) => host === '127.0.0.1' || host === 'localhost';
const ref = process.env.TEST_PROJECT_REF;
const verified = isLocal(apiHost)
  ? isLocal(new URL(dbUrl).hostname)
  : !!ref && apiHost === `${ref}.supabase.co` && dbUrl.includes(ref);
if (!verified) throw new Error('Refusing to run: the target is not a verified test installation.');

const options = { auth: { persistSession: false, autoRefreshToken: false } };
export const anon = (): SupabaseClient => createClient(url, publishableKey, options);
export const service: SupabaseClient = createClient(url, secretKey, options);

export const db = new pg.Pool({ connectionString: dbUrl, max: 6 });

export async function sql<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T[]> {
  return (await db.query<T>(text, values)).rows;
}

export async function one<T extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values: unknown[] = []): Promise<T> {
  const rows = await sql<T>(text, values);
  if (rows.length !== 1) throw new Error(`Expected one row, got ${rows.length}: ${text}`);
  return rows[0]!;
}

export const consents = {
  terms_version: '1.3',
  age_confirmed: true,
  accepted_terms: true,
  read_privacy: true,
  acknowledged_satire: true,
};

export interface TestUser {
  id: string;
  username: string;
  email: string;
  password: string;
  client: SupabaseClient;
}

const created = new Set<string>();
export const track = (id: string) => void created.add(id);
export const newUsername = () => `it_${randomUUID().slice(0, 10).replace('-', '')}`;

export async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = anon();
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

interface UserOptions {
  status?: 'pending' | 'approved' | 'blocked';
  role?: 'player' | 'admin';
  metadata?: Record<string, unknown>;
  balance?: number;
  lastBonusDate?: string;
}

/** Creates a synthetic account through the Auth admin API, then sets its fixture state in SQL. */
export async function createUser(o: UserOptions = {}): Promise<TestUser> {
  const username = newUsername();
  const email = `${username}@patrioty.invalid`;
  const password = `Pw-${randomUUID()}`;
  const { data, error } = await service.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { username, ...(o.metadata ?? consents) },
  });
  if (error) throw error;
  const id = data.user.id;
  track(id);
  await sql('update public.profiles set status = $2, role = $3, last_bonus_date = $4 where id = $1',
    [id, o.status ?? 'approved', o.role ?? 'player', o.lastBonusDate ?? null]);
  if (o.balance) await fund(id, o.balance);
  return { id, username, email, password, client: await signIn(email, password) };
}

/** Changes a balance together with its ledger row, so every fixture stays reconciled. */
export async function fund(userId: string, amount: number): Promise<void> {
  await sql(`select private.apply_ledger($1, $2, $3, null, null, 'fixture', null,
    (select id from public.seasons where ended_at is null), clock_timestamp())`,
  [userId, amount > 0 ? 'admin_credit' : 'admin_debit', amount]);
}

/** Removes every account of this file. The purge flag is what the append-only triggers require. */
export async function cleanUp(): Promise<void> {
  for (const id of created) {
    const c = await db.connect();
    try {
      await c.query('begin');
      await c.query("select set_config('app.purge', $1, true)", [id]);
      await c.query('delete from public.ledger where user_id = $1', [id]);
      await c.query('delete from public.game_rounds where user_id = $1', [id]);
      await c.query('delete from public.deposit_requests where user_id = $1', [id]);
      await c.query('delete from private.club_receipts where actor_id = $1 or target_id = $1', [id]);
      await c.query('delete from public.admin_log where admin_id = $1 or target_user = $1', [id]);
      await c.query('commit');
    } finally {
      c.release();
    }
    const { error } = await service.auth.admin.deleteUser(id);
    if (error && error.status !== 404) throw error;
  }
  created.clear();
}

export async function balanceOf(id: string): Promise<number> {
  return Number((await one<{ balance: string }>('select balance from public.profiles where id = $1', [id])).balance);
}

export async function ledgerOf(id: string) {
  const rows = await sql<{ type: string; amount: string; balance_after: string; created_at: Date; season_id: number }>(
    'select type, amount, balance_after, created_at, season_id from public.ledger where user_id = $1 order by id', [id]);
  return rows.map((r) => ({ ...r, amount: Number(r.amount), balance_after: Number(r.balance_after) }));
}

/** Direct SQL reconciliation until admin_reconcile() ships in M2 (SPEC 12). */
export async function unreconciled() {
  return sql(`select p.id, p.balance, coalesce(sum(l.amount), 0) as ledger_sum
    from public.profiles p left join public.ledger l on l.user_id = p.id
    group by p.id having p.balance <> coalesce(sum(l.amount), 0)`);
}

export async function setConfig(patch: Record<string, unknown>): Promise<void> {
  const names = Object.keys(patch);
  await sql(`update public.game_config set ${names.map((n, i) => `${n} = $${i + 1}`).join(', ')}`, Object.values(patch));
}

export const resetConfig = () => setConfig({
  min_bet: 10, cooldown_ms: 1000, roulette_max_bets: 50,
  daily_floor: 10_000, deposit_min: 100, deposit_max: 100_000, terms_version: '1.3', terms_date: '2026-12-12',
});

export const tokenOf = async (user: TestUser) => (await user.client.auth.getSession()).data.session!.access_token;

/** Calls an Edge Function the way a browser would, optionally without a user. */
export async function invoke(name: string, user: TestUser | null, body: unknown, method = 'POST') {
  const response = await fetch(`${url}/functions/v1/${name}`, {
    method,
    headers: {
      apikey: publishableKey, 'Content-Type': 'application/json',
      ...(user ? { Authorization: `Bearer ${await tokenOf(user)}` } : {}),
    },
    ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- response shapes are what the tests assert
  return { status: response.status, body: await response.json() as any };
}
export const play = (user: TestUser | null, body: unknown) => invoke('play', user, body);

/** Error message of a call that must fail. */
export async function failure(call: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<string> {
  const { data, error } = await call;
  if (!error) throw new Error(`Expected an error, got ${JSON.stringify(data)}`);
  return error.message;
}

export async function success<T = Record<string, unknown>>(call: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await call;
  if (error) throw new Error(error.message);
  return data as T;
}

/** Runs statements as one signed-in user inside an open transaction of the given connection. */
export async function actAs(c: pg.PoolClient, userId: string, role: 'authenticated' | 'service_role' = 'authenticated'): Promise<void> {
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: userId, role })]);
  await c.query(`set local role ${role}`);
}

/**
 * Calls an RPC with a fixed decision time. The clock function is replaced only inside a
 * transaction on this connection, so no other session ever sees the replacement.
 */
export async function rpcAt<T>(
  at: string, userId: string, call: string, commit = true, role: 'authenticated' | 'service_role' = 'authenticated',
): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('begin');
    const original = (await c.query<{ def: string }>("select pg_get_functiondef('private.decision_now'::regproc) as def")).rows[0]!.def;
    await c.query(`create or replace function private.decision_now() returns timestamptz language sql volatile
      set search_path = '' as $$ select ${pg.escapeLiteral(at)}::timestamptz $$`);
    await actAs(c, userId, role);
    const { rows } = await c.query<{ r: T }>(`select ${call} as r`);
    await c.query('reset role');
    await c.query(original);
    await c.query(commit ? 'commit' : 'rollback');
    return rows[0]!.r;
  } catch (e) {
    await c.query('rollback');
    throw e;
  } finally {
    c.release();
  }
}

/** Holds a profile lock, starts `blocked`, waits until it really waits, runs `change`, then commits. */
export async function whileLocked<T>(
  profileId: string, blocked: () => Promise<T>, change: (c: pg.PoolClient) => Promise<unknown>,
): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('begin');
    const pid = (await c.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid;
    await c.query('select 1 from public.profiles where id = $1 for update', [profileId]);
    const result = blocked();
    result.catch(() => undefined);
    for (let i = 0; ; i++) {
      const waiting = await sql('select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))', [pid]);
      if (waiting.length > 0) break;
      if (i > 200) throw new Error('The call never waited for the profile lock');
      await new Promise((r) => setTimeout(r, 20));
    }
    await change(c);
    await c.query('commit');
    return await result;
  } finally {
    c.release();
  }
}

/** A settled Club round with its ledger entries, at a chosen time. The outcome is only a stub. */
export async function round(
  userId: string, bet: number, payout: number,
  { game = 'roulette', at = new Date().toISOString(), outcome = {}, requestId = randomUUID() as string } = {},
): Promise<string> {
  const { id } = await one<{ id: string }>(
    `insert into public.game_rounds (user_id, game, request_id, request_payload, rules_version, bet, payout, outcome, created_at, season_id)
     values ($1, $2, $3, '{}', 'fixture', $4, $5, $6, $7, (select id from public.seasons where ended_at is null)) returning id`,
    [userId, game, requestId, bet, payout, outcome, at]);
  for (const [type, amount] of [['bet', -bet], ['win', payout]] as const) {
    if (amount !== 0) {
      await sql(`select private.apply_ledger($1, $2, $3, $4, null, null, null, (select id from public.seasons where ended_at is null), $5)`,
        [userId, type, amount, id, at]);
    }
  }
  return id;
}

/**
 * Leaves only this file's accounts in the ranking and returns the undo, which also reopens the
 * original season. Call the undo after cleanUp().
 */
export async function isolateSeason(): Promise<() => Promise<void>> {
  const others = (await sql<{ id: string }>(
    "update public.profiles set status = 'pending' where status = 'approved' and not is_test returning id")).map((r) => r.id);
  const { id } = await one<{ id: number }>('select id from public.seasons where ended_at is null');
  return async () => {
    await sql('delete from public.season_results where season_id >= $1', [id]);
    await sql('delete from public.seasons where id > $1', [id]);
    await sql('update public.seasons set ended_at = null where id = $1', [id]);
    await sql("update public.profiles set status = 'approved' where id = any($1)", [others]);
  };
}

import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanUp, createUser, db, invoke, one, sql, type TestUser } from './support.ts';

// The function runs with WEATHER_API_URL pointing at this stand-in (supabase/functions/.env.example).
type Answer = { status?: number; body?: unknown; delay?: number };
let provider: Server;
let requests: string[] = [];
let answer: (cell: string) => Answer = () => ({});
const reading = (temperature: unknown, code: unknown = 3) => ({ current: { temperature_2m: temperature, weather_code: code, time: '2026-12-25T12:00' } });

let player: TestUser;
beforeAll(async () => {
  provider = createServer((req, res) => {
    const q = new URL(req.url!, 'http://provider').searchParams;
    const cell = `${q.get('latitude')},${q.get('longitude')}`;
    requests.push(cell);
    const { status = 200, body = reading(5), delay = 0 } = answer(cell);
    setTimeout(() => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body)), delay);
  });
  await new Promise<void>((resolve) => provider.listen(18080, '0.0.0.0', resolve));
  player = await createUser();
});
beforeEach(async () => {
  requests = [];
  answer = () => ({});
  await sql('truncate public.weather_cache, private.weather_leases, private.weather_attempts');
});
afterAll(async () => {
  await sql('truncate public.weather_cache, private.weather_leases, private.weather_attempts');
  await cleanUp();
  await db.end();
  provider.closeAllConnections();
  provider.close();
});

const KYIV = { lat: 50.45, lon: 30.52 };
const VILLA = '36.5,-4.9';
const weather = (at: unknown = KYIV, user: TestUser | null = player) => invoke('weather', user, at);
const cache = (cell: string, age: string, temperature = 20) => sql(
  `insert into public.weather_cache values ($1, $2, clock_timestamp() - $3::interval)`, [cell, { temperature, code: 0, time: 'old' }, age]);
const spend = (n: number, age = '1 minute') => sql(
  'insert into private.weather_attempts (attempted_at) select clock_timestamp() - $2::interval from generate_series(1, $1::int)', [n, age]);
const attempts = async () => Number((await one<{ n: string }>('select count(*) as n from private.weather_attempts')).n);

describe('weather function', () => {
  it('fetches both cells, then serves them from the cache', async () => {
    answer = (cell) => ({ body: reading(cell === VILLA ? 24.5 : -3, 71) });
    expect(await weather()).toEqual({ status: 200, body: {
      here: { temperature: -3, code: 71, time: '2026-12-25T12:00', cached: false },
      villa: { temperature: 24.5, code: 71, time: '2026-12-25T12:00', cached: false },
    } });
    expect(requests.sort()).toEqual([VILLA, '50.5,30.5']);
    expect((await weather()).body).toMatchObject({ here: { cached: true }, villa: { cached: true } });
    expect(requests).toHaveLength(2);
  });

  it.each([
    [50.45, 30.55, '50.5,30.6'], [-0.05, -0.04, '0.0,0.0'], [-10.25, -20.35, '-10.2,-20.3'],
    [-90, 180, '-90.0,180.0'], [1.15, 1.25, '1.2,1.3'],
  ])('rounds %d, %d to the cell %s', async (lat, lon, cell) => {
    await cache(VILLA, '1 minute');
    await weather({ lat, lon });
    expect(requests).toEqual([cell]);
  });

  it('refreshes at exactly 30 minutes and makes one call for a player at the villa', async () => {
    await cache(VILLA, '30 minutes');
    const { body } = await weather({ lat: 36.51, lon: -4.88 });
    expect(body).toMatchObject({ here: { temperature: 5, cached: false }, villa: { temperature: 5, cached: false } });
    expect(requests).toEqual([VILLA]);
  });

  it.each([
    ['an error status', { status: 500 }],
    ['a missing field', { body: { current: { temperature_2m: 5 } } }],
    ['a wrong type', { body: reading('5') }],
    ['an absurd value', { body: reading(900) }],
    ['a timeout', { delay: 6_000 }],
  ])('keeps the old entry after %s', async (_name, bad) => {
    await cache(VILLA, '1 minute');
    await cache('50.5,30.5', '3 hours', 11);
    const before = await sql('select * from public.weather_cache order by cell');
    answer = () => bad;
    expect((await weather()).body.here).toEqual({ temperature: 11, code: 0, time: 'old', stale: true });
    expect(await sql('select * from public.weather_cache order by cell')).toEqual(before);
    expect(await attempts()).toBe(1);
  });

  it('answers 502 when a cell has no data at all (A12)', async () => {
    await cache(VILLA, '1 minute');
    answer = () => ({ status: 503 });
    expect(await weather()).toEqual({ status: 502, body: { error: 'weather_unavailable' } });
  });

  it('shares one request between concurrent misses of a cell with one request left (A36)', async () => {
    await cache(VILLA, '1 minute');
    await spend(299);
    answer = () => ({ delay: 600 });
    const both = await Promise.all([weather(), weather({ lat: 50.46, lon: 30.51 })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(requests).toEqual(['50.5,30.5']);
  });

  it('gives the last request to one of two different cells (A36)', async () => {
    await cache(VILLA, '1 minute');
    await spend(299);
    const both = await Promise.all([weather(), weather({ lat: 10, lon: 10 })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 502]);
    expect(requests).toHaveLength(1);
    expect(await attempts()).toBe(300);
  });

  it('counts a trailing hour, and serves old data when the budget is gone', async () => {
    await cache(VILLA, '2 hours');
    await cache('50.5,30.5', '2 hours');
    await spend(300);
    expect((await weather()).body).toMatchObject({ here: { stale: true }, villa: { stale: true } });
    expect(requests).toEqual([]);
    await sql("update private.weather_attempts set attempted_at = attempted_at - interval '1 hour'");
    expect((await weather()).body).toMatchObject({ here: { cached: false }, villa: { cached: false } });
    expect(await attempts()).toBe(2);
  });

  it('takes over after a crashed refresh', async () => {
    await cache(VILLA, '1 minute');
    await sql("insert into private.weather_leases values ('50.5,30.5', gen_random_uuid(), clock_timestamp() + interval '700 milliseconds')");
    expect((await weather()).status).toBe(502);
    expect((await weather()).body.here).toMatchObject({ cached: false });
  });

  it('refuses bad input and accounts without access', async () => {
    for (const bad of [null, {}, { lat: 91, lon: 0 }, { lat: 0, lon: 181 }, { lat: '1', lon: 1 }, { ...KYIV, city: 'x' }]) {
      expect(await weather(bad), JSON.stringify(bad)).toEqual({ status: 400, body: { error: 'invalid_request' } });
    }
    expect((await weather(KYIV, null)).status).toBe(401);
    expect((await invoke('weather', player, null, 'GET')).status).toBe(405);
    const pending = await createUser({ status: 'pending' });
    expect(await weather(KYIV, pending)).toEqual({ status: 403, body: { error: 'not_approved' } });
    const old = await createUser();
    await sql("update public.profiles set terms_version = '1.2' where id = $1", [old.id]);
    expect(await weather(KYIV, old)).toEqual({ status: 403, body: { error: 'terms_required' } });
    expect(requests).toEqual([]);
  });
});

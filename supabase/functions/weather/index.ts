import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.121.0';
import { z } from 'npm:zod@4.6.7';
import { getUser, json, serviceClient, servePost } from '../_shared/http.ts';
import { accessRefusal, loadPlayer } from '../_shared/player.ts';

const Body = z.strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });
const Upstream = z.object({ current: z.object({
  temperature_2m: z.number().min(-100).max(70), weather_code: z.int().min(0).max(99), time: z.string().min(1).max(40),
}) });

interface Reading { temperature: number; code: number; time: string }
type Weather = Reading & { cached?: boolean; stale?: boolean };
interface Decision { action: 'fresh' | 'fetch' | 'wait' | 'exhausted'; lease: string | null; payload: Reading | null }

const VILLA = { lat: 36.51, lon: -4.88 };
const UPSTREAM_TIMEOUT_MS = 5_000;
const POLL_MS = 250;
/** Another base URL is set only for tests with a stand-in provider. */
const providerUrl = Deno.env.get('WEATHER_API_URL') || 'https://api.open-meteo.com';

/** Nearest tenth, ties toward positive infinity, never «-0.0» (weather guide §4). */
const tenth = (degrees: number): string => (Math.round(Number((degrees * 10).toFixed(6))) / 10 + 0).toFixed(1);
const cellOf = ({ lat, lon }: { lat: number; lon: number }): string => `${tenth(lat)},${tenth(lon)}`;

servePost('weather', async (req) => {
  const user = await getUser(req);
  if (!user) return json(req, 401, { error: 'unauthorized' });
  const db = serviceClient();
  const { profile, config } = await loadPlayer(db, user.id);
  const refusal = accessRefusal(profile, config);
  if (refusal) return json(req, 403, { error: refusal });
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return json(req, 400, { error: 'invalid_request' });

  const here = cellOf(body.data);
  const villa = cellOf(VILLA);
  const cells = [...new Set([here, villa])];
  const { data, error } = await db.rpc('service_weather_begin', { p_cells: cells });
  if (error) throw error;
  const decisions = data as Record<string, Decision>;
  const read = new Map(await Promise.all(cells.map(async (cell) => [cell, await obtain(db, cell, decisions[cell]!)] as const)));
  const result = { here: read.get(here), villa: read.get(villa) };
  if (!result.here || !result.villa) return json(req, 502, { error: 'weather_unavailable' });
  return json(req, 200, result);
});

/** One cell from the cache, the provider or the last known entry. Null when there is nothing to show. */
async function obtain(db: SupabaseClient, cell: string, decision: Decision): Promise<Weather | null> {
  const stale = decision.payload ? { ...decision.payload, stale: true } : null;
  switch (decision.action) {
    case 'fresh': return { ...decision.payload!, cached: true };
    case 'exhausted': return stale;
    case 'wait': return await waitFor(db, cell, decision.lease!);
    case 'fetch': {
      const reading = await fetchCell(cell);
      const { error } = await db.rpc('service_weather_finish', { p_cell: cell, p_lease: decision.lease, p_payload: reading });
      if (error) throw error;
      return reading ? { ...reading, cached: false } : stale;
    }
  }
}

async function fetchCell(cell: string): Promise<Reading | null> {
  const [latitude, longitude] = cell.split(',') as [string, string];
  const query = new URLSearchParams({ latitude, longitude, current: 'temperature_2m,weather_code', timezone: 'auto' });
  try {
    const response = await fetch(`${providerUrl}/v1/forecast?${query}`, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const parsed = Upstream.safeParse(await response.json());
    if (!parsed.success) return null;
    const { temperature_2m, weather_code, time } = parsed.data.current;
    return { temperature: temperature_2m, code: weather_code, time };
  } catch {
    return null; // timeout, network failure or unreadable body
  }
}

/** Follows the refresh another call has started. Its failure is not retried here. */
async function waitFor(db: SupabaseClient, cell: string, lease: string): Promise<Weather | null> {
  for (;;) {
    const { data, error } = await db.rpc('service_weather_peek', { p_cell: cell, p_lease: lease });
    if (error) throw error;
    const { running, payload, fresh } = data as { running: boolean; payload: Reading | null; fresh: boolean };
    if (!running) return payload ? { ...payload, ...(fresh ? { cached: true } : { stale: true }) } : null;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

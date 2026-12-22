import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.121.0';

const env = (name: string): string => Deno.env.get(name) ?? '';

/** Legacy service key when present, otherwise the default key of the new key set (SPEC 7). */
function serverKey(): string {
  return env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS')).default;
}

function publicKey(): string {
  return env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS')).default;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function serviceClient(): SupabaseClient {
  return createClient(env('SUPABASE_URL'), serverKey(), noSession);
}

/** A client that acts as the caller, so RLS and RPC checks see the caller's identity. */
export function callerClient(req: Request): SupabaseClient {
  return createClient(env('SUPABASE_URL'), publicKey(), {
    ...noSession,
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
}

/** Verified user behind the bearer token, or null. A project API key alone is not a user. */
export async function getUser(req: Request): Promise<User | null> {
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) return null;
  const { data, error } = await serviceClient().auth.getUser(token);
  return error ? null : data.user;
}

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const allowed = env('ALLOWED_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** Handles CORS preflight, the method check and unexpected failures around a POST handler. */
export function servePost(name: string, handler: (req: Request) => Promise<Response>): void {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
    if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' });
    try {
      return await handler(req);
    } catch (e) {
      // Error class only: no request body, token or personal data.
      console.error(name, crypto.randomUUID(), e instanceof Error ? e.name : 'unknown');
      return json(req, 500, { error: 'internal' });
    }
  });
}

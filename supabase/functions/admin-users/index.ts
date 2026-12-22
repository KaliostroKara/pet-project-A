import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.121.0';
import { z } from 'npm:zod@4.6.7';
import { callerClient, getUser, json, serviceClient, servePost } from '../_shared/http.ts';

const Body = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create_test_user'), username: z.string() }),
  z.strictObject({ action: z.literal('delete_user'), userId: z.uuid(), reason: z.enum(['test_cleanup', 'erasure_request']) }),
]);

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function randomText(length: number, alphabet = ALPHABET): string {
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = '';
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length))) {
      if (byte < limit && out.length < length) out += alphabet[byte % alphabet.length];
    }
  }
  return out;
}

servePost('admin-users', async (req) => {
  const user = await getUser(req);
  if (!user) return json(req, 401, { error: 'unauthorized' });

  // Early gate through the caller's own identity. The completing RPC rechecks under lock.
  const caller = callerClient(req);
  const { data: me } = await caller.rpc('get_me');
  if (!me || me.role !== 'admin' || me.status !== 'approved' || !me.terms_ok || me.is_test) {
    return json(req, 403, { error: 'forbidden' });
  }

  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return json(req, 400, { error: 'invalid_request' });
  return body.data.action === 'delete_user'
    ? await deleteUser(req, caller, body.data.userId, body.data.reason)
    : await createTestUser(req, caller, user.id, body.data.username);
});

async function createTestUser(req: Request, caller: SupabaseClient, actorId: string, username: string): Promise<Response> {
  const { data: check, error: checkError } = await caller.rpc('check_username', { p_username: username });
  if (checkError) throw checkError;
  if (check === 'taken') return json(req, 409, { error: 'username_taken' });
  if (check !== 'ok') return json(req, 400, { error: 'invalid_request' });

  const service = serviceClient();
  const email = `test+${randomText(8, 'abcdefghijkmnopqrstuvwxyz23456789')}@patrioty.invalid`;
  const password = randomText(16);
  const created = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username },
  });
  if (created.error) throw created.error;
  const userId = created.data.user.id;

  const completed = await service.rpc('service_complete_test_user', { p_actor: actorId, p_user: userId });
  if (completed.error) {
    // The profile is still pending and unusable. Remove the orphan so that a retry starts clean.
    await service.auth.admin.deleteUser(userId);
    if (completed.error.message === 'forbidden') return json(req, 403, { error: 'forbidden' });
    throw completed.error;
  }
  return json(req, 200, { userId, email, password });
}

/** Purges the profile through the caller's own admin rights, then deletes the Auth account (SPEC 5.5). */
async function deleteUser(req: Request, caller: SupabaseClient, userId: string, reason: string): Promise<Response> {
  const service = serviceClient();
  const { data, error } = await caller.rpc('admin_purge_user', { p_user: userId, p_reason: reason });
  if (error?.message === 'not_found') {
    // A repeated completion. Nothing is written, and success needs both records to be gone.
    return await isGone(service, userId) ? json(req, 200, { deleted: true }) : json(req, 404, { error: 'not_found' });
  }
  if (error) {
    if (error.message === 'forbidden') return json(req, 403, { error: 'forbidden' });
    if (['self_action', 'not_test_account', 'request_conflict'].includes(error.message)) return json(req, 409, { error: error.message });
    throw error;
  }
  if (data.state !== 'auth_pending') return json(req, 202, { deleted: false, state: data.state });

  const removed = await service.auth.admin.deleteUser(userId);
  if (removed.error) console.error('auth deletion failed', removed.error.status);
  if (await isGone(service, userId)) return json(req, 200, { deleted: true });
  return json(req, 503, { error: 'auth_pending', deleted: false, state: 'auth_pending' });
}

async function isGone(service: SupabaseClient, userId: string): Promise<boolean> {
  const [profile, account] = await Promise.all([
    service.from('profiles').select('id').eq('id', userId).maybeSingle(),
    service.auth.admin.getUserById(userId),
  ]);
  if (profile.error) throw profile.error;
  return profile.data === null && account.error?.status === 404;
}

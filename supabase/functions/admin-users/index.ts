import { z } from 'npm:zod@4.6.7';
import { callerClient, getUser, json, serviceClient, servePost } from '../_shared/http.ts';

// delete_user joins this schema in M5 together with admin_purge_user.
const Body = z.strictObject({ action: z.literal('create_test_user'), username: z.string() });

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
  const { username } = body.data;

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

  const completed = await service.rpc('service_complete_test_user', { p_actor: user.id, p_user: userId });
  if (completed.error) {
    // The profile is still pending and unusable. Remove the orphan so that a retry starts clean.
    await service.auth.admin.deleteUser(userId);
    if (completed.error.message === 'forbidden') return json(req, 403, { error: 'forbidden' });
    throw completed.error;
  }
  return json(req, 200, { userId, email, password });
});

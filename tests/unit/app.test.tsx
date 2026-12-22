import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

type Reply = { data?: unknown; error?: { message: string; code?: string } | null; status?: number };
type Handler = (args: Record<string, unknown>) => Reply | Promise<Reply>;

const fake = vi.hoisted(() => ({
  userId: null as string | null,
  rpc: {} as Record<string, (args: Record<string, unknown>) => unknown>,
  calls: [] as Array<{ name: string; args: Record<string, unknown> }>,
  signUp: [] as unknown[],
  listener: (() => undefined) as (event: string, session: unknown) => void,
}));

vi.mock('../../src/lib/supabase.ts', () => ({
  supabase: {
    rpc(name: string, args: Record<string, unknown>) {
      const run = async () => {
        fake.calls.push({ name, args });
        const handler = fake.rpc[name];
        if (!handler) throw new Error(`Unexpected RPC ${name}`);
        return { data: null, error: null, status: 200, ...((await handler(args)) as object) };
      };
      const promise = { then: (a: never, b: never) => run().then(a, b), select: () => run() };
      return promise;
    },
    auth: {
      onAuthStateChange(listener: typeof fake.listener) {
        fake.listener = listener;
        queueMicrotask(() => listener('INITIAL_SESSION', fake.userId ? { user: { id: fake.userId } } : null));
        return { data: { subscription: { unsubscribe: () => undefined } } };
      },
      signUp: async (input: unknown) => {
        fake.signUp.push(input);
        return { data: {}, error: null };
      },
      signOut: async () => {
        fake.userId = null;
        fake.listener('SIGNED_OUT', null);
        return { error: null };
      },
    },
  },
}));

const { routes } = await import('../../src/app/router.tsx');
const { queryClient } = await import('../../src/app/queryClient.ts');
const { SessionProvider } = await import('../../src/app/session.tsx');
const { ToastProvider } = await import('../../src/components/ui/Toast.tsx');

const UID = '11111111-1111-4111-8111-111111111111';
const config = {
  min_bet: 10, daily_floor: 10_000, cooldown_ms: 1000, deposit_min: 100, deposit_max: 100_000,
  roulette_max_bets: 50, terms_version: '1.3', terms_date: '2026-12-12',
};
const profile = {
  id: UID, username: 'olena', role: 'player', status: 'approved', is_test: false, balance: 10_000, season_net: 0, rank: 1,
  lose_streak_slots: 0, lose_streak_roulette: 0, terms_ok: true, terms_version_current: '1.3', last_bonus_date: '2026-12-22',
};
const gated = { balance: null, season_net: null, rank: null, lose_streak_slots: null, lose_streak_roulette: null, last_bonus_date: null };
const on = (name: string, handler: Handler) => void (fake.rpc[name] = handler);
const called = (name: string) => fake.calls.filter((c) => c.name === name);

function open(path: string) {
  window.scrollTo = () => undefined;
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <ToastProvider>
          <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  fake.userId = UID;
  fake.rpc = {};
  fake.calls = [];
  fake.signUp = [];
  sessionStorage.clear();
  queryClient.clear();
  on('get_public_config', () => ({ data: config }));
  on('get_me', () => ({ data: profile }));
  on('claim_daily_bonus', () => ({ data: { credited: 0, balance: 10_000 } }));
  on('get_leaderboard', () => ({ data: [{ rank: 1, username: 'olena', net: '0', rounds: '0', balance: 10_000, is_me: true }] }));
  on('check_username', () => ({ data: 'ok' }));
});
afterEach(cleanup);

async function fillRegistration(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Ім’я користувача'), 'olena');
  await user.type(screen.getByLabelText('Електронна пошта'), 'olena@example.com');
  await user.type(screen.getByLabelText('Пароль'), 'long-password');
  await screen.findByText('Ім’я вільне');
}

const registerButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Зареєструватися' });

it.each([0, 1, 2, 3])('keeps registration disabled without consent %i (A01)', async (missing) => {
  fake.userId = null;
  const user = open('/register');
  await fillRegistration(user);
  const boxes = screen.getAllByRole('checkbox');
  expect(boxes).toHaveLength(4);
  for (const [i, box] of boxes.entries()) if (i !== missing) await user.click(box);
  expect(registerButton().disabled).toBe(true);
  await user.click(boxes[missing]!);
  expect(registerButton().disabled).toBe(false);
});

it('sends the bundled version and all four consents', async () => {
  fake.userId = null;
  const user = open('/register');
  await fillRegistration(user);
  for (const box of screen.getAllByRole('checkbox')) await user.click(box);
  await user.click(registerButton());
  await waitFor(() => expect(fake.signUp).toHaveLength(1));
  expect(fake.signUp[0]).toMatchObject({ options: { data: {
    username: 'olena', terms_version: '1.3', age_confirmed: true, accepted_terms: true, read_privacy: true, acknowledged_satire: true,
  } } });
});

it('disables consent when the bundle is older than the published texts (A46)', async () => {
  on('get_public_config', () => ({ data: { ...config, terms_version: '1.4', terms_date: '2026-12-20' } }));
  fake.userId = null;
  const user = open('/register');
  await fillRegistration(user);
  for (const box of screen.getAllByRole('checkbox')) await user.click(box);
  expect(screen.getByText('Оновіть сторінку')).toBeTruthy();
  expect(registerButton().disabled).toBe(true);
  cleanup();

  fake.userId = UID;
  on('get_me', () => ({ data: { ...profile, ...gated, terms_ok: false, terms_version_current: '1.4' } }));
  const again = open('/');
  await screen.findByText('Умови оновилися');
  for (const box of screen.getAllByRole('checkbox')) await again.click(box);
  expect(await screen.findByText('Оновіть сторінку')).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Прийняти' }).disabled).toBe(true);
  expect(called('accept_terms')).toEqual([]);
});

it.each(['/terms', '/privacy', '/satire'])('shows %s with the bundled version while terms are outdated', async (path) => {
  on('get_public_config', () => ({ data: { ...config, terms_version: '1.4', terms_date: '2026-12-20' } }));
  on('get_me', () => ({ data: { ...profile, ...gated, terms_ok: false } }));
  open(path);
  expect(await screen.findByText('Версія 1.3 від 2026-12-12')).toBeTruthy();
  expect(document.body.textContent).not.toContain('1.4');
});

it('renders the privacy table and the footer', async () => {
  fake.userId = null;
  open('/privacy');
  expect((await screen.findAllByRole('row')).length).toBeGreaterThan(5);
  const footer = screen.getByRole('contentinfo');
  expect(within(footer).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/terms', '/privacy', '/satire']);
});

it('accepts new terms, then runs the startup claim', async () => {
  let accepted = false;
  on('get_me', () => ({ data: accepted ? profile : { ...profile, ...gated, terms_ok: false } }));
  on('accept_terms', () => { accepted = true; return { data: { terms_ok: true } }; });
  const user = open('/');
  await screen.findByText('Умови оновилися');
  for (const box of screen.getAllByRole('checkbox')) await user.click(box);
  await user.click(screen.getByRole('button', { name: 'Прийняти' }));
  await screen.findByTestId('balance');
  expect(called('accept_terms')[0]!.args).toMatchObject({ p_version: '1.3' });
  expect(called('claim_daily_bonus')).toHaveLength(1);
});

it('keeps a pending player out until a status check finds the approval (A43)', async () => {
  let approved = false;
  on('get_me', () => ({ data: approved ? profile : { ...profile, ...gated, status: 'pending' } }));
  const user = open('/');
  const check = await screen.findByRole('button', { name: 'Перевірити статус' });
  await user.click(check);
  expect(await screen.findByText('Заявку ще не розглянуто')).toBeTruthy();
  expect(called('claim_daily_bonus')).toEqual([]);
  approved = true;
  await user.click(check);
  expect(await screen.findByTestId('balance')).toBeTruthy();
});

it('shows the credited amount once, with the balance after the claim', async () => {
  let claimed = false;
  on('get_me', () => ({ data: { ...profile, balance: claimed ? 12_000 : 11_700 } }));
  on('claim_daily_bonus', () => { claimed = true; return { data: { credited: 300, balance: 12_000 } }; });
  open('/');
  expect((await screen.findByTestId('balance')).textContent!.replace(/\s/g, ' ')).toBe('$12 000');
  expect(await screen.findByText('Щоденний бонус: +$300')).toBeTruthy();
  expect(called('claim_daily_bonus')).toHaveLength(1);
});

it('recognises a bonus whose response was lost', async () => {
  on('claim_daily_bonus', () => ({ error: { message: 'TypeError: Failed to fetch' }, status: 0 }));
  on('get_me', () => ({ data: { ...profile, last_bonus_date: '2999-01-01' } }));
  open('/');
  await screen.findByTestId('balance');
  expect(screen.queryByText('Не вдалося отримати щоденний бонус.')).toBeNull();
});

it('keeps the last state when a refresh fails (A43 offline)', async () => {
  open('/');
  await screen.findByTestId('balance');
  on('get_me', () => ({ error: { message: 'TypeError: Failed to fetch' }, status: 0 }));
  void queryClient.refetchQueries({ queryKey: [UID, 'me'] });
  expect(await screen.findByText('Немає зв’язку. Показуємо останні відомі дані.', {}, { timeout: 4000 })).toBeTruthy();
  expect(screen.getByTestId('balance')).toBeTruthy();
});

it('drops a late response of a signed-out identity (A43)', async () => {
  open('/');
  await screen.findByTestId('balance');
  let release: (r: Reply) => void = () => undefined;
  on('get_me', () => new Promise<Reply>((resolve) => { release = resolve; }));
  void queryClient.refetchQueries({ queryKey: [UID, 'me'] });
  await waitFor(() => expect(called('get_me').length).toBeGreaterThan(1));
  await userEvent.click(screen.getByRole('button', { name: 'Вийти з акаунта' }));
  release({ data: profile });
  expect(await screen.findByRole('heading', { name: 'Вхід' })).toBeTruthy();
  expect(document.body.textContent).not.toContain('olena');
});

it('sends an ordinary player away from the admin area', async () => {
  open('/admin/users');
  await screen.findByTestId('balance');
  expect(called('admin_list_users')).toEqual([]);
});

const TARGET = '22222222-2222-4222-8222-222222222222';
async function openAdjustment() {
  on('get_me', () => ({ data: { ...profile, role: 'admin' } }));
  on('admin_list_users', () => ({ data: [{
    id: TARGET, username: 'petro', role: 'player', status: 'approved', is_test: false, balance: 10_000,
    created_at: '2026-12-22T10:00:00Z', last_action_at: null, erasure_state: 'none',
  }] }));
  const user = open('/admin/users');
  await user.click(await screen.findByRole('button', { name: 'Змінити баланс' }));
  await user.type(screen.getByLabelText('Сума'), '300');
  await user.type(screen.getByLabelText('Коментар'), 'подарунок');
  return user;
}

it('looks up a lost adjustment instead of sending it again (A05)', async () => {
  const user = await openAdjustment();
  on('admin_adjust_balance', () => ({ error: { message: 'TypeError: Failed to fetch' }, status: 0 }));
  let online = false;
  on('get_club_receipt', () => (online
    ? { data: { action: 'admin_adjust_balance', result: { balance: 10_300 } } }
    : { error: { message: 'TypeError: Failed to fetch' }, status: 0 }));
  await user.click(screen.getByRole('button', { name: 'Застосувати' }));
  const again = await screen.findByRole('button', { name: 'Перевірити ще раз' });
  expect(sessionStorage.length).toBe(1);
  online = true;
  await user.click(again);
  expect(await screen.findByText('Баланс змінено')).toBeTruthy();
  expect(called('admin_adjust_balance')).toHaveLength(1);
  const id = called('admin_adjust_balance')[0]!.args.p_request_id;
  expect(called('get_club_receipt').every((c) => c.args.p_request_id === id && c.args.p_resolve === true)).toBe(true);
  expect(sessionStorage.length).toBe(0);
});

it('uses a new request id for each confirmed adjustment', async () => {
  const user = await openAdjustment();
  on('admin_adjust_balance', () => ({ error: { message: 'insufficient_funds' }, status: 400 }));
  await user.click(screen.getByRole('button', { name: 'Застосувати' }));
  await screen.findByText('Недостатньо фішок');
  await user.click(screen.getByRole('button', { name: 'Застосувати' }));
  await waitFor(() => expect(called('admin_adjust_balance')).toHaveLength(2));
  const ids = called('admin_adjust_balance').map((c) => c.args.p_request_id);
  expect(new Set(ids).size).toBe(2);
  await waitFor(() => expect(sessionStorage.length).toBe(0));
});

it('settles commands left by a reload before claiming the bonus', async () => {
  const id = '33333333-3333-4333-8333-333333333333';
  sessionStorage.setItem(`patrioty.pending.${UID}`, JSON.stringify([{ id, kind: 'club' }]));
  on('get_club_receipt', () => ({ data: { action: 'not_applied', result: { status: 'not_applied' } } }));
  open('/');
  expect(await screen.findByText('Дію не виконано')).toBeTruthy();
  const order = fake.calls.map((c) => c.name).filter((n) => n === 'get_club_receipt' || n === 'claim_daily_bonus');
  expect(order).toEqual(['get_club_receipt', 'claim_daily_bonus']);
  expect(sessionStorage.length).toBe(0);
});

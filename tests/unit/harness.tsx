/** The whole app in jsdom with a scripted Supabase client. */
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, vi } from 'vitest';

export type Reply = { data?: unknown; error?: { message: string; code?: string } | null; status?: number };
type Handler = (args: Record<string, unknown>) => Reply | Promise<Reply>;

const fake = vi.hoisted(() => ({
  userId: null as string | null,
  rpc: {} as Record<string, (args: Record<string, unknown>) => unknown>,
  calls: [] as Array<{ name: string; args: Record<string, unknown> }>,
  signUp: [] as unknown[],
  /** Rows of each table read directly, and answers of each Edge Function. */
  tables: {} as Record<string, unknown[]>,
  functions: {} as Record<string, (body: Record<string, unknown>) => unknown>,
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
    from(table: string) {
      const rows = () => ({ data: fake.tables[table] ?? [], error: null, status: 200 });
      const query = {
        select: () => query, eq: () => query, is: () => query, order: () => query, limit: () => query,
        then: (a: never, b: never) => Promise.resolve(rows()).then(a, b),
      };
      return query;
    },
    functions: {
      async invoke(name: string, { body }: { body: Record<string, unknown> }) {
        fake.calls.push({ name, args: body });
        const handler = fake.functions[name];
        if (!handler) throw new Error(`Unexpected function ${name}`);
        return { data: null, error: null, ...((await handler(body)) as object) };
      },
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
export const { queryClient } = await import('../../src/app/queryClient.ts');
const { SessionProvider } = await import('../../src/app/session.tsx');
const { ToastProvider } = await import('../../src/components/ui/Toast.tsx');

export const UID = '11111111-1111-4111-8111-111111111111';
export const config = {
  min_bet: 10, daily_floor: 10_000, cooldown_ms: 1000, deposit_min: 100, deposit_max: 100_000,
  roulette_max_bets: 50, terms_version: '1.3', terms_date: '2026-12-12',
};
export const profile = {
  id: UID, username: 'olena', role: 'player', status: 'approved', is_test: false, balance: 10_000, season_net: 0, rank: 1,
  lose_streak_slots: 0, lose_streak_roulette: 0, terms_ok: true, terms_version_current: '1.3', last_bonus_date: '2026-12-22',
};
export const gated = { balance: null, season_net: null, rank: null, lose_streak_slots: null, lose_streak_roulette: null, last_bonus_date: null };
export const on = (name: string, handler: Handler) => void (fake.rpc[name] = handler);
export const called = (name: string) => fake.calls.filter((c) => c.name === name);

export function open(path: string) {
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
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

// jsdom has no modal dialogs.
HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
HTMLDialogElement.prototype.close = function close() { this.open = false; };

export const satellite = { season_id: 1, take: 0, collected: 0, goal: 1_000_000, launches: 0, progress_pct: 0 };
export const reading = (temperature: number, code = 0) => ({ temperature, code, time: '2026-12-25T12:00', cached: false });

beforeEach(() => {
  fake.userId = UID;
  fake.rpc = {};
  fake.calls = [];
  fake.signUp = [];
  fake.tables = {};
  fake.functions = { weather: () => ({ data: { here: reading(-3), villa: reading(19) } }) };
  sessionStorage.clear();
  localStorage.clear();
  queryClient.clear();
  on('get_public_config', () => ({ data: config }));
  on('get_me', () => ({ data: profile }));
  on('claim_daily_bonus', () => ({ data: { credited: 0, balance: 10_000 } }));
  on('get_leaderboard', () => ({ data: [{ rank: 1, username: 'olena', net: '0', rounds: '0', balance: 10_000, is_me: true }] }));
  on('get_satellite', () => ({ data: satellite }));
  on('check_username', () => ({ data: 'ok' }));
});
afterEach(cleanup);

export { fake };

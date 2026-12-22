import { FunctionsHttpError } from '@supabase/supabase-js';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateRoulette, validateRouletteBets, WHEEL_ORDER, type RouletteBet } from '../../supabase/functions/_shared/engine/index.ts';
import { chipValues, COLUMNS, ROWS, SPOTS } from '../../src/pages/roulette/table.ts';
import { rotationTo } from '../../src/pages/roulette/Wheel.tsx';
import { called, config, fake, on, open, profile, UID } from './harness.tsx';

const ROUND = '44444444-4444-4444-8444-444444444444';
const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');
const balanceText = () => plain(screen.getByTestId('balance').textContent);

/** Play answer for these bets on a given number, with the balance the server would return. */
const answer = (bets: RouletteBet[], number: number, extra: object = {}) => {
  const outcome = evaluateRoulette(bets, number);
  const balance = 10_000 - outcome.totalBet + outcome.totalPayout;
  return { data: { roundId: ROUND, game: 'roulette', outcome, balanceBefore: 10_000, balance, loseStreak: 0, events: [], replayed: false, ...extra } };
};
const refusal = (status: number, error: string) =>
  ({ error: new FunctionsHttpError(new Response(JSON.stringify({ error }), { status })) });
const lost = () => ({ error: new Error('Failed to send a request to the Edge Function') });

beforeEach(() => {
  // The short wheel keeps these tests fast.
  window.matchMedia = (() => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
});

async function openTable() {
  const user = open('/roulette');
  await screen.findByRole('button', { name: 'Червоне' });
  return user;
}
const spinButton = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Крутити' });

describe('table layout', () => {
  it('offers the 154 bets of SPEC 6.3, each once and inside the grid', () => {
    expect(SPOTS).toHaveLength(154);
    expect(new Set(SPOTS.map((s) => s.key)).size).toBe(154);
    for (const s of SPOTS) {
      expect(validateRouletteBets([{ ...s.shape, amount: 10 }], { minBet: 10, maxBets: 1 }).ok, s.key).toBe(true);
    }
  });

  it('never puts two targets on the same track', () => {
    const taken = new Set<string>();
    const span = (text: string): number[] => {
      const [from, to] = text.split(' / ');
      const start = Number(from);
      const end = !to ? start + 1 : to.startsWith('span') ? start + Number(to.slice(5)) : Number(to);
      return Array.from({ length: end - start }, (_, i) => start + i);
    };
    for (const s of SPOTS) for (const c of span(s.column)) for (const r of span(s.row)) {
      expect(c >= 1 && c <= COLUMNS && r >= 1 && r <= ROWS, s.key).toBe(true);
      expect(taken.has(`${c},${r}`), s.key).toBe(false);
      taken.add(`${c},${r}`);
    }
  });

  it('hides chips below the minimum', () => {
    expect(chipValues(10)).toEqual([10, 50, 100, 500, 1000, 5000]);
    expect(chipValues(30)).toEqual([30, 50, 100, 500, 1000, 5000]);
    expect(chipValues(7000)).toEqual([7000]);
  });

  it('turns every number under the pointer after at least five turns', () => {
    let rotation = 0;
    for (const n of WHEEL_ORDER) {
      const next = rotationTo(n, rotation);
      expect(next - rotation).toBeGreaterThanOrEqual(1800);
      const atPointer = ((-next % 360) + 360) % 360 / (360 / 37);
      expect(WHEEL_ORDER[Math.round(atPointer) % 37]).toBe(n);
      rotation = next;
    }
  });
});

it('sends one entry per tap and reveals the server result after the wheel', async () => {
  let balance = 10_000;
  on('get_me', () => ({ data: { ...profile, balance } }));
  const user = await openTable();
  fake.functions.play = ({ bets }) => { balance = 10_200; return answer(bets as RouletteBet[], 7); };
  await user.click(screen.getByRole('button', { name: 'Червоне' }));
  await user.click(screen.getByRole('button', { name: 'Червоне: $100' }));
  await user.click(screen.getByRole('button', { name: 'Спліт 1–2' }));
  await user.click(screen.getByRole('button', { name: 'Скасувати останню' }));
  await user.click(spinButton());
  await screen.findByText('Крутимо…');
  expect(balanceText()).toBe('$10 000');
  await waitFor(() => expect(balanceText()).toBe('$10 200'));
  expect(called('play')).toHaveLength(1);
  expect(called('play')[0]!.args).toEqual({
    game: 'roulette', requestId: expect.any(String), bets: [{ type: 'red', amount: 100 }, { type: 'red', amount: 100 }],
  });
  const summary = plain(screen.getByText('Виплата').closest('dl')!.textContent);
  expect(summary).toBe('Ставка$200Виплата$400Підсумок+$200');
  expect(sessionStorage.length).toBe(0);
});

it('ignores a double tap', async () => {
  const user = await openTable();
  let release: () => void = () => undefined;
  fake.functions.play = ({ bets }) => new Promise((resolve) => { release = () => resolve(answer(bets as RouletteBet[], 0)); });
  await user.click(screen.getByRole('button', { name: 'Червоне' }));
  await user.dblClick(spinButton());
  await waitFor(() => expect(called('play')).toHaveLength(1));
  release();
  await waitFor(() => expect(spinButton().disabled).toBe(false));
  expect(called('play')).toHaveLength(1);
});

it('explains a refusal and allows another try with a new id', async () => {
  const user = await openTable();
  fake.functions.play = () => refusal(429, 'too_fast');
  await user.click(screen.getByRole('button', { name: 'Червоне' }));
  await user.click(spinButton());
  expect(await screen.findByText('Занадто швидко. Зачекайте секунду')).toBeTruthy();
  await user.click(spinButton());
  await waitFor(() => expect(called('play')).toHaveLength(2));
  expect(new Set(called('play').map((c) => c.args.requestId)).size).toBe(2);
});

it('does not allow more than the balance or the entry limit', async () => {
  on('get_me', () => ({ data: { ...profile, balance: 150 } }));
  on('get_public_config', () => ({ data: { ...config, roulette_max_bets: 2 } }));
  const user = await openTable();
  await user.click(screen.getByRole('button', { name: 'Червоне' }));
  expect(spinButton().disabled).toBe(false);
  await user.click(screen.getByRole('button', { name: 'Чорне' }));
  expect(screen.getByText('Недостатньо фішок')).toBeTruthy();
  expect(spinButton().disabled).toBe(true);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Парне' }).disabled).toBe(true);
});

describe('a lost answer (A29)', () => {
  const receipt = (bets: RouletteBet[], number: number) => {
    const { data } = answer(bets, number);
    return { data: { action: 'game', result: { replayed: true, round_id: ROUND, outcome: data.outcome, balance_after: data.balance } } };
  };

  it('shows the saved round without a second play or a bubble', async () => {
    fake.tables.mascot_phrases = [{ id: UID, source_no: null, mascot: 'major', situation: 'zero', text: 'зеро!' }];
    const user = await openTable();
    fake.functions.play = lost;
    on('get_club_receipt', () => receipt([{ type: 'red', amount: 100 }], 0));
    await user.click(screen.getByRole('button', { name: 'Червоне' }));
    await user.click(spinButton());
    await waitFor(() => expect(plain(document.body.textContent)).toContain('Підсумок−$100'));
    expect(called('play')).toHaveLength(1);
    expect(called('get_club_receipt')[0]!.args).toEqual({ p_request_id: called('play')[0]!.args.requestId, p_kind: 'game', p_resolve: true });
    expect(screen.queryByText('зеро!')).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('stays locked while offline, also after leaving the page, and unlocks on «not applied»', async () => {
    let online = false;
    const user = await openTable();
    fake.functions.play = lost;
    on('get_club_receipt', () => (online
      ? { data: { action: 'not_applied', result: { status: 'not_applied' } } }
      : { error: { message: 'TypeError: Failed to fetch' }, status: 0 }));
    await user.click(screen.getByRole('button', { name: 'Червоне' }));
    await user.click(spinButton());
    await screen.findByRole('button', { name: 'Перевірити ще раз' });
    expect(spinButton().disabled || spinButton().closest('fieldset')!.disabled).toBe(true);
    cleanup();

    const again = await openTable();
    const check = await screen.findByRole('button', { name: 'Перевірити ще раз' });
    online = true;
    await again.click(check);
    expect(await screen.findByText('Дію не виконано')).toBeTruthy();
    expect(spinButton().closest('fieldset')!.disabled).toBe(false);
    expect(called('play')).toHaveLength(1);
  });
});

describe('QA scenarios', () => {
  it('are hidden from ordinary players', async () => {
    await openTable();
    expect(screen.queryByText('Тестовий сценарій')).toBeNull();
  });

  it('apply to the next spin only', async () => {
    on('get_me', () => ({ data: { ...profile, is_test: true, rank: null, season_net: null } }));
    const user = await openTable();
    fake.functions.play = ({ bets }) => answer(bets as RouletteBet[], 17);
    await user.click(screen.getByRole('button', { name: 'Червоне' }));
    await user.selectOptions(screen.getByLabelText('Тестовий сценарій'), 'number');
    await user.clear(screen.getByLabelText('Число від 0 до 36'));
    expect(spinButton().disabled).toBe(true);
    await user.type(screen.getByLabelText('Число від 0 до 36'), '17');
    await user.click(spinButton());
    await waitFor(() => expect(called('play')).toHaveLength(1));
    await waitFor(() => expect(spinButton().closest('fieldset')!.disabled).toBe(false));
    await user.click(spinButton());
    await waitFor(() => expect(called('play')).toHaveLength(2));
    expect(called('play').map((c) => c.args.force)).toEqual([{ number: 17 }, undefined]);
  });
});

it('lets the Major comment once, after the wheel', async () => {
  fake.tables.mascot_phrases = [
    { id: UID, source_no: null, mascot: 'major', situation: 'big_win', text: '{name}, поверніть {amount}!' },
    { id: ROUND, source_no: null, mascot: 'major', situation: 'zero', text: 'зеро!' },
  ];
  const user = await openTable();
  fake.functions.play = ({ bets }) => answer(bets as RouletteBet[], 0, { events: ['big_win', 'zero'] });
  await user.click(screen.getByRole('button', { name: 'Число 0' }));
  await user.click(spinButton());
  expect(screen.queryByText(/поверніть/)).toBeNull();
  expect(plain((await screen.findByText(/поверніть/)).textContent)).toBe('olena, поверніть $3 500!');
  expect(screen.queryByText('зеро!')).toBeNull();
});

it('shows rounds and ledger entries in the history', async () => {
  const outcome = evaluateRoulette([{ type: 'red', amount: 100 }, { type: 'dozen', index: 1, amount: 100 }], 7);
  fake.tables.game_rounds = [{ id: ROUND, game: 'roulette', bet: 200, payout: 500, outcome, created_at: '2026-12-22T18:00:00Z' }];
  fake.tables.ledger = [{ id: 1, type: 'admin_credit', amount: 300, balance_after: 10_300, created_at: '2026-12-22T18:00:00Z' }];
  const user = open('/history');
  expect(await screen.findByText('Рулетка майора Бусенка · 7 червоне')).toBeTruthy();
  expect(plain(document.body.textContent)).toContain('Підсумок+$300');
  await user.click(screen.getByRole('button', { name: 'Рух фішок' }));
  expect(await screen.findByText('Нараховано адміном')).toBeTruthy();
  expect(plain(document.body.textContent)).toContain('Залишок: $10 300');
});

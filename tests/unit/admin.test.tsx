import { readFileSync } from 'node:fs';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { situations } from '../../src/content/situations.ts';
import { kyivMidnight } from '../../src/lib/format.ts';
import { placeholders } from '../../src/lib/phrases.ts';
import { called, config, fake, on, open, profile } from './harness.tsx';

const OTHER = '22222222-2222-4222-8222-222222222222';
const plain = (text: string | null | undefined) => (text ?? '').replace(/\s/g, ' ');
const account = (over: object = {}) => ({
  id: OTHER, username: 'petro', role: 'player', status: 'approved', is_test: false, balance: 700,
  created_at: '2026-12-01T10:00:00Z', last_action_at: null, erasure_state: 'none', ...over,
});

beforeEach(() => {
  on('get_me', () => ({ data: { ...profile, role: 'admin' } }));
  on('admin_list_users', () => ({ data: [account()] }));
  on('get_hall_of_fame', () => ({ data: [] }));
});

describe('destructive actions', () => {
  it('resets only after the username is typed', async () => {
    on('admin_reset_player', () => ({ data: { balance: 10_000 } }));
    const user = open('/admin/users');
    await user.click(await screen.findByRole('button', { name: 'Скинути баланс' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Скинути баланс?' }));
    const confirm = dialog.getByRole<HTMLButtonElement>('button', { name: 'Скинути баланс' });
    expect(dialog.queryByRole('checkbox')).toBeNull();
    await user.type(dialog.getByLabelText('Введіть «petro», щоб підтвердити'), 'petr');
    expect(confirm.disabled).toBe(true);
    await user.type(dialog.getByLabelText('Введіть «petro», щоб підтвердити'), 'o');
    await user.click(confirm);
    expect(plain((await screen.findByText(/Баланс скинуто/)).textContent)).toBe('Баланс скинуто: $10 000');
    expect(called('admin_reset_player').map((c) => c.args)).toEqual([{ p_user: OTHER, p_request_id: expect.any(String), p_clear_history: false }]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers a test account to clear its history and to be removed as test data', async () => {
    on('admin_list_users', () => ({ data: [account({ is_test: true })] }));
    fake.functions['admin-users'] = () => ({ data: { deleted: true } });
    const user = open('/admin/test-accounts');
    await user.click(await screen.findByRole('button', { name: 'Скинути баланс' }));
    expect(screen.getByRole('checkbox')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Скасувати' }));
    await user.click(screen.getByRole('button', { name: 'Видалити' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.type(dialog.getByRole('textbox'), 'petro');
    await user.click(dialog.getByRole('button', { name: 'Видалити' }));
    expect(await screen.findByText('Акаунт видалено')).toBeTruthy();
    expect(called('admin-users').map((c) => c.args)).toEqual([{ action: 'delete_user', userId: OTHER, reason: 'test_cleanup' }]);
  });

  it('offers only the completion of an interrupted removal', async () => {
    on('admin_list_users', () => ({ data: [account({ username: 'x_1', status: 'blocked', erasure_state: 'auth_pending' })] }));
    open('/admin/users');
    expect(await screen.findByRole('button', { name: 'Завершити видалення' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Розблокувати' })).toBeNull();
  });
});

it('pages the ledger with the last row as the cursor', async () => {
  const row = (id: number) => ({
    id: String(id), username: 'petro', type: 'bet', amount: -10, balance_after: 100, comment: null, created_by_name: null, created_at: `2026-12-20T10:00:00.${id}+00:00`,
  });
  on('admin_ledger', ({ p_before_id }) => ({ data: p_before_id === null ? Array.from({ length: 50 }, (_, i) => row(200 - i)) : [row(3)] }));
  const user = open('/admin/ledger');
  await user.click(await screen.findByRole('button', { name: 'Показати ще' }));
  await waitFor(() => expect(screen.getAllByText('Ставка')).toHaveLength(51));
  expect(called('admin_ledger')[1]!.args).toEqual({ p_user: null, p_limit: 50, p_before: row(151).created_at, p_before_id: '151' });
  expect(screen.queryByRole('button', { name: 'Показати ще' })).toBeNull();
});

it('closes a season once after its name is confirmed', async () => {
  fake.tables.seasons = [{ id: 7, name: 'Сезон 1', started_at: '2026-12-01T00:00:00Z' }];
  on('admin_new_season', () => ({ data: { closed_season_id: 7, new_season_id: 8, players_reset: 3 } }));
  const user = open('/admin/seasons');
  await user.type(await screen.findByLabelText('Назва нового сезону'), 'Сезон 2');
  await user.click(screen.getByRole('button', { name: 'Почати новий сезон' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.type(dialog.getByRole('textbox'), 'Сезон 2');
  await user.click(dialog.getByRole('button', { name: 'Почати новий сезон' }));
  expect(await screen.findByText('Новий сезон розпочато. Гравців: 3')).toBeTruthy();
  expect(called('admin_new_season').map((c) => c.args)).toEqual([{ p_name: 'Сезон 2', p_expected_season_id: 7, p_request_id: expect.any(String) }]);
});

describe('configuration', () => {
  const saved = { ...config, satellite_goal: 1_000_000, wallet_enabled: false, bonus_tz: 'Europe/Kyiv', id: 1 };

  it('sends only what changed and blocks values outside the range', async () => {
    on('admin_get_config', () => ({ data: saved }));
    on('admin_update_config', ({ p_patch }) => ({ data: { ...saved, ...(p_patch as object) } }));
    const user = open('/admin/config');
    const field = await screen.findByLabelText('Мінімальна ставка, кратна 10');
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти зміни' });
    expect(save.disabled).toBe(true);
    await user.clear(field);
    await user.type(field, '25');
    expect(save.disabled).toBe(true);
    await user.clear(field);
    await user.type(field, '20');
    await user.click(save);
    expect(await screen.findByText('Налаштування збережено')).toBeTruthy();
    expect(called('admin_update_config').map((c) => c.args)).toEqual([{ p_patch: { min_bet: 20 } }]);
  });

  it('does not publish a document version that this build does not contain', async () => {
    on('admin_get_config', () => ({ data: saved }));
    const user = open('/admin/config');
    const field = await screen.findByLabelText('Версія документів');
    await user.clear(field);
    await user.type(field, '9.9');
    expect(screen.getByRole('alert').textContent).toContain('версії 1.3 від 2026-12-12');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Зберегти зміни' }).disabled).toBe(true);
  });
});

describe('phrases', () => {
  const seed = JSON.parse(readFileSync('seed/mascot_phrases.json', 'utf8')) as Array<{ situation: string; text: string; source_no: number }>;

  it('knows every seeded situation and a value for each seeded placeholder', () => {
    for (const { situation, text, source_no } of seed) {
      const known = ['name', ...(situations[situation]?.values ?? [])];
      expect(situations[situation], situation).toBeDefined();
      expect(placeholders(text).filter((p) => !known.includes(p)), `phrase ${source_no}`).toEqual([]);
    }
  });

  it('previews, warns about a missing value and saves under the same id', async () => {
    fake.tables.mascot_phrases = [{ id: OTHER, source_no: 99, mascot: 'major', situation: 'zero', text: 'Зеро, {name}.', active: true }];
    on('admin_save_phrase', () => ({ data: {} }));
    const user = open('/admin/phrases');
    await user.click(await screen.findByRole('button', { name: 'Змінити' }));
    expect(screen.getByText('Приклад:').parentElement!.textContent).toBe('Приклад: Зеро, olena.');
    const field = screen.getByLabelText('Текст');
    await user.type(field, ' {{amount}');
    expect(screen.getByRole('alert').textContent).toContain('{amount}');
    await user.clear(field);
    await user.type(field, 'Нуль.');
    await user.click(screen.getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Фразу збережено')).toBeTruthy();
    expect(called('admin_save_phrase')[0]!.args).toEqual({ p_id: OTHER, p_mascot: 'major', p_situation: 'zero', p_text: 'Нуль.', p_active: true });
  });
});

describe('statistics', () => {
  const none = { rounds: 0, bet: 0, payout: 0, rtp: null, ggr: 0, avg_bet: null };
  it('shows the return next to its target and dashes without data', async () => {
    on('admin_stats', () => ({ data: {
      games: { slots: none, roulette: { rounds: 2, bet: 400, payout: 200, rtp: 0.5, ggr: 200, avg_bet: 200 } },
      daily_active: [{ day: '2026-12-20', players: 2 }], top_wins: [],
      slot_features: { bus: 1, blackout: 0, lend_lease: 0, envelopes: 0, freespins: 0, confiscated_rounds: 1, confiscated_amount: '9007199254740993' },
      totals: { daily_bonus: 100, admin_credit: 0, admin_debit: 0, deposit: 0, withdraw: -50 },
    } }));
    open('/admin/stats');
    const roulette = (await screen.findByRole('heading', { name: 'Рулетка майора Бусенка' })).parentElement!;
    expect(plain(roulette.textContent)).toContain('Повернення (RTP)50,0%ціль 97,3%Раундів2Ставки$400Виплати$200Дохід казино+$200Середня ставка$200');
    expect(screen.getByRole('heading', { name: 'Донат-слоти Тараса' }).parentElement!.textContent).toContain('—');
    expect(screen.getByText(/9.007.199.254.740.993/)).toBeTruthy();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2);
  });

  it('starts a Kyiv day at the right instant in winter, in summer and on the days of the change', () => {
    expect(['2026-01-15', '2026-07-15', '2026-03-29', '2026-10-25', '2026-10-26'].map((d) => kyivMidnight(d)?.toISOString())).toEqual([
      '2026-01-14T22:00:00.000Z', '2026-07-14T21:00:00.000Z', '2026-03-28T22:00:00.000Z', '2026-10-24T21:00:00.000Z', '2026-10-25T22:00:00.000Z',
    ]);
    expect(kyivMidnight('')).toBeNull();
  });
});

it('reports the reconciliation in words', async () => {
  on('admin_reconcile', () => ({ data: [{ user_id: OTHER, username: 'petro', balance: '10', ledger_sum: '5', diff: '5' }] }));
  const user = open('/admin/reconcile');
  expect(plain((await screen.findByText(/^Баланс/)).textContent)).toBe('Баланс $10, журнал $5, різниця +$5');
  on('admin_reconcile', () => ({ data: [] }));
  await user.click(screen.getByRole('button', { name: 'Перевірити ще раз' }));
  expect(await screen.findByText(/Кожен баланс дорівнює/)).toBeTruthy();
});

it('shows past seasons in the stored order to players', async () => {
  on('get_me', () => ({ data: profile }));
  const top = (['ann', 'видалений гравець'] as const).map((username, i) => ({ rank: i + 1, username, net: 100 - i, balance: 5 }));
  on('get_hall_of_fame', () => ({ data: [{ season_id: 1, name: 'Сезон 1', started_at: '2026-12-01T00:00:00Z', ended_at: '2026-12-20T00:00:00Z', top }] }));
  open('/hall-of-fame');
  await screen.findByRole('heading', { name: 'Сезон 1' });
  expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1ann+$100$5', '2видалений гравець+$99$5']);
});

import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { called, fake, on, open, profile, queryClient, satellite, UID } from './harness.tsx';
import { keys } from '../../src/hooks/queries.ts';

const JOKE = 'Це жарт. Спишуться лише клубні фішки. Переказу не буде.';
const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');
const phrase = (mascot: string, situation: string, text: string, source_no: number | null = null) =>
  ({ id: crypto.randomUUID(), source_no, mascot, situation, text });
const deposit = (status: string, id = '22222222-2222-4222-8222-222222222222') =>
  ({ id, amount: 5000, status, comment: null, created_at: '2026-12-25T10:00:00Z' });
const lobbyLoaded = () => screen.findByText('Вілла Майора');

beforeEach(() => {
  // Every one-time comment of the lobby has been made, unless a test wants to hear it.
  for (const name of ['greeting', 'weather']) sessionStorage.setItem(`patrioty.once.${UID}.${name}`, '1');
  localStorage.setItem(`patrioty.once.${UID}.first-login`, '1');
});

describe('the joke debit (A11)', () => {
  async function fill(amount: string) {
    const user = open('/cashier');
    const form = within((await screen.findByRole('heading', { name: 'Вивести на ЗСУ' })).closest('form')!);
    await user.type(form.getByLabelText('Сума'), amount);
    return { user, submit: form.getByRole<HTMLButtonElement>('button', { name: 'Вивести на ЗСУ' }) };
  }

  it('sends nothing on cancel and one debit on confirm', async () => {
    let balance = 10_000;
    on('get_me', () => ({ data: { ...profile, balance } }));
    on('withdraw', () => { balance = 9_600; return { data: { amount: 400, balance } }; });
    fake.tables.mascot_phrases = [phrase('major', 'withdraw', 'Дякуємо за {amount}!')];
    const { user, submit } = await fill('400');
    await user.click(submit);
    const dialog = await screen.findByRole('dialog', { name: 'Вивести на ЗСУ?' });
    expect(within(dialog).getByText(JOKE)).toBeTruthy();
    expect(plain(dialog.querySelector('dl')!.textContent)).toBe('Спишеться$400Залишиться$9 600');
    await user.click(within(dialog).getByRole('button', { name: 'Скасувати' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(called('withdraw')).toHaveLength(0);

    await user.click(submit);
    await user.click(await screen.findByRole('button', { name: 'Підтвердити списання' }));
    expect(await screen.findByText('Дякуємо за $400!')).toBeTruthy();
    expect(called('withdraw').map((c) => c.args)).toEqual([{ p_amount: 400, p_request_id: expect.any(String) }]);
    await waitFor(() => expect(plain(screen.getByTestId('balance').textContent)).toBe('$9 600'));
  });

  it('refuses more than the balance, zero and fractions before asking', async () => {
    const { user, submit } = await fill('10001');
    expect(submit.disabled).toBe(true);
    const field = submit.closest('form')!.querySelector('input')!;
    for (const bad of ['0', '1.5', '-5', 'x']) {
      await user.clear(field);
      await user.type(field, bad);
      expect(submit.disabled, bad).toBe(true);
    }
  });

  it('looks a lost answer up instead of sending again', async () => {
    on('withdraw', () => ({ status: 0, error: { message: 'offline' } }));
    on('get_club_receipt', () => ({ data: { action: 'withdraw', result: { amount: 400, balance: 9_600 } } }));
    const { user, submit } = await fill('400');
    await user.click(submit);
    await user.click(await screen.findByRole('button', { name: 'Підтвердити списання' }));
    expect(await screen.findByText('Попередню дію виконано')).toBeTruthy();
    expect(called('withdraw')).toHaveLength(1);
    expect(called('get_club_receipt')[0]!.args.p_request_id).toBe(called('withdraw')[0]!.args.p_request_id);
  });
});

describe('deposit requests', () => {
  it('sends one within the limits and then waits for the review', async () => {
    fake.tables.mascot_phrases = [phrase('taras', 'deposit_request', 'Чекай апруву.')];
    on('request_deposit', () => { fake.tables.deposit_requests = [deposit('pending')]; return { data: {} }; });
    const user = open('/cashier');
    const field = within((await screen.findByRole('heading', { name: 'Поповнити' })).closest('form')!).getByLabelText('Сума');
    const send = screen.getByRole<HTMLButtonElement>('button', { name: 'Надіслати заявку' });
    await user.type(field, '99');
    expect(send.disabled).toBe(true);
    await user.clear(field);
    await user.type(field, '5 000');
    await user.click(send);
    expect(await screen.findByText('Чекай апруву.')).toBeTruthy();
    expect(await screen.findByText('Попередня заявка ще очікує розгляду.')).toBeTruthy();
    expect(called('request_deposit').map((c) => c.args.p_amount)).toEqual([5000]);
    expect(send.disabled).toBe(true);
  });

  it('announces a review on the next load only once', async () => {
    localStorage.setItem(`patrioty.deposits.${UID}`, deposit('approved').id);
    fake.tables.deposit_requests = [deposit('approved')];
    fake.tables.mascot_phrases = [phrase('taras', 'deposit_approved', 'Схвалено! Бачиш?')];
    open('/history');
    expect(await screen.findByText('Схвалено! Бачиш?')).toBeTruthy();
    expect(localStorage.getItem(`patrioty.deposits.${UID}`)).toBe('');
  });

  it('lets an admin review with one request per click', async () => {
    on('get_me', () => ({ data: { ...profile, role: 'admin' } }));
    let rows = [{ ...deposit('pending'), user_id: UID, username: 'petro', reviewed_at: null }];
    on('admin_list_deposits', () => ({ data: rows }));
    on('admin_review_deposit', () => { rows = []; return { data: { status: 'rejected', balance: 0 } }; });
    const user = open('/admin/deposits');
    await user.type(await screen.findByLabelText('Коментар (необов’язково)'), ' ні ');
    await user.click(screen.getByRole('button', { name: 'Відхилити' }));
    expect(await screen.findByText('Заявку відхилено')).toBeTruthy();
    expect(await screen.findByText('Заявок немає')).toBeTruthy();
    expect(called('admin_review_deposit').map((c) => c.args)).toEqual([
      { p_id: deposit('pending').id, p_approve: false, p_comment: 'ні', p_request_id: expect.any(String) },
    ]);
  });
});

describe('lobby', () => {
  it('greets by rank once per session and names the bonus difference (A36)', async () => {
    sessionStorage.clear();
    on('claim_daily_bonus', () => ({ data: { credited: 300, balance: 10_000 } }));
    fake.tables.mascot_phrases = [phrase('taras', 'daily_bonus', 'Лови {amount}.'), phrase('major', 'lobby_rank1', 'Перше місце, {name}: {rank}.')];
    const user = open('/');
    await user.click(await screen.findByText('Лови $300.'));
    expect(await screen.findByText('Перше місце, olena: 1.')).toBeTruthy();
    expect(sessionStorage.getItem(`patrioty.once.${UID}.greeting`)).toBe('1');
  });

  it('says nothing by rank to a test account and never shows raw braces', async () => {
    sessionStorage.clear();
    on('get_me', () => ({ data: { ...profile, is_test: true, rank: null, season_net: null } }));
    fake.tables.mascot_phrases = [phrase('major', 'lobby_rank1', 'Ви перші'), phrase('major', 'weather_no_geo', 'Показую {unknown}')];
    open('/');
    await lobbyLoaded();
    await waitFor(() => expect(sessionStorage.getItem(`patrioty.once.${UID}.weather`)).toBe('1'));
    expect(screen.queryByText(/Ви перші|\{/)).toBeNull();
  });

  it('shows Kyiv when the browser gives no location (A12)', async () => {
    sessionStorage.removeItem(`patrioty.once.${UID}.weather`);
    fake.tables.mascot_phrases = [phrase('major', 'weather_no_geo', 'Поки що показую Київ.')];
    open('/');
    expect(await screen.findByText('Поки що показую Київ.')).toBeTruthy();
    expect(screen.getByText('Київ').nextSibling!.textContent).toContain('−3°');
    expect(called('weather')[0]!.args).toEqual({ lat: 50.45, lon: 30.52 });
    expect(screen.getByRole('link', { name: 'Погода: Open-Meteo' }).getAttribute('href')).toBe('https://open-meteo.com/');
  });

  it('uses the browser location, and Kyiv while the prompt is unanswered', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer: (p: unknown) => void = () => undefined;
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: (ok: typeof answer) => { answer = ok; } } }));
    try {
      open('/');
      await screen.findByText('Дивимося у вікно…');
      expect(screen.getByRole('link', { name: 'Донат-слоти Тараса' })).toBeTruthy();
      await vi.advanceTimersByTimeAsync(8_000);
      await screen.findByText('Київ');
      answer({ coords: { latitude: 49.84, longitude: 24.03 } });
      await screen.findByText('У вас');
      expect(called('weather').map((c) => c.args)).toEqual([{ lat: 50.45, lon: 30.52 }, { lat: 49.84, lon: 24.03 }]);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('keeps games open when the weather is unavailable', async () => {
    fake.functions.weather = () => ({ error: new Error('down') });
    open('/');
    expect(await screen.findByText('Погода зараз недоступна.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Рулетка майора Бусенка' })).toBeTruthy();
  });

  it('announces a launch and a new leader between polls', async () => {
    fake.tables.mascot_phrases = [phrase('major', 'satellite_launch', 'Супутник №{count}'), phrase('major', 'leader_change', 'Новий лідер: {leader}')];
    const row = (rank: number, username: string) => ({ rank, username, net: '0', rounds: '5', balance: 1, is_me: username === 'olena' });
    on('get_leaderboard', () => ({ data: [row(1, 'olena'), row(2, 'petro')] }));
    const user = open('/');
    await lobbyLoaded();
    await screen.findByText('petro');
    expect(screen.queryByText(/Супутник №|Новий лідер/)).toBeNull();
    on('get_satellite', () => ({ data: { ...satellite, take: 1_500_000, collected: 500_000, launches: 1, progress_pct: 50 } }));
    await queryClient.invalidateQueries({ queryKey: keys.satellite(UID) });
    await user.click(await screen.findByText('Супутник №1'));
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
    on('get_leaderboard', () => ({ data: [row(1, 'petro'), row(2, 'olena')] }));
    await queryClient.invalidateQueries({ queryKey: keys.leaderboard(UID) });
    expect(await screen.findByText('Новий лідер: petro')).toBeTruthy();
  });

  it('complains about a negative take once per session', async () => {
    on('get_satellite', () => ({ data: { ...satellite, take: -5_000 } }));
    fake.tables.mascot_phrases = [phrase('major', 'satellite_negative', 'Ви що, виграєте?!')];
    open('/');
    expect(await screen.findByText('Ви що, виграєте?!')).toBeTruthy();
    expect(screen.getByText('Збір у мінусі. Майор продає дачу')).toBeTruthy();
    expect(sessionStorage.getItem(`patrioty.once.${UID}.satellite-negative`)).toBe('1');
  });

  it('moves through the four banners by hand', async () => {
    const user = open('/');
    await screen.findByText('ЗБІР НА СУПУТНИК');
    await user.click(screen.getByRole('button', { name: 'Попереднє оголошення' }));
    expect(screen.getByText('4 / 4')).toBeTruthy();
    expect(screen.getAllByRole('listitem').filter((li) => li.className.includes('snap-start')).map((li) => li.querySelectorAll('p').length)).toEqual([2, 2, 2, 2]);
  });
});

it('titles the whole ranking', async () => {
  const names = ['a', 'b', 'c', 'd', 'olena'];
  on('get_leaderboard', () => ({ data: names.map((username, i) => ({ rank: i + 1, username, net: String(-i * 10), rounds: '1', balance: 100, is_me: username === 'olena' })) }));
  open('/leaderboard');
  await screen.findByText('olena (ви)');
  expect(within(screen.getByRole('list')).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
    '1aГоловний донор$0$100', '2bПочесний спонсор супутника−$10$100', '3cПочесний спонсор супутника−$20$100',
    '4dМобілізаційний резерв−$30$100', '5olena (ви)Кандидат на бус−$40$100',
  ]);
});

it('opens the rules with the plain disclaimer', async () => {
  open('/rules');
  const heading = await screen.findByRole('heading', { name: 'Правила' });
  expect(heading.nextSibling!.textContent).toBe('Фішки віртуальні: їх не можна купити, продати чи вивести за гроші, вони не мають грошової цінності. Гра лише для розваги, 18+. Сайт — сатира, всі персонажі вигадані, збіги випадкові.');
  expect(screen.getByRole('row', { name: 'Золотий батон ×60 ×300 ×1500' })).toBeTruthy();
  expect(screen.getByRole('row', { name: 'Число 35 : 1' })).toBeTruthy();
});

import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  forceSlots, playSlots, seededRng, type SlotForce, type SlotRoundOutcome,
} from '../../supabase/functions/_shared/engine/index.ts';
import { slotLine } from '../../src/lib/reactions.ts';
import { betSteps, durationOf, higherBet, largestBet, lowerBet, stepsOf } from '../../src/pages/slots/playback.ts';
import { called, fake, on, open, profile, UID } from './harness.tsx';

const ROUND = '44444444-4444-4444-8444-444444444444';
const plain = (text: string | null) => (text ?? '').replace(/\s/g, ' ');
const scenarios: SlotForce[] = ['mega_win', 'big_win', 'freespins', 'envelopes', 'bus', 'blackout', 'lend_lease', 'loss'];
const forced = (force: SlotForce, seed = 3) => {
  const outcome = forceSlots(force, 100, seededRng(seed));
  delete outcome.forced; // as an ordinary player would receive it
  return outcome;
};

describe('playback order (A23)', () => {
  it('ends every kind of round on the server total', () => {
    const rng = seededRng(42);
    for (let i = 0; i < 3000; i++) {
      const o = playSlots(100, rng);
      const steps = stepsOf(o);
      expect(steps.at(-1)!.win).toBe(o.totalPayout);
      expect(steps.filter((s) => s.kind === 'freeSpin')).toHaveLength(o.freeSpins?.awarded ?? 0);
    }
  });

  it('follows SPEC 8.3', () => {
    const order = ['reels', 'bus', 'lines', 'blackout', 'lines', 'lendLease', 'envelopes', 'island', 'freeSpin', 'islandTotal', 'confiscated'];
    for (const force of scenarios) for (const seed of [1, 2, 3]) {
      let at = 0;
      for (const { kind } of stepsOf(forced(force, seed))) {
        const found = order.indexOf(kind, at);
        expect(found, `${force}: ${kind}`).toBeGreaterThanOrEqual(0);
        at = found;
      }
    }
  });

  it('replaces the win of a blackout instead of adding to it', () => {
    const o = forced('blackout');
    const wins = stepsOf(o).filter((s) => s.kind === 'lines' || s.kind === 'blackout').map((s) => s.win);
    expect(wins).toEqual([o.blackout!.before.win, o.blackout!.before.win, o.base.win]);
  });

  it('keeps every step within two seconds and shortens it under reduced motion', () => {
    for (const force of scenarios) for (const step of stepsOf(forced(force))) {
      expect(durationOf(step, false)).toBeLessThanOrEqual(2000);
      expect(durationOf(step, true)).toBeLessThanOrEqual(300);
    }
  });
});

describe('stakes', () => {
  it('walks through the fixed list from the minimum', () => {
    expect(betSteps(10)).toEqual([10, 20, 50, 100, 200, 500, 1000, 2000, 5000]);
    expect(betSteps(30)).toEqual([30, 50, 100, 200, 500, 1000, 2000, 5000]);
    expect([lowerBet(100, 10), higherBet(100, 10), lowerBet(10, 10), higherBet(5000, 10)]).toEqual([50, 200, 10, 5000]);
    expect([higherBet(130, 10), lowerBet(130, 10)]).toEqual([200, 100]);
  });
  it('rounds «Ва-банк» down to 10 (A10)', () => {
    expect([109, 10, 9, 0].map(largestBet)).toEqual([100, 10, 0, 0]);
  });
});

describe('who comments', () => {
  it('uses the amount of the event itself', () => {
    const o = { ...forced('envelopes'), confiscated: 116_720, totalPayout: 500_000 } as SlotRoundOutcome;
    const amount = (event: string) => plain(slotLine(event, o, 0)!.values!.amount!);
    expect(amount('confiscated')).toBe('$116 720');
    expect(amount('mega_win')).toBe('$499 900');
    expect(amount('envelopes')).toBe(plain(`$${String(o.envelopes!.amount).replace(/\B(?=(\d{3})+$)/g, ' ')}`));
    expect(slotLine('envelopes', { ...o, envelopes: { count: 3, betMultiplier: 1, amount: 100 } }, 0)).toMatchObject({ mascot: 'major', situation: 'envelopes_major' });
    expect(slotLine('mega_win', o, 0)).toMatchObject({ mascot: 'taras', emotion: 'happy' });
  });
});

describe('screen', () => {
  let balance = 10_000;
  const answer = (outcome: SlotRoundOutcome, events: string[] = []) => {
    balance = 10_000 - outcome.bet + outcome.totalPayout;
    return { data: { roundId: ROUND, game: 'slots', outcome, balanceBefore: 10_000, balance, loseStreak: 0, events, replayed: false } };
  };
  const balanceText = () => plain(screen.getByTestId('balance').textContent);
  const spin = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Крутити' });

  beforeEach(() => {
    window.matchMedia = (() => ({ matches: true, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    balance = 10_000;
    on('get_me', () => ({ data: { ...profile, balance } }));
  });

  it('shows the balance, the parts and one comment after the last step', async () => {
    fake.tables.mascot_phrases = [
      { id: UID, source_no: null, mascot: 'taras', situation: 'lend_lease', text: 'дійшло ×{mult}, {name}' },
      { id: ROUND, source_no: null, mascot: 'major', situation: 'bus', text: 'бус!' },
    ];
    const outcome = forced('lend_lease');
    fake.functions.play = () => answer(outcome, ['lend_lease', 'bus']);
    const user = open('/slots');
    await user.click(await screen.findByRole('button', { name: 'Крутити' }));
    expect(await screen.findByText(/Ленд-ліз: дійшло/)).toBeTruthy();
    expect(balanceText()).toBe('$10 000');
    await waitFor(() => expect(balanceText()).not.toBe('$10 000'), { timeout: 5000 });
    expect(await screen.findByText(`дійшло ×${outcome.lendLease!.multiplier}, olena`)).toBeTruthy();
    expect(screen.queryByText('бус!')).toBeNull();
    expect(called('play')).toHaveLength(1);
    expect(called('play')[0]!.args).toEqual({ game: 'slots', bet: 100, requestId: expect.any(String) });
  });

  it.each([0, 2])('opens the server prize in envelope %i and shows two receipts (A22)', async (choice) => {
    const outcome = { ...forced('loss'), envelopes: { count: 3, betMultiplier: 1, amount: 100 }, rawTotal: 100, totalPayout: 100 } as SlotRoundOutcome;
    fake.functions.play = () => answer(outcome);
    const user = open('/slots');
    await user.click(await screen.findByRole('button', { name: 'Крутити' }));
    const envelopes = await screen.findAllByRole('button', { name: /^Конверт \d$/ });
    expect(envelopes).toHaveLength(3);
    await new Promise((r) => setTimeout(r, 400)); // the choice has no time limit
    await user.click(envelopes[choice]!);
    expect(envelopes[choice]!.textContent).toBe('У конверті $100');
    expect(screen.getAllByText('Розписка: забрав Майор')).toHaveLength(2);
    expect(screen.getByText('Майор забрав собі. Ставку повернуто')).toBeTruthy();
    const summary = await screen.findByText('Конверт ×1: $100');
    expect(plain(within(summary.closest('section')!).getByText('Підсумок', { selector: 'dt' }).parentElement!.textContent)).toBe('Підсумок$0');
  });

  it('skips to the server total', async () => {
    const outcome = forced('freespins');
    fake.functions.play = () => answer(outcome);
    const user = open('/slots');
    await user.click(await screen.findByRole('button', { name: 'Крутити' }));
    await user.click(await screen.findByRole('button', { name: 'Пропустити все' }));
    expect(await screen.findByText(new RegExp(`Фріспіни \\(${outcome.freeSpins!.awarded}\\)`))).toBeTruthy();
    await waitFor(() => expect(balanceText()).toBe(plain(`$${String(balance).replace(/\B(?=(\d{3})+$)/g, ' ')}`)));
    expect(called('play')).toHaveLength(1);
  });

  it('shows the saved round after a reload', async () => {
    const outcome = forced('envelopes');
    fake.tables.game_rounds = [{ id: ROUND, game: 'slots', bet: 100, payout: outcome.totalPayout, outcome, created_at: '2026-12-22T18:00:00Z' }];
    open('/slots');
    expect(await screen.findByText('Останній раунд')).toBeTruthy();
    expect(screen.getByText(new RegExp(`Конверт ×${outcome.envelopes!.betMultiplier}:`))).toBeTruthy();
    expect(called('play')).toEqual([]);
  });

  it('disables the spin below the minimum and bets all in tens (A10)', async () => {
    balance = 109;
    const user = open('/slots');
    await user.click(await screen.findByRole('button', { name: 'Ва-банк' }));
    expect(screen.getByTestId('bet').textContent).toBe('$100');
    fake.functions.play = () => { const reply = answer(forced('loss')); balance = 9; return reply; };
    await user.click(spin());
    await waitFor(() => expect(balanceText()).toBe('$9'), { timeout: 5000 });
    expect(spin().disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Ва-банк' }).disabled).toBe(true);
  });
});

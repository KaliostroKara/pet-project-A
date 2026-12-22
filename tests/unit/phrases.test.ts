import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import contextual from '../../src/content/contextual-phrases.json';
import type { Phrase } from '../../src/lib/api.ts';
import { PhrasePicker, type PhraseContext } from '../../src/lib/phrases.ts';
import { selectEvent } from '../../src/lib/reactions.ts';

const seed = (JSON.parse(readFileSync('seed/mascot_phrases.json', 'utf8')) as Array<Omit<Phrase, 'id'>>)
  .map((p): Phrase => ({ ...p, id: `id-${p.source_no}` }));
const none: PhraseContext = { values: {} };

/** Source numbers that can appear for a situation. */
function reachable(mascot: Phrase['mascot'], situation: string, context: PhraseContext, phrases = seed): number[] {
  const texts = new Set<string | null>();
  for (let i = 0; i < 60; i++) texts.add(new PhrasePicker(() => i / 60).pick(phrases, mascot, situation, context));
  return phrases.filter((p) => p.mascot === mascot && p.situation === situation && texts.has(p.text)).map((p) => p.source_no!);
}

const phrase = (n: number, text: string): Phrase => ({ id: `p${n}`, source_no: null, mascot: 'major', situation: 'zero', text });

describe('PhrasePicker', () => {
  it.each([[7, 5], [6, 5], [3, 2], [2, 1]])('with %i phrases never repeats one of the last %i', (n, window) => {
    const pool = Array.from({ length: n }, (_, i) => phrase(i, `t${i}`));
    const picker = new PhrasePicker();
    const shown = Array.from({ length: 200 }, () => picker.pick(pool, 'major', 'zero', none));
    shown.forEach((text, i) => expect(shown.slice(Math.max(0, i - window), i)).not.toContain(text));
    expect(new Set(shown).size).toBe(n);
  });

  it('reuses the only phrase and returns null without one', () => {
    const picker = new PhrasePicker();
    expect([1, 2].map(() => picker.pick([phrase(1, 'єдина')], 'major', 'zero', none))).toEqual(['єдина', 'єдина']);
    expect(picker.pick([], 'major', 'zero', none)).toBeNull();
  });

  it('forgets a deactivated phrase', () => {
    const picker = new PhrasePicker();
    const [a, b] = [phrase(1, 'a'), phrase(2, 'b')];
    const first = picker.pick([a, b], 'major', 'zero', none);
    const rest = [a, b].filter((p) => p.text !== first);
    expect(picker.pick(rest, 'major', 'zero', none)).toBe(rest[0]!.text);
    expect(picker.pick(rest, 'major', 'zero', none)).toBe(rest[0]!.text);
  });

  it('fills placeholders and skips a phrase with a missing value', () => {
    const pool = [phrase(1, '{name} має {amount}')];
    expect(new PhrasePicker().pick(pool, 'major', 'zero', { values: { name: 'Оля', amount: '$5' } })).toBe('Оля має $5');
    expect(new PhrasePicker().pick(pool, 'major', 'zero', { values: { name: 'Оля' } })).toBeNull();
  });
});

describe('seed wordings that state a fact', () => {
  // Each value is its own placeholder, so the picked text equals the seed text.
  const values = { name: '{name}', leader: '{leader}', rank: '{rank}' };
  it('avoids «all stakes lost» when zero pays', () => {
    const paying = reachable('major', 'zero', { values, payout: 350 });
    expect(paying.length).toBeGreaterThan(0);
    for (const n of [93, 95, 96, 97, 98]) expect(paying).not.toContain(n);
    expect(reachable('major', 'zero', { values, payout: 0 })).toEqual(expect.arrayContaining([93, 95, 96, 97, 98]));
  });

  it('says «five in a row» at exactly five', () => {
    const at = (loseStreak: number) => reachable('major', 'lose_streak', { values, loseStreak });
    expect(at(5)).toEqual(expect.arrayContaining([109, 110, 113]));
    expect(at(10).filter((n) => [109, 110, 113].includes(n))).toEqual([]);
  });

  it('keeps the exception to the original wording', () => {
    const edited = seed.map((p) => (p.source_no === 93 ? { ...p, text: 'Зеро. Нова редакція.' } : p));
    expect(reachable('major', 'zero', { values, payout: 350 }, edited)).toContain(93);
  });

  it('counts eagles and a fallen rank', () => {
    expect(reachable('taras', 'freespins_start', { values, eagles: 4 })).not.toContain(36);
    expect(reachable('taras', 'freespins_start', { values, eagles: 3 })).toContain(36);
    expect(reachable('major', 'leader_change', { values })).not.toContain(144);
    expect(reachable('major', 'leader_change', { values, rankFell: true })).toContain(144);
  });

  it('lists the wordings exactly as in the seed', () => {
    for (const c of contextual) expect(seed.find((p) => p.source_no === c.source_no)).toMatchObject(c);
  });
});

describe('selectEvent', () => {
  it('takes the first event without a recent bubble', () => {
    expect(selectEvent(['zero', 'zero_balance', 'max_bet'], Infinity)).toBe('zero');
    expect(selectEvent(['zero', 'zero_balance'], 20_000)).toBe('zero');
    expect(selectEvent([], Infinity)).toBeNull();
  });
  it('keeps only exempt events for 20 seconds', () => {
    expect(selectEvent(['zero', 'zero_balance', 'max_bet'], 19_999)).toBe('zero_balance');
    expect(selectEvent(['zero', 'lose_streak', 'max_bet'], 0)).toBeNull();
    expect(selectEvent(['big_win', 'zero'], 0)).toBe('big_win');
  });
});

import contextual from '../content/contextual-phrases.json';
import type { Phrase } from './api.ts';

export type Mascot = Phrase['mascot'];
export type Emotion = 'sly' | 'happy' | 'angry' | 'money';

/** Facts of the moment. Phrases that would contradict them are not offered. */
export interface PhraseContext {
  /** Values for {name}, {amount} and the other placeholders. A phrase with a missing value is skipped. */
  values: Record<string, string>;
  payout?: number;
  loseStreak?: number;
  eagles?: number;
  rankFell?: boolean;
}

/** Seed wordings that state a fact, by source_no (SPEC 8.2). An edited phrase has no exception. */
const rules: Array<{ numbers: number[]; holds: (c: PhraseContext) => boolean }> = [
  { numbers: [36], holds: (c) => c.eagles === 3 },
  { numbers: [93, 95, 96, 97, 98], holds: (c) => c.payout === 0 },
  { numbers: [109, 110, 113], holds: (c) => c.loseStreak === 5 },
  { numbers: [144], holds: (c) => c.rankFell === true },
];

function factsHold(phrase: Phrase, context: PhraseContext): boolean {
  const original = contextual.some((c) =>
    c.source_no === phrase.source_no && c.mascot === phrase.mascot && c.situation === phrase.situation && c.text === phrase.text);
  return !original || rules.every((r) => !r.numbers.includes(phrase.source_no!) || r.holds(context));
}

export const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);

/** Remembers which phrases were shown, per mascot and situation. */
export class PhrasePicker {
  private readonly shown = new Map<string, string[]>();
  private readonly random: () => number;

  constructor(random: () => number = Math.random) {
    this.random = random;
  }

  /** A random phrase that is not among the last min(5, N − 1) shown, or null when none fits. */
  pick(phrases: Phrase[], mascot: Mascot, situation: string, context: PhraseContext): string | null {
    const pool = phrases.filter((p) => p.mascot === mascot && p.situation === situation && factsHold(p, context)
      && placeholders(p.text).every((key) => context.values[key] !== undefined));
    if (pool.length === 0) return null;
    const key = `${mascot}/${situation}`;
    const recent = (this.shown.get(key) ?? []).filter((id) => pool.some((p) => p.id === id));
    const excluded = recent.slice(0, Math.min(5, pool.length - 1));
    const fresh = pool.filter((p) => !excluded.includes(p.id));
    const chosen = fresh[Math.floor(this.random() * fresh.length)]!;
    this.shown.set(key, [chosen.id, ...(this.shown.get(key) ?? []).filter((id) => id !== chosen.id)]);
    return chosen.text.replace(/\{(\w+)\}/g, (_, name: string) => context.values[name]!);
  }
}

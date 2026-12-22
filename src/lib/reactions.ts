import type { Emotion, Mascot } from './phrases.ts';

export const BUBBLE_COOLDOWN_MS = 20_000;
/** These events may follow another bubble at once (SPEC 6.4). */
const EXEMPT = new Set(['confiscated', 'mega_win', 'big_win', 'freespins_start', 'zero_balance']);

/** The one event a round may comment on. Events arrive from the server in priority order. */
export function selectEvent(events: string[], sinceLastBubbleMs: number): string | null {
  return events.find((e) => sinceLastBubbleMs >= BUBBLE_COOLDOWN_MS || EXEMPT.has(e)) ?? null;
}

export interface Reaction {
  mascot: Mascot;
  emotion: Emotion;
}

/** The Major comments on roulette (SPEC 8.2). */
export const rouletteReactions: Record<string, Reaction> = {
  big_win: { mascot: 'major', emotion: 'angry' },
  zero: { mascot: 'major', emotion: 'happy' },
  zero_balance: { mascot: 'major', emotion: 'happy' },
  lose_streak: { mascot: 'major', emotion: 'sly' },
  max_bet: { mascot: 'major', emotion: 'money' },
};

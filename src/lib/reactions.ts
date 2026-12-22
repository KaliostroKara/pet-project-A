import type { RouletteOutcome, SlotRoundOutcome, WholeAmount } from '../../supabase/functions/_shared/engine/index.ts';
import { formatChips } from './format.ts';
import type { Emotion, Mascot, PhraseContext } from './phrases.ts';

/** One thing a mascot may say. {name} is added when it is shown. */
export interface Line extends Omit<PhraseContext, 'values'> {
  /** `any` picks one of the two at random among those that have a fitting phrase. */
  mascot: Mascot | 'any';
  emotion: Emotion;
  situation: string;
  values?: Record<string, string>;
}

export const BUBBLE_COOLDOWN_MS = 20_000;
/** These events may follow another bubble at once (SPEC 6.4). */
const EXEMPT = new Set(['confiscated', 'mega_win', 'big_win', 'freespins_start', 'zero_balance']);

/** The one event a round may comment on. Events arrive from the server in priority order. */
export function selectEvent(events: string[], sinceLastBubbleMs: number): string | null {
  return events.find((e) => sinceLastBubbleMs >= BUBBLE_COOLDOWN_MS || EXEMPT.has(e)) ?? null;
}

type Reaction = [Mascot, Emotion];

/** The Major comments on roulette, Taras on slots with the Major's own features excepted (SPEC 8.2). */
const roulette: Record<string, Reaction> = {
  big_win: ['major', 'angry'], zero: ['major', 'happy'], zero_balance: ['major', 'happy'],
  lose_streak: ['major', 'sly'], max_bet: ['major', 'money'],
};
const slots: Record<string, Reaction> = {
  confiscated: ['major', 'money'], mega_win: ['taras', 'happy'], big_win: ['taras', 'happy'], freespins_start: ['taras', 'happy'],
  envelopes: ['major', 'money'], envelopes_major: ['major', 'happy'], golden_loaf: ['taras', 'happy'], lend_lease: ['taras', 'money'],
  blackout: ['taras', 'angry'], bus: ['major', 'sly'], zero_balance: ['taras', 'sly'], lose_streak: ['taras', 'sly'], max_bet: ['taras', 'money'],
};

function line(table: Record<string, Reaction>, situation: string, facts: Omit<Line, 'mascot' | 'emotion' | 'situation'>): Line | null {
  const reaction = table[situation];
  return reaction ? { mascot: reaction[0], emotion: reaction[1], situation, ...facts } : null;
}

export const rouletteLine = (event: string, o: RouletteOutcome, loseStreak: number): Line | null =>
  line(roulette, event, { payout: o.totalPayout, loseStreak, values: { amount: formatChips(o.totalPayout - o.totalBet) } });

export function slotLine(event: string, o: SlotRoundOutcome, loseStreak: number): Line | null {
  const amounts: Record<string, WholeAmount | undefined> = { confiscated: o.confiscated, envelopes: o.envelopes?.amount };
  const situation = event === 'envelopes' && o.envelopes?.betMultiplier === 1 ? 'envelopes_major' : event;
  return line(slots, situation, {
    loseStreak, eagles: o.base.scatterCount,
    values: {
      amount: formatChips(amounts[event] ?? o.totalPayout - o.bet),
      ...(o.lendLease ? { mult: String(o.lendLease.multiplier) } : {}),
    },
  });
}

/** Taras sums up the island after its playback. */
export const islandLine = (win: WholeAmount): Line => ({
  mascot: 'taras', emotion: 'money', situation: win === 0 ? 'freespins_end_zero' : 'freespins_end', values: { amount: formatChips(win) },
});

import type { WholeAmount } from '../../supabase/functions/_shared/engine/index.ts';

export type { WholeAmount };

const grouping = new Intl.NumberFormat('uk-UA', { useGrouping: 'always', maximumFractionDigits: 0 });

/** Club chips as «$12 345». Exact for any whole amount. */
export function formatChips(value: WholeAmount): string {
  const n = BigInt(value);
  const text = `$${grouping.format(n < 0n ? -n : n)}`;
  return n < 0n ? `−${text}` : text;
}

/** A signed result such as «+$100» or «−$60». */
export function formatSigned(value: WholeAmount): string {
  return BigInt(value) > 0n ? `+${formatChips(value)}` : formatChips(value);
}

/** Calendar date in Kyiv as YYYY-MM-DD, comparable with last_bonus_date. */
export function kyivDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(at);
}

/** Parses a signed whole amount typed by an admin. Null when it is not a safe nonzero integer. */
export function parseSignedAmount(text: string): number | null {
  const normalized = text.trim().replace('−', '-');
  if (!/^[+-]?\d+$/.test(normalized)) return null;
  const n = Number(normalized);
  return Number.isSafeInteger(n) && n !== 0 ? n : null;
}

/** Parses a positive whole amount typed by a player. */
export function parseAmount(text: string): number | null {
  const n = parseSignedAmount(text.replace(/\s/g, ''));
  return n !== null && n > 0 ? n : null;
}

/** The instant at which a Kyiv calendar date begins, or null for an incomplete date. */
export function kyivMidnight(date: string): Date | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return null;
  // Kyiv is two or three hours ahead of UTC, so one of the two is midnight.
  for (const offset of ['+03:00', '+02:00']) {
    const at = new Date(`${date}T00:00:00${offset}`);
    if (Number.isNaN(at.getTime())) return null;
    if (kyivDate(at) === date && kyivDate(new Date(at.getTime() - 1)) !== date) return at;
  }
  return null;
}

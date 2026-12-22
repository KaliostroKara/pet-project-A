import type { Deposit } from './api.ts';
import { formatChips } from './format.ts';
import type { Line } from './reactions.ts';

const key = (userId: string) => `patrioty.deposits.${userId}`;

/**
 * Remembers on this device which requests were still pending and returns those reviewed since then,
 * so each decision is announced once (SPEC 8.2).
 */
export function newlyReviewed(userId: string, deposits: Deposit[]): Deposit[] {
  const waiting = (localStorage.getItem(key(userId)) ?? '').split(',');
  localStorage.setItem(key(userId), deposits.filter((d) => d.status === 'pending').map((d) => d.id).join(','));
  return deposits.filter((d) => d.status !== 'pending' && waiting.includes(d.id));
}

export const requestedLine = (amount: number): Line => ({
  mascot: 'taras', emotion: 'money', situation: 'deposit_request', values: { amount: formatChips(amount) },
});
export const reviewedLine = (d: Deposit): Line => ({
  mascot: 'taras', emotion: d.status === 'approved' ? 'happy' : 'angry', situation: `deposit_${d.status}`, values: { amount: formatChips(d.amount) },
});
export const withdrawnLine = (amount: number): Line => ({
  mascot: 'major', emotion: 'money', situation: 'withdraw', values: { amount: formatChips(amount) },
});

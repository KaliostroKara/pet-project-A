import type { Me } from './api.ts';

export type GatePath = '/blocked' | '/pending' | '/accept-terms';

/** The screen a signed-in user must see instead of the club, in the order of SPEC 8.1. */
export function gateFor(me: Pick<Me, 'status' | 'terms_ok'>): GatePath | null {
  if (me.status === 'blocked') return '/blocked'; // an account in erasure is always blocked
  if (me.status === 'pending') return '/pending';
  if (!me.terms_ok) return '/accept-terms';
  return null;
}

export function isActiveAdmin(me: Pick<Me, 'role' | 'status' | 'terms_ok' | 'is_test'>): boolean {
  return me.role === 'admin' && !me.is_test && gateFor(me) === null;
}

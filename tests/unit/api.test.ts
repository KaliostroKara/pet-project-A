import { describe, expect, it } from 'vitest';
import { gateFor, isActiveAdmin } from '../../src/lib/gate.ts';
import { toApiError } from '../../src/lib/api.ts';

describe('toApiError', () => {
  it.each([
    [0, 'TypeError: Failed to fetch', undefined, 'network'],
    [400, 'insufficient_funds', 'P0001', 'insufficient_funds'],
    [400, 'invalid input syntax for type bigint: "1.5"', '22P02', 'invalid_input'],
    [401, 'JWT expired', 'PGRST303', 'unauthorized'],
    [403, 'forbidden', undefined, 'forbidden'],
    [500, 'boom', 'XX000', 'internal'],
    [400, 'toString', undefined, 'internal'],
  ])('%i %s → %s', (status, message, state, code) => expect(toApiError(status, message, state).code).toBe(code));

  it('treats only a missing or broken answer as an unknown outcome', () => {
    expect([0, 500].map((s) => toApiError(s, '').outcomeUnknown)).toEqual([true, true]);
    expect(toApiError(400, 'invalid_input').outcomeUnknown).toBe(false);
  });
});

describe('gate order (SPEC 8.1)', () => {
  it('resolves blocked, then pending, then consents', () => {
    expect(gateFor({ status: 'blocked', terms_ok: false })).toBe('/blocked');
    expect(gateFor({ status: 'pending', terms_ok: false })).toBe('/pending');
    expect(gateFor({ status: 'approved', terms_ok: false })).toBe('/accept-terms');
    expect(gateFor({ status: 'approved', terms_ok: true })).toBeNull();
  });

  it('opens the admin area only to a current non-test admin', () => {
    const admin = { role: 'admin', status: 'approved', terms_ok: true, is_test: false } as const;
    expect(isActiveAdmin(admin)).toBe(true);
    expect(isActiveAdmin({ ...admin, role: 'player' })).toBe(false);
    expect(isActiveAdmin({ ...admin, terms_ok: false })).toBe(false);
    expect(isActiveAdmin({ ...admin, is_test: true })).toBe(false);
  });
});

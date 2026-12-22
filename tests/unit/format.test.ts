import { describe, expect, it } from 'vitest';
import { formatChips, formatSigned, kyivDate, parseSignedAmount } from '../../src/lib/format.ts';

const plain = (s: string) => s.replace(/\s/g, ' ');

describe('formatChips', () => {
  it.each([
    [0, '$0'], [9, '$9'], [1000, '$1 000'], [12345, '$12 345'], [-60, '−$60'],
    ['9250800000000000', '$9 250 800 000 000 000'], ['9007199254740993', '$9 007 199 254 740 993'],
  ])('%s → %s', (value, text) => expect(plain(formatChips(value))).toBe(text));
});

it('formatSigned marks gains and losses', () => {
  expect([100, 0, -60].map((n) => plain(formatSigned(n)))).toEqual(['+$100', '$0', '−$60']);
});

it('kyivDate follows Kyiv midnight in winter and summer', () => {
  expect(kyivDate(new Date('2026-12-12T21:59:59Z'))).toBe('2026-12-12');
  expect(kyivDate(new Date('2026-12-12T22:00:00Z'))).toBe('2026-12-13');
  expect(kyivDate(new Date('2026-07-01T21:00:00Z'))).toBe('2026-07-02');
});

it('parseSignedAmount accepts only nonzero safe integers', () => {
  expect(['300', ' -5 ', '−7', '+4'].map(parseSignedAmount)).toEqual([300, -5, -7, 4]);
  expect(['', '0', '1.5', '1e3', 'abc', '9007199254740992'].map(parseSignedAmount)).toEqual(Array(6).fill(null));
});

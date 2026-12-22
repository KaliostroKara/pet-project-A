import { describe, expect, it, vi } from 'vitest';
import { cryptoRng, mulberry32, rngFrom, seededRng } from '../../supabase/functions/_shared/engine/index.ts';

it('reproduces the seed-42 words of SPEC 6.1', () => {
  const next = mulberry32(42);
  expect(Array.from({ length: 5 }, next)).toEqual([2581720956, 1925393290, 3661312704, 2876485805, 750819978]);
});

it('is deterministic for one seed', () => {
  const draw = (seed: number) => { const r = seededRng(seed); return Array.from({ length: 50 }, () => r.int(37)); };
  expect(draw(7)).toEqual(draw(7));
  expect(draw(7)).not.toEqual(draw(8));
});

describe('rejection sampling', () => {
  it('discards words at and above the largest multiple', () => {
    const limit = Math.floor(2 ** 32 / 37) * 37;
    const words = [limit, 2 ** 32 - 1, limit - 1];
    expect(rngFrom(() => words.shift()!).int(37)).toBe(36);
    expect(words).toEqual([]);
  });

  it('accepts the whole range for 2^32 and one value for 1', () => {
    expect(rngFrom(() => 2 ** 32 - 1).int(2 ** 32)).toBe(2 ** 32 - 1);
    expect(rngFrom(() => 123).int(1)).toBe(0);
  });

  it.each([0, -1, 1.5, 2 ** 32 + 1, NaN])('rejects a range of %s', (n) => {
    expect(() => seededRng(1).int(n)).toThrow(RangeError);
  });
});

describe('cryptoRng', () => {
  it('stays in bounds and reaches every value', () => {
    const rng = cryptoRng();
    const seen = new Set(Array.from({ length: 5000 }, () => rng.int(37)));
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, i) => i));
  });

  it('draws from crypto.getRandomValues, never Math.random', () => {
    const math = vi.spyOn(Math, 'random');
    const source = vi.spyOn(crypto, 'getRandomValues');
    cryptoRng().int(10);
    expect(source).toHaveBeenCalled();
    expect(math).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

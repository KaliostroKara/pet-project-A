export interface Rng {
  /** Uniform integer in [0, maxExclusive). maxExclusive is an integer in [1, 2^32]. */
  int(maxExclusive: number): number;
}

const RANGE = 2 ** 32;

/** Rejection sampling over uniform uint32 words, so no result is more likely than another. */
export function rngFrom(nextUint32: () => number): Rng {
  return {
    int(maxExclusive) {
      if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > RANGE) {
        throw new RangeError('maxExclusive must be an integer in [1, 2^32]');
      }
      const limit = Math.floor(RANGE / maxExclusive) * maxExclusive;
      let u = nextUint32();
      while (u >= limit) u = nextUint32();
      return u % maxExclusive;
    },
  };
}

export function cryptoRng(): Rng {
  const words = new Uint32Array(64);
  let used = words.length;
  return rngFrom(() => {
    if (used === words.length) {
      crypto.getRandomValues(words);
      used = 0;
    }
    return words[used++]!;
  });
}

/** Deterministic source for tests, fixtures and simulation only. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export function seededRng(seed: number): Rng {
  return rngFrom(mulberry32(seed));
}

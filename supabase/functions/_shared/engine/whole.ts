/** Exact whole amount on the wire: a JSON number up to 2^53 − 1, otherwise a decimal string (SPEC 3.2). */
export type WholeAmount = number | string;

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export const toWhole = (value: bigint): WholeAmount =>
  value <= MAX_SAFE && value >= -MAX_SAFE ? Number(value) : value.toString();

import type { RandomSource } from '../ports';

/** A whole number from 0 up to, not including, `limit` (at most 256), each equally likely. */
function randomBelow(limit: number, random: RandomSource): number {
  if (limit <= 1) return 0;
  // Bytes at or above the largest multiple of `limit` are drawn again, so no value is favoured.
  const ceiling = Math.floor(256 / limit) * limit;
  for (;;) {
    const byte = random.bytes(1)[0] ?? 0;
    if (byte < ceiling) return byte % limit;
  }
}

/** A whole number from 0 up to, not including, `limit` (at most 2^32), each equally likely. */
function randomIndex(limit: number, random: RandomSource): number {
  if (limit <= 1) return 0;
  const range = 2 ** 32;
  const ceiling = Math.floor(range / limit) * limit;
  for (;;) {
    const [a = 0, b = 0, c = 0, d = 0] = random.bytes(4);
    const value = a * 2 ** 24 + b * 2 ** 16 + c * 2 ** 8 + d;
    if (value < ceiling) return value % limit;
  }
}

/**
 * `count` items of a list of any length, picked without repeats and in random order (the first
 * steps of a Fisher–Yates shuffle). The list given is not changed.
 */
export function sampled<T>(items: readonly T[], count: number, random: RandomSource): T[] {
  const out = [...items];
  const wanted = Math.max(0, Math.min(Math.floor(count), out.length));
  for (let index = 0; index < wanted; index += 1) {
    const other = index + randomIndex(out.length - index, random);
    const moved = out[index] as T;
    out[index] = out[other] as T;
    out[other] = moved;
  }
  return out.slice(0, wanted);
}

/**
 * A shuffled copy of a short list (Fisher–Yates). The list given is not changed, so the
 * canonical order of a card's options stays as stored (F13).
 */
export function shuffled<T>(items: readonly T[], random: RandomSource): T[] {
  if (items.length > 256) throw new RangeError('shuffled() is for short lists');
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = randomBelow(index + 1, random);
    const moved = out[index] as T;
    out[index] = out[other] as T;
    out[other] = moved;
  }
  return out;
}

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

import type { Clock, RandomSource } from '../ports';
import { ID_PREFIXES, type IdKind } from '../schema/ids';

// Crockford base32, as in the ULID specification.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TIME_LENGTH = 10;
const RANDOM_BYTES = 10;

/** A ULID: 48 bits of time in milliseconds, then 80 random bits, as 26 characters. */
export function encodeUlid(timeMs: number, random: Uint8Array): string {
  if (!Number.isInteger(timeMs) || timeMs < 0 || timeMs >= 2 ** 48) {
    throw new RangeError('ULID time is out of range');
  }
  if (random.length !== RANDOM_BYTES) throw new RangeError('ULID needs 10 random bytes');

  let time = '';
  let rest = timeMs;
  for (let index = 0; index < TIME_LENGTH; index += 1) {
    time = ALPHABET.charAt(rest % 32) + time;
    rest = Math.floor(rest / 32);
  }

  let text = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of random) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      text += ALPHABET.charAt((buffer >>> (bits - 5)) & 31);
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  return time + text;
}

export interface IdFactory {
  /** A new id for a record of this kind, for example `card_01JF…`. */
  next(kind: IdKind): string;
}

/**
 * Ids made by one factory sort in the order they were made, as in the monotonic ULID of the
 * specification: within one millisecond (or if the clock goes back), the random part of the last
 * id is counted up by one. Records created together, such as the cards saved from one set of
 * drafts, keep their order.
 */
export function createIdFactory(clock: Clock, random: RandomSource): IdFactory {
  let lastTime = -1;
  let lastRandom: Uint8Array | null = null;
  return {
    next(kind) {
      const now = clock.now().getTime();
      let bytes: Uint8Array;
      if (lastRandom !== null && now <= lastTime) {
        bytes = Uint8Array.from(lastRandom);
        let index = bytes.length - 1;
        while (index >= 0 && bytes[index] === 255) {
          bytes[index] = 0;
          index -= 1;
        }
        if (index < 0) throw new RangeError('ULID random part overflowed in one millisecond');
        bytes[index] = (bytes[index] ?? 0) + 1;
      } else {
        lastTime = now;
        bytes = random.bytes(RANDOM_BYTES);
      }
      lastRandom = bytes;
      return `${ID_PREFIXES[kind]}_${encodeUlid(lastTime, bytes)}`;
    },
  };
}

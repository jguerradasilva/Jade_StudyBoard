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

export function createIdFactory(clock: Clock, random: RandomSource): IdFactory {
  return {
    next(kind) {
      return `${ID_PREFIXES[kind]}_${encodeUlid(clock.now().getTime(), random.bytes(RANDOM_BYTES))}`;
    },
  };
}

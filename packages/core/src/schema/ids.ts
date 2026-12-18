import { z } from 'zod';

/** Every id is a prefix that names the record type, an underscore and a ULID made on the device. */
export const ID_PREFIXES = {
  collection: 'col',
  card: 'card',
  reviewLog: 'rev',
  device: 'dev',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

// Crockford base32, 26 characters; the first one is at most 7 because a ULID has 128 bits.
const ULID_PATTERN = '[0-7][0-9A-HJKMNP-TV-Z]{25}';

function idSchema(kind: IdKind) {
  const prefix = ID_PREFIXES[kind];
  return z.string().regex(new RegExp(`^${prefix}_${ULID_PATTERN}$`), {
    error: `must be "${prefix}_" followed by a ULID`,
  });
}

export const collectionIdSchema = idSchema('collection');
export const cardIdSchema = idSchema('card');
export const reviewLogIdSchema = idSchema('reviewLog');
export const deviceIdSchema = idSchema('device');

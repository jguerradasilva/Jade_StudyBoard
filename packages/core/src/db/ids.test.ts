import { describe, expect, it } from 'vitest';

import {
  cardIdSchema,
  collectionIdSchema,
  ID_PREFIXES,
  idSchema,
  type IdKind,
} from '../schema/ids';
import { createTestClock, createTestRandom } from '../testing/db';
import { createIdFactory, encodeUlid } from './ids';

describe('ids', () => {
  it('encodes the ULID test vector for time', () => {
    // 1469918176385 ms is "01ARYZ6S41" in the ULID specification.
    expect(encodeUlid(1469918176385, new Uint8Array(10)).slice(0, 10)).toBe('01ARYZ6S41');
    expect(encodeUlid(0, new Uint8Array(10))).toBe('0'.repeat(26));
    expect(encodeUlid(2 ** 48 - 1, new Uint8Array(10).fill(255))).toBe(`7${'Z'.repeat(25)}`);
  });

  it('rejects values outside the ULID range', () => {
    expect(() => encodeUlid(-1, new Uint8Array(10))).toThrow(RangeError);
    expect(() => encodeUlid(2 ** 48, new Uint8Array(10))).toThrow(RangeError);
    expect(() => encodeUlid(1, new Uint8Array(9))).toThrow(RangeError);
  });

  it('makes ids that match the schema of each record type', () => {
    const ids = createIdFactory(createTestClock(), createTestRandom());
    for (const kind of Object.keys(ID_PREFIXES) as IdKind[]) {
      expect(idSchema(kind).safeParse(ids.next(kind)).success).toBe(true);
    }
    expect(cardIdSchema.safeParse(ids.next('collection')).success).toBe(false);
    expect(collectionIdSchema.safeParse(ids.next('collection')).success).toBe(true);
  });

  it('makes different ids at the same instant, and ids that sort by time', () => {
    const clock = createTestClock();
    const ids = createIdFactory(clock, createTestRandom());
    const first = ids.next('card');
    const second = ids.next('card');
    expect(first).not.toBe(second);
    clock.advance(1);
    const later = ids.next('card');
    expect(later > first && later > second).toBe(true);
  });

  it('keeps the order of ids made in the same millisecond, even with random bytes that fall', () => {
    const clock = createTestClock();
    let call = 0;
    const falling = { bytes: (count: number) => new Uint8Array(count).fill(200 - call++) };
    const ids = createIdFactory(clock, falling);
    const made = Array.from({ length: 5 }, () => ids.next('card'));
    expect([...made].sort()).toEqual(made);
    expect(new Set(made).size).toBe(5);
  });

  it('carries over when the random part ends in 255', () => {
    const ids = createIdFactory(createTestClock(), {
      bytes: (count: number) => new Uint8Array(count).fill(255).fill(0, 0, 1),
    });
    const first = ids.next('card');
    const second = ids.next('card');
    expect(second > first).toBe(true);
  });
});

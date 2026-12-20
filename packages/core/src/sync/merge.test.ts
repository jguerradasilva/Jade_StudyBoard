import { describe, expect, it } from 'vitest';

import { DEFAULT_SCHEDULING_PARAMS } from '../scheduling/params';
import type { SyncCard } from '../schema/card';
import { noMedia } from '../schema/media';
import { makeCard, makeCollection, ulid } from '../testing/fixtures';
import { EMPTY_SNAPSHOT, syncSnapshotSchema, type SyncDevice, type SyncSnapshot } from './file';
import { countChanges, mergeSnapshots, NO_CHANGES, snapshotsEqual, stableStringify } from './merge';

const T1 = '2026-12-18T10:00:00.000Z';
const T2 = '2026-12-18T10:00:00.001Z';
const T3 = '2026-12-19T08:30:00.000Z';
const STAMPS = [T1, T2, T3, '2026-12-20T00:00:00.000Z'];

function card(number: number, overrides: Partial<SyncCard> = {}): SyncCard {
  return { ...makeCard(number), media: noMedia(), sourceId: null, deletedAt: null, ...overrides };
}

function collection(updatedAt = T1, name = 'Claude Associate') {
  return { ...makeCollection({ name }), createdAt: T1, updatedAt, deletedAt: null };
}

function snapshot(overrides: Partial<SyncSnapshot> = {}): SyncSnapshot {
  return { ...EMPTY_SNAPSHOT, collections: [collection()], ...overrides };
}

/** A small deterministic generator, so a failing case can be run again from its seed. */
function createRandom(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    chance: (probability: number) => next() < probability,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T,
  };
}

/**
 * A snapshot drawn from small pools of ids, texts and times, so that two snapshots often hold
 * different versions of one record, sometimes with the same `updatedAt`.
 */
function randomSnapshot(seed: number): SyncSnapshot {
  const random = createRandom(seed);
  const stamp = () => random.pick(STAMPS);
  const deleted = () => (random.chance(0.25) ? stamp() : null);

  const collections = [1, 2]
    .filter(() => random.chance(0.8))
    .map((number) => ({
      ...makeCollection({ id: `col_${ulid(number)}`, name: random.pick(['Exam', 'Exam prep']) }),
      createdAt: T1,
      updatedAt: stamp(),
      deletedAt: deleted(),
    }));
  const cards = [1, 2, 3, 4]
    .filter(() => random.chance(0.7))
    .map((number) =>
      card(number, {
        collectionId: `col_${ulid(random.pick([1, 2]))}`,
        question: random.pick(['What is cached first?', 'Which part is cached first?']),
        tags: random.pick([['caching'], ['caching', 'cost'], []]),
        updatedAt: stamp(),
        deletedAt: deleted(),
      }),
    );
  const reviewLogs = [1, 2, 3, 4, 5]
    .filter(() => random.chance(0.6))
    .map((number) => ({
      id: `rev_${ulid(number)}`,
      cardId: `card_${ulid((number % 4) + 1)}`,
      // Two versions of one log should never exist; the merge still has to agree on one.
      rating: random.chance(0.9) ? ('Good' as const) : ('Again' as const),
      reviewedAt: STAMPS[number % STAMPS.length] ?? T1,
      deviceId: `dev_${ulid((number % 2) + 1)}`,
    }));
  const devices: SyncDevice[] = [1, 2]
    .filter(() => random.chance(0.7))
    .map((number) => ({
      id: `dev_${ulid(number)}`,
      name: random.pick(['Windows PC', 'Pixel']),
      platform: number === 1 ? 'desktop' : 'android',
      lastSyncAt: random.chance(0.5) ? stamp() : null,
      createdAt: T1,
      updatedAt: stamp(),
      deletedAt: null,
    }));
  const schedulingParams = random.chance(0.6)
    ? {
        params: { ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: random.pick([0.85, 0.9]) },
        updatedAt: stamp(),
      }
    : null;
  const studyItems = [1, 2, 3]
    .filter(() => random.chance(0.6))
    .map((number) => ({
      id: `item_${ulid(number)}`,
      kind: 'note' as const,
      data: {
        text: random.pick(['Read chapter 3', 'Read chapter 4']),
        color: random.pick(['yellow', 'green'] as const),
        order: number,
        collectionId: null,
      },
      createdAt: T1,
      updatedAt: stamp(),
      deletedAt: deleted(),
    }));
  const studyLogs = [1, 2, 3]
    .filter(() => random.chance(0.6))
    .map((number) => ({
      id: `log_${ulid(number)}`,
      kind: 'pomodoro' as const,
      // Two versions of one log should never exist; the merge still has to agree on one.
      data: { minutes: random.chance(0.9) ? 25 : 50, collectionId: null },
      at: STAMPS[number % STAMPS.length] ?? T1,
      deviceId: `dev_${ulid((number % 2) + 1)}`,
    }));
  return {
    collections,
    sources: [],
    cards,
    reviewLogs,
    devices,
    schedulingParams,
    studyItems,
    studyLogs,
  };
}

const SEEDS = Array.from({ length: 400 }, (_unused, index) => index + 1);
const text = (value: SyncSnapshot) => stableStringify(value);

describe('mergeSnapshots: properties (ADR 003)', () => {
  it('the generator makes valid snapshots that do conflict', () => {
    let conflicts = 0;
    for (const seed of SEEDS.slice(0, 50)) {
      const a = randomSnapshot(seed);
      const b = randomSnapshot(seed + 1000);
      expect(syncSnapshotSchema.safeParse(a).success).toBe(true);
      conflicts += countChanges(a, mergeSnapshots(a, b)).cards;
    }
    expect(conflicts).toBeGreaterThan(20);
  });

  it('is commutative', () => {
    for (const seed of SEEDS) {
      const a = randomSnapshot(seed);
      const b = randomSnapshot(seed + 1000);
      expect(text(mergeSnapshots(a, b)), `seed ${String(seed)}`).toBe(text(mergeSnapshots(b, a)));
    }
  });

  it('is associative', () => {
    for (const seed of SEEDS) {
      const a = randomSnapshot(seed);
      const b = randomSnapshot(seed + 1000);
      const c = randomSnapshot(seed + 2000);
      expect(text(mergeSnapshots(mergeSnapshots(a, b), c)), `seed ${String(seed)}`).toBe(
        text(mergeSnapshots(a, mergeSnapshots(b, c))),
      );
    }
  });

  it('is idempotent', () => {
    for (const seed of SEEDS) {
      const a = randomSnapshot(seed);
      const b = randomSnapshot(seed + 1000);
      const merged = mergeSnapshots(a, b);
      expect(snapshotsEqual(mergeSnapshots(a, a), a), `seed ${String(seed)}`).toBe(true);
      expect(text(mergeSnapshots(merged, b)), `seed ${String(seed)}`).toBe(text(merged));
      expect(text(mergeSnapshots(merged, a)), `seed ${String(seed)}`).toBe(text(merged));
    }
  });

  it('keeps every id, invents no record, and never keeps an older version', () => {
    for (const seed of SEEDS) {
      const a = randomSnapshot(seed);
      const b = randomSnapshot(seed + 1000);
      const merged = mergeSnapshots(a, b);
      for (const kind of ['collections', 'cards', 'devices'] as const) {
        const inputs: { id: string; updatedAt: string }[] = [...a[kind], ...b[kind]];
        expect(new Set(merged[kind].map((record) => record.id))).toEqual(
          new Set(inputs.map((record) => record.id)),
        );
        for (const record of merged[kind]) {
          const versions = inputs.filter((input) => input.id === record.id);
          expect(versions.map((version) => stableStringify(version))).toContain(
            stableStringify(record),
          );
          const latest = versions
            .map((version) => version.updatedAt)
            .sort()
            .at(-1);
          expect(record.updatedAt).toBe(latest);
        }
      }
      expect(new Set(merged.reviewLogs.map((log) => log.id))).toEqual(
        new Set([...a.reviewLogs, ...b.reviewLogs].map((log) => log.id)),
      );
    }
  });
});

describe('mergeSnapshots: rules', () => {
  it('keeps the later edit of a card that changed on both devices', () => {
    const mine = snapshot({
      cards: [card(1, { question: 'Edited on the desktop?', updatedAt: T2 })],
    });
    const theirs = snapshot({
      cards: [card(1, { question: 'Edited on the phone?', updatedAt: T3 })],
    });
    expect(mergeSnapshots(mine, theirs).cards[0]?.question).toBe('Edited on the phone?');
    expect(mergeSnapshots(theirs, mine).cards[0]?.question).toBe('Edited on the phone?');
  });

  it('lets a later deletion win over an edit, and a later edit win over a deletion', () => {
    const edited = card(1, { question: 'Edited?', updatedAt: T2 });
    const deletedLater = card(1, { updatedAt: T3, deletedAt: T3 });
    expect(
      mergeSnapshots(snapshot({ cards: [edited] }), snapshot({ cards: [deletedLater] })).cards[0],
    ).toMatchObject({ deletedAt: T3 });

    const deletedEarlier = card(1, { updatedAt: T1, deletedAt: T1 });
    expect(
      mergeSnapshots(snapshot({ cards: [deletedEarlier] }), snapshot({ cards: [edited] })).cards[0],
    ).toMatchObject({ deletedAt: null, question: 'Edited?' });
  });

  it('settles two edits with the same time the same way on both devices', () => {
    const mine = snapshot({ cards: [card(1, { question: 'Version A?', updatedAt: T2 })] });
    const theirs = snapshot({ cards: [card(1, { question: 'Version B?', updatedAt: T2 })] });
    const first = mergeSnapshots(mine, theirs);
    expect(first).toEqual(mergeSnapshots(theirs, mine));
    expect(first.cards).toHaveLength(1);
  });

  it('keeps the review logs of both devices and each log once', () => {
    const log = (number: number) => ({
      id: `rev_${ulid(number)}`,
      cardId: `card_${ulid(1)}`,
      rating: 'Good' as const,
      reviewedAt: T1,
      deviceId: `dev_${ulid(1)}`,
    });
    const merged = mergeSnapshots(
      snapshot({ cards: [card(1)], reviewLogs: [log(1), log(2)] }),
      snapshot({ cards: [card(1)], reviewLogs: [log(3), log(2)] }),
    );
    expect(merged.reviewLogs.map((entry) => entry.id)).toEqual([
      `rev_${ulid(1)}`,
      `rev_${ulid(2)}`,
      `rev_${ulid(3)}`,
    ]);
  });

  it('keeps the scheduling parameters that were chosen last', () => {
    const older = {
      params: { ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 0.85 },
      updatedAt: T1,
    };
    const newer = { params: DEFAULT_SCHEDULING_PARAMS, updatedAt: T2 };
    expect(
      mergeSnapshots(snapshot({ schedulingParams: older }), snapshot({ schedulingParams: newer }))
        .schedulingParams,
    ).toEqual(newer);
    expect(
      mergeSnapshots(snapshot({ schedulingParams: null }), snapshot({ schedulingParams: older }))
        .schedulingParams,
    ).toEqual(older);
  });

  it('gives a duplicate of a snapshot back unchanged', () => {
    const one = snapshot({ cards: [card(2), card(1)] });
    const merged = mergeSnapshots(one, structuredClone(one));
    expect(snapshotsEqual(merged, one)).toBe(true);
    expect(merged.cards.map((entry) => entry.id)).toEqual([`card_${ulid(1)}`, `card_${ulid(2)}`]);
    expect(countChanges(one, merged)).toEqual(NO_CHANGES);
  });
});

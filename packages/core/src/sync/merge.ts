// The merge of two snapshots (ADR 003). A pure function: no database, no clock.
//
// Every kind of record is merged the same way: for each id, the greater record under one total
// order is kept. Taking the maximum under a total order is commutative, associative and
// idempotent, so devices that have seen the same records hold the same data, whatever the order
// and the number of merges.
import type { SyncSnapshot, SyncedSchedulingParams } from './file';

/** JSON with object keys in sorted order: equal records give equal text. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

/**
 * The later of two versions of a record: the one with the later `updatedAt`. Timestamps are
 * canonical text, so text order is time order. On a tie, the record whose content sorts higher
 * wins: arbitrary, but the same on every device.
 */
function later<T>(a: T, b: T, stampOf: (record: T) => string): T {
  const stampA = stampOf(a);
  const stampB = stampOf(b);
  if (stampA !== stampB) return stampA > stampB ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

function mergeById<T extends { id: string }>(
  a: readonly T[],
  b: readonly T[],
  stampOf: (record: T) => string,
): T[] {
  const byId = new Map<string, T>();
  for (const record of [...a, ...b]) {
    const current = byId.get(record.id);
    byId.set(record.id, current ? later(current, record, stampOf) : record);
  }
  return [...byId.values()].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

const byUpdatedAt = (record: { updatedAt: string }) => record.updatedAt;
// A log never changes, so two logs with one id are the same log. Should they differ, the
// content decides.
const noStamp = () => '';

function mergeParams(
  a: SyncedSchedulingParams | null,
  b: SyncedSchedulingParams | null,
): SyncedSchedulingParams | null {
  if (!a || !b) return a ?? b;
  return later(a, b, byUpdatedAt);
}

/**
 * Merges two snapshots:
 * - collections (with their profiles), sources, cards and devices: the last writer wins per
 *   record, deletion included;
 * - review logs and study logs: union by id;
 * - study items (notes, events, notebook pages): the last writer wins per record;
 * - scheduling parameters: the last writer wins.
 * The records of the result are sorted by id.
 */
export function mergeSnapshots(a: SyncSnapshot, b: SyncSnapshot): SyncSnapshot {
  return {
    collections: mergeById(a.collections, b.collections, byUpdatedAt),
    sources: mergeById(a.sources, b.sources, byUpdatedAt),
    cards: mergeById(a.cards, b.cards, byUpdatedAt),
    reviewLogs: mergeById(a.reviewLogs, b.reviewLogs, noStamp),
    devices: mergeById(a.devices, b.devices, byUpdatedAt),
    schedulingParams: mergeParams(a.schedulingParams, b.schedulingParams),
    studyItems: mergeById(a.studyItems, b.studyItems, byUpdatedAt),
    studyLogs: mergeById(a.studyLogs, b.studyLogs, noStamp),
  };
}

/** True when two snapshots hold the same records, in any order. */
export function snapshotsEqual(a: SyncSnapshot, b: SyncSnapshot): boolean {
  return stableStringify(mergeSnapshots(a, a)) === stableStringify(mergeSnapshots(b, b));
}

export type SyncedKind =
  'collections' | 'sources' | 'cards' | 'reviewLogs' | 'devices' | 'studyItems' | 'studyLogs';
export type SyncCounts = Record<SyncedKind, number>;

export const SYNCED_KINDS: readonly SyncedKind[] = [
  'collections',
  'sources',
  'cards',
  'reviewLogs',
  'devices',
  'studyItems',
  'studyLogs',
];

export const NO_CHANGES: SyncCounts = {
  collections: 0,
  sources: 0,
  cards: 0,
  reviewLogs: 0,
  devices: 0,
  studyItems: 0,
  studyLogs: 0,
};

/** The records of `to` that `from` does not have, or has in another version. */
export function recordsToApply<T extends { id: string }>(
  from: readonly T[],
  to: readonly T[],
): T[] {
  const known = new Map(from.map((record) => [record.id, stableStringify(record)]));
  return to.filter((record) => known.get(record.id) !== stableStringify(record));
}

/** How many records of each kind `to` has that `from` lacks or has in another version. */
export function countChanges(from: SyncSnapshot, to: SyncSnapshot): SyncCounts {
  return {
    collections: recordsToApply(from.collections, to.collections).length,
    sources: recordsToApply(from.sources, to.sources).length,
    cards: recordsToApply(from.cards, to.cards).length,
    reviewLogs: recordsToApply(from.reviewLogs, to.reviewLogs).length,
    devices: recordsToApply(from.devices, to.devices).length,
    studyItems: recordsToApply(from.studyItems, to.studyItems).length,
    studyLogs: recordsToApply(from.studyLogs, to.studyLogs).length,
  };
}

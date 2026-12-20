// Sync against the local database: read the synced records, merge them with the file, write the
// result back in one transaction and recompute the card states that depend on it (ADR 003).
import { eq } from 'drizzle-orm';

import { nextUpdatedAt, nowText, type DbContext } from '../db/database';
import {
  cards,
  collections,
  devices,
  reviewLogs,
  settings,
  sources,
  studyItems,
  studyLogs,
} from '../db/schema';
import type { SyncCard } from '../schema/card';
import { deviceIdSchema } from '../schema/ids';
import { SCHEDULING_PARAMS_KEY, schedulingParamsSchema } from '../scheduling/params';
import { rebuildCardStates } from '../scheduling/reviews';
import {
  buildSyncFile,
  EMPTY_SNAPSHOT,
  parseSyncJson,
  serializeSyncFile,
  snapshotOf,
  SyncContainsApiKeyError,
  syncDeviceSchema,
  syncSnapshotSchema,
  type DevicePlatform,
  type SyncFileProblem,
  type SyncSnapshot,
} from './file';
import {
  countChanges,
  mergeSnapshots,
  NO_CHANGES,
  recordsToApply,
  snapshotsEqual,
  stableStringify,
  type SyncCounts,
} from './merge';

type CardRow = typeof cards.$inferSelect;

function toSyncCard(row: CardRow): SyncCard {
  return {
    id: row.id,
    collectionId: row.collectionId,
    question: row.question,
    options: row.options,
    correctOptionIds: row.correctOptionIds,
    explanation: row.explanation,
    source: { url: row.sourceUrl, section: row.sourceSection, excerpt: row.sourceExcerpt },
    tags: row.tags,
    media: { question: row.questionMedia, explanation: row.explanationMedia },
    sourceId: row.sourceId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function toCardRow(card: SyncCard): CardRow {
  return {
    id: card.id,
    collectionId: card.collectionId,
    question: card.question,
    options: card.options,
    correctOptionIds: card.correctOptionIds,
    explanation: card.explanation,
    tags: card.tags,
    sourceId: card.sourceId,
    sourceUrl: card.source.url,
    sourceSection: card.source.section,
    sourceExcerpt: card.source.excerpt,
    questionMedia: card.media.question,
    explanationMedia: card.media.explanation,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    deletedAt: card.deletedAt,
  };
}

/**
 * Every synced record of this database, deleted ones included, sorted by id. Throws when a
 * stored record does not fit the sync format, so a broken record is never sent to another device.
 */
export function readSnapshot(context: DbContext): SyncSnapshot {
  const { db } = context;
  const paramsRow = db.select().from(settings).where(eq(settings.key, SCHEDULING_PARAMS_KEY)).get();
  const params = paramsRow ? schedulingParamsSchema.safeParse(paramsRow.value) : null;
  const snapshot = syncSnapshotSchema.parse({
    collections: db.select().from(collections).all(),
    sources: db.select().from(sources).all(),
    cards: db.select().from(cards).all().map(toSyncCard),
    reviewLogs: db.select().from(reviewLogs).all(),
    devices: db.select().from(devices).all(),
    schedulingParams:
      paramsRow && params?.success ? { params: params.data, updatedAt: paramsRow.updatedAt } : null,
    studyItems: db.select().from(studyItems).all(),
    studyLogs: db.select().from(studyLogs).all(),
  });
  // Sorted, so that two databases with the same records give the same snapshot.
  return mergeSnapshots(snapshot, snapshot);
}

interface Applied {
  counts: SyncCounts;
  /**
   * Logs of the file (reviews and study logs) whose id exists here with other content. They are
   * left as they are.
   */
  conflictingLogs: number;
  paramsChanged: boolean;
  statesRebuilt: number;
}

/**
 * Brings the database from `local` to `merged`. Must run inside a transaction. A record of
 * `merged` replaces the local one as a whole, with its own timestamps.
 */
function applySnapshot(context: DbContext, local: SyncSnapshot, merged: SyncSnapshot): Applied {
  const { db } = context;
  const counts = countChanges(local, merged);

  // Parents before children, because the database checks the references.
  for (const row of recordsToApply(local.collections, merged.collections)) {
    db.insert(collections)
      .values(row)
      .onConflictDoUpdate({ target: collections.id, set: row })
      .run();
  }
  for (const row of recordsToApply(local.sources, merged.sources)) {
    db.insert(sources).values(row).onConflictDoUpdate({ target: sources.id, set: row }).run();
  }
  for (const card of recordsToApply(local.cards, merged.cards)) {
    const row = toCardRow(card);
    db.insert(cards).values(row).onConflictDoUpdate({ target: cards.id, set: row }).run();
  }

  // Review logs are only ever added: the database refuses a change to one.
  const localLogIds = new Set(local.reviewLogs.map((log) => log.id));
  const cardsWithNewLogs = new Set<string>();
  let conflictingLogs = 0;
  for (const log of recordsToApply(local.reviewLogs, merged.reviewLogs)) {
    if (localLogIds.has(log.id)) {
      conflictingLogs += 1;
      continue;
    }
    db.insert(reviewLogs).values(log).run();
    cardsWithNewLogs.add(log.cardId);
  }
  counts.reviewLogs -= conflictingLogs;

  for (const row of recordsToApply(local.devices, merged.devices)) {
    db.insert(devices).values(row).onConflictDoUpdate({ target: devices.id, set: row }).run();
  }

  for (const item of recordsToApply(local.studyItems, merged.studyItems)) {
    db.insert(studyItems)
      .values(item)
      .onConflictDoUpdate({ target: studyItems.id, set: item })
      .run();
  }
  // Study logs are only ever added too.
  const localStudyLogIds = new Set(local.studyLogs.map((log) => log.id));
  let conflictingStudyLogs = 0;
  for (const log of recordsToApply(local.studyLogs, merged.studyLogs)) {
    if (localStudyLogIds.has(log.id)) {
      conflictingStudyLogs += 1;
      continue;
    }
    db.insert(studyLogs).values(log).run();
  }
  counts.studyLogs -= conflictingStudyLogs;
  conflictingLogs += conflictingStudyLogs;

  const paramsChanged =
    merged.schedulingParams !== null &&
    stableStringify(merged.schedulingParams) !== stableStringify(local.schedulingParams);
  if (merged.schedulingParams && paramsChanged) {
    const row = {
      key: SCHEDULING_PARAMS_KEY,
      value: merged.schedulingParams.params,
      updatedAt: merged.schedulingParams.updatedAt,
    };
    db.insert(settings).values(row).onConflictDoUpdate({ target: settings.key, set: row }).run();
  }

  // The state of a card is derived: recompute it wherever its inputs changed.
  const statesRebuilt = paramsChanged
    ? rebuildCardStates(context)
    : rebuildCardStates(context, [...cardsWithNewLogs]);
  return { counts, conflictingLogs, paramsChanged, statesRebuilt };
}

/** Adds this device to the list of devices, or updates its entry, as the writer of the file. */
function touchDevice(context: DbContext, device: ThisDevice): void {
  const now = nowText(context.clock);
  const existing = context.db.select().from(devices).where(eq(devices.id, device.id)).get();
  const row = syncDeviceSchema.parse({
    id: device.id,
    name: device.name,
    platform: device.platform,
    lastSyncAt: now,
    createdAt: existing?.createdAt ?? now,
    updatedAt: existing ? nextUpdatedAt(context.clock, existing.updatedAt) : now,
    deletedAt: null,
  });
  context.db.insert(devices).values(row).onConflictDoUpdate({ target: devices.id, set: row }).run();
}

export interface ThisDevice {
  /** The id of this device. The app keeps it outside the database (ADR 003). */
  id: string;
  /** A name the user recognises, for example "Windows PC". */
  name: string;
  platform: DevicePlatform;
}

export interface SyncInput {
  /** The text of the sync file this device writes to, or null when it does not exist yet. */
  target: string | null;
  /**
   * Other sync files found next to it: a conflict copy made by the cloud provider, or the file of
   * another device. They are merged when valid and never written.
   */
  others?: readonly { name: string; text: string }[];
  device: ThisDevice;
}

export type SyncFailure =
  | SyncFileProblem
  /** A text of this device looks like an API key, so no file is written. */
  | 'contains-api-key';

export type SyncResult =
  | {
      ok: true;
      /** The new text of the target file, or null when the file already holds everything. */
      fileText: string | null;
      /** Records this device received, per kind. */
      pulled: SyncCounts;
      /** Records this device added to the file, per kind. */
      pushed: SyncCounts;
      /** Records that none of the files read had, per kind: what the other devices gain. */
      sent: SyncCounts;
      /** True when the scheduling parameters of this device were replaced. */
      paramsChanged: boolean;
      /** Cards whose schedule was recomputed. */
      statesRebuilt: number;
      /** Other files that were not merged, and why. */
      skipped: { name: string; problem: SyncFileProblem }[];
      /** Review logs of the file left out because their id exists here with other content. */
      conflictingLogs: number;
    }
  | { ok: false; reason: SyncFailure; message: string; issues: string[] };

class AbortSync extends Error {
  readonly failure: Extract<SyncResult, { ok: false }>;

  constructor(failure: Extract<SyncResult, { ok: false }>) {
    super(failure.message);
    this.failure = failure;
  }
}

/**
 * One sync (F25): merges the file into the database and returns the text to write back.
 *
 * Nothing is written, here or to the file, when the target file is not a valid sync file or
 * comes from a newer version of the app. The database changes in one transaction, so a failure
 * leaves it as it was. Running it again with the returned text changes nothing.
 */
export function syncWithFile(context: DbContext, input: SyncInput): SyncResult {
  const device: ThisDevice = {
    id: deviceIdSchema.parse(input.device.id),
    name: input.device.name,
    platform: input.device.platform,
  };

  const target = input.target === null ? null : parseSyncJson(input.target);
  if (target && !target.ok) {
    return { ok: false, reason: target.problem, message: target.message, issues: target.issues };
  }
  const fileSnapshot = target ? snapshotOf(target.file) : null;
  const incoming: SyncSnapshot[] = fileSnapshot ? [fileSnapshot] : [];
  const skipped: { name: string; problem: SyncFileProblem }[] = [];
  for (const other of input.others ?? []) {
    const parsed = parseSyncJson(other.text);
    if (parsed.ok) incoming.push(snapshotOf(parsed.file));
    else skipped.push({ name: other.name, problem: parsed.problem });
  }

  try {
    return context.db.transaction((tx) => {
      const inner = { ...context, db: tx };
      const local = readSnapshot(inner);
      const merged = incoming.reduce(mergeSnapshots, local);
      const applied = applySnapshot(inner, local, merged);

      // The file is up to date when it lists this device and holds every record but the entries
      // of other devices. Those change each time another device writes; rewriting for them alone
      // would make two devices answer each other's writes forever. They travel with the next
      // real change.
      const listed =
        fileSnapshot?.devices.some((entry) => entry.id === device.id && !entry.deletedAt) ?? false;
      const upToDate =
        fileSnapshot !== null &&
        listed &&
        snapshotsEqual({ ...fileSnapshot, devices: [] }, { ...merged, devices: [] });

      let fileText: string | null = null;
      let pushed: SyncCounts = NO_CHANGES;
      let sent: SyncCounts = pushed;
      if (!upToDate) {
        touchDevice(inner, device);
        const final = readSnapshot(inner);
        pushed = countChanges(fileSnapshot ?? EMPTY_SNAPSHOT, final);
        sent = countChanges(incoming.reduce(mergeSnapshots, EMPTY_SNAPSHOT), final);
        try {
          fileText = serializeSyncFile(
            buildSyncFile({
              writtenAt: nowText(context.clock),
              writtenBy: device.id,
              snapshot: final,
            }),
          );
        } catch (error) {
          if (!(error instanceof SyncContainsApiKeyError)) throw error;
          // Leaving the transaction with an error undoes what was merged.
          throw new AbortSync({
            ok: false,
            reason: 'contains-api-key',
            message: error.message,
            issues: [],
          });
        }
      }
      return {
        ok: true,
        fileText,
        pulled: applied.counts,
        pushed,
        sent,
        paramsChanged: applied.paramsChanged,
        statesRebuilt: applied.statesRebuilt,
        skipped,
        conflictingLogs: applied.conflictingLogs,
      };
    });
  } catch (error) {
    if (error instanceof AbortSync) return error.failure;
    throw error;
  }
}

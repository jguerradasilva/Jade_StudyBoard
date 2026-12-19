// The sync file (ADR 003): everything two devices of the same user exchange, in one JSON file in
// the user's own cloud folder. Core never reads or writes the file itself: the app hands over the
// text and writes back the text it gets.
import { z } from 'zod';

import { syncCardSchema } from '../schema/card';
import { collectionSchema } from '../schema/collection';
import { LIMITS, nonBlankString, timestampSchema } from '../schema/common';
import { findApiKeyLikeText } from '../schema/export';
import { deviceIdSchema, sourceIdSchema } from '../schema/ids';
import { reviewLogSchema } from '../schema/review';
import { studyItemSchema, studyLogSchema } from '../schema/study';
import { schedulingParamsSchema } from '../scheduling/params';
import { sourceSchema } from '../schema/card';

/**
 * Version of the sync file format. A file with a higher number is never merged or overwritten.
 * 2 (ADR 030): cards carry `media`. An app from before it would drop the field and could write
 * the card back without it, so it has to stop at the number instead.
 */
export const SYNC_SCHEMA_VERSION = 2;
/** The versions this app reads. A file of format 1 is a file of format 2 with no media. */
const READABLE_SYNC_VERSIONS = [1, SYNC_SCHEMA_VERSION] as const;

export const DEVICE_PLATFORMS = ['desktop', 'android'] as const;
export const MAX_DEVICE_NAME_LENGTH = 120;

/** A page or pasted text that cards were drafted from. */
export const syncSourceSchema = z.object({
  id: sourceIdSchema,
  url: sourceSchema.shape.url,
  title: nonBlankString(LIMITS.maxSectionLength),
  readAt: timestampSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
});

/** A device that has taken part in the sync. */
export const syncDeviceSchema = z.object({
  id: deviceIdSchema,
  name: nonBlankString(MAX_DEVICE_NAME_LENGTH),
  platform: z.enum(DEVICE_PLATFORMS),
  /** The last time this device wrote the sync file. */
  lastSyncAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
});

/** The FSRS parameters, with the time they were chosen. */
export const syncedSchedulingParamsSchema = z.object({
  params: schedulingParamsSchema,
  updatedAt: timestampSchema,
});

const snapshotShape = {
  collections: z.array(collectionSchema),
  sources: z.array(syncSourceSchema),
  cards: z.array(syncCardSchema),
  reviewLogs: z.array(reviewLogSchema),
  devices: z.array(syncDeviceSchema),
  schedulingParams: syncedSchedulingParamsSchema.nullable(),
  // The study records of MVP 4 (ADR 026). A file written before them has neither list.
  studyItems: z.array(studyItemSchema).default([]),
  studyLogs: z.array(studyLogSchema).default([]),
};

/**
 * The synced records of one device, deleted ones included. Not in it, by design: the API key,
 * drafts, captures, per-domain consents, device settings and the derived `card_state`.
 */
export const syncSnapshotSchema = z.object(snapshotShape);

interface WithIds {
  collections: { id: string }[];
  sources: { id: string }[];
  cards: { id: string; collectionId: string; sourceId: string | null }[];
  reviewLogs: { id: string; cardId: string }[];
  devices: { id: string }[];
  studyItems: { id: string }[];
  studyLogs: { id: string }[];
}

/** Ids are unique per kind and every reference points at a record in the same file. */
function checkReferences(file: WithIds, context: z.RefinementCtx): void {
  const issue = (path: (string | number)[], message: string) => {
    context.addIssue({ code: 'custom', path, message });
  };
  const idsOf = (key: keyof WithIds) => {
    const seen = new Set<string>();
    file[key].forEach((record, index) => {
      if (seen.has(record.id)) issue([key, index, 'id'], 'this id is used more than once');
      seen.add(record.id);
    });
    return seen;
  };
  const collectionIds = idsOf('collections');
  const sourceIds = idsOf('sources');
  const cardIds = idsOf('cards');
  idsOf('reviewLogs');
  idsOf('devices');
  // A study record names a collection or a card without depending on it (ADR 026).
  idsOf('studyItems');
  idsOf('studyLogs');

  file.cards.forEach((card, index) => {
    if (!collectionIds.has(card.collectionId)) {
      issue(['cards', index, 'collectionId'], 'refers to a collection that is not in the file');
    }
    if (card.sourceId !== null && !sourceIds.has(card.sourceId)) {
      issue(['cards', index, 'sourceId'], 'refers to a source that is not in the file');
    }
  });
  file.reviewLogs.forEach((log, index) => {
    if (!cardIds.has(log.cardId)) {
      issue(['reviewLogs', index, 'cardId'], 'refers to a card that is not in the file');
    }
  });
}

export const syncFileSchema = z
  .object({
    syncSchemaVersion: z.literal(READABLE_SYNC_VERSIONS),
    writtenAt: timestampSchema,
    /** The device that wrote the file. */
    writtenBy: deviceIdSchema,
    ...snapshotShape,
  })
  .superRefine(checkReferences);

export type SyncSource = z.infer<typeof syncSourceSchema>;
export type SyncDevice = z.infer<typeof syncDeviceSchema>;
export type SyncedSchedulingParams = z.infer<typeof syncedSchedulingParamsSchema>;
export type SyncSnapshot = z.infer<typeof syncSnapshotSchema>;
export type SyncFile = z.infer<typeof syncFileSchema>;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const EMPTY_SNAPSHOT: SyncSnapshot = {
  collections: [],
  sources: [],
  cards: [],
  reviewLogs: [],
  devices: [],
  schedulingParams: null,
  studyItems: [],
  studyLogs: [],
};

export type SyncFileProblem =
  /** The text is not JSON. */
  | 'not-json'
  /** Written by a newer version of the app than this one. */
  | 'newer-version'
  /** JSON, but not a valid sync file. */
  | 'invalid';

export type ParsedSyncFile =
  | { ok: true; file: SyncFile }
  | { ok: false; problem: SyncFileProblem; message: string; issues: string[] };

const MAX_REPORTED_ISSUES = 20;

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((text, part) => {
    if (typeof part === 'number') return `${text}[${String(part)}]`;
    return text === '' ? String(part) : `${text}.${String(part)}`;
  }, '');
}

/**
 * Validates the text of a sync file. The file is accepted or refused as a whole, and a refused
 * file is never merged. Fields the format does not define are dropped.
 */
export function parseSyncJson(text: string): ParsedSyncFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, problem: 'not-json', message: 'The sync file is not JSON.', issues: [] };
  }
  if (typeof parsed === 'object' && parsed !== null && 'syncSchemaVersion' in parsed) {
    const version = parsed.syncSchemaVersion;
    if (typeof version === 'number' && version > SYNC_SCHEMA_VERSION) {
      return {
        ok: false,
        problem: 'newer-version',
        message:
          'The sync file was written by a newer version of the app. Update the app on this device, then sync again.',
        issues: [],
      };
    }
  }
  const result = syncFileSchema.safeParse(parsed);
  if (result.success) return { ok: true, file: result.data };
  return {
    ok: false,
    problem: 'invalid',
    message: 'The sync file is not valid, so nothing was merged.',
    // The place and the rule only: never text from the file.
    issues: result.error.issues
      .slice(0, MAX_REPORTED_ISSUES)
      .map((found) => `${formatPath(found.path) || 'file'}: ${found.message}`),
  };
}

/** Thrown instead of writing a sync file that holds text shaped like an API key. */
export class SyncContainsApiKeyError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`The text at ${path} looks like an API key. Remove it, then sync again.`);
    this.name = 'SyncContainsApiKeyError';
    this.path = path;
  }
}

/**
 * Builds the file from a snapshot. Only the fields of the format are copied, so nothing else that
 * sits on a record can reach the file. Throws when the records do not form a valid file.
 */
export function buildSyncFile(input: {
  writtenAt: string;
  writtenBy: string;
  snapshot: SyncSnapshot;
}): SyncFile {
  return syncFileSchema.parse({
    syncSchemaVersion: SYNC_SCHEMA_VERSION,
    writtenAt: input.writtenAt,
    writtenBy: input.writtenBy,
    ...input.snapshot,
  });
}

/** The text written to disk. The last step before the file leaves the app, so the key check is here. */
export function serializeSyncFile(file: SyncFile): string {
  const keyPath = findApiKeyLikeText(file);
  if (keyPath !== null) throw new SyncContainsApiKeyError(keyPath);
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function snapshotOf(file: SyncFile): SyncSnapshot {
  return {
    collections: file.collections,
    sources: file.sources,
    cards: file.cards,
    reviewLogs: file.reviewLogs,
    devices: file.devices,
    schedulingParams: file.schedulingParams,
    studyItems: file.studyItems,
    studyLogs: file.studyLogs,
  };
}

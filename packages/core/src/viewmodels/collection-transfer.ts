// Export and import of one collection (F17), without any screen: both apps call these and only
// pick and write the file. The file is JSON, or a zip package when cards have media files
// (ADR 030). An import always makes a new collection (ADR 008).
import { nowText, type DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { listCards } from '../db/repositories/cards';
import { getCollection, listCollections } from '../db/repositories/collections';
import { listReviewLogs } from '../db/repositories/review-logs';
import { cards, collections, reviewLogs } from '../db/schema';
import { cardSchema } from '../schema/card';
import { LIMITS } from '../schema/common';
import {
  buildExportFile,
  describeImportIssue,
  parseExportJson,
  serializeExportFile,
  type ExportFile,
} from '../schema/export';
import { collectionSchema } from '../schema/collection';
import type { ReviewLog, SchedulingEntry } from '../schema/review';
import { listCardSchedules, rebuildCardStates } from '../scheduling/reviews';
import { coreMessages } from '../i18n/index';
import { looksLikeZip, openCollectionPackage } from '../media/package';
import { utf8Decode, type ZipSource } from '../media/zip';
import type { MediaStore } from '../ports';
import { mediaFileName, mediaFilesOf, type MediaFile } from '../schema/media';

/** The largest JSON an import reads. A collection of 5,000 cards is far below it. */
export const MAX_IMPORT_FILE_BYTES = 20 * 1024 * 1024;

/** The problem reported for a file over `MAX_IMPORT_FILE_BYTES`, by core or by an app that did not read it. */
/** The issue for a file over `MAX_IMPORT_FILE_BYTES`, in the active language. */
export function importTooLargeIssue(): string {
  return coreMessages().importIssue.tooLarge(MAX_IMPORT_FILE_BYTES / 1024 / 1024);
}

export interface CollectionExport {
  /**
   * A name for the file, for example `claude-associate-2026-12-19.json`. It ends in `.zip` when
   * `mediaFiles` is not empty: the file to write is then a package (`writeCollectionPackage`).
   */
  fileName: string;
  /** The text of the export file: the whole file, or `collection.json` of the package. */
  text: string;
  cardCount: number;
  reviewCount: number;
  /** The media files the cards name, each once. Links are not files. */
  mediaFiles: MediaFile[];
}

/** "Claude Associate" → "claude-associate". Letters and digits of any script are kept. */
export function fileSlug(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug === '' ? 'collection' : slug;
}

/**
 * The file of one collection: its profile and cards, and with `includeScheduling` its review
 * history and a snapshot of the schedule (F17). Throws `RecordNotFoundError` for a collection that
 * does not exist, and `ExportContainsApiKeyError` when a text looks like an API key.
 */
export function exportCollection(
  context: DbContext,
  input: { collectionId: string; includeScheduling: boolean },
): CollectionExport {
  const collection = getCollection(context, input.collectionId);
  if (!collection) throw new RecordNotFoundError('collections', input.collectionId);
  const stored = listCards(context, collection.id);
  const exportedAt = nowText(context.clock);

  const scheduling: { entries: SchedulingEntry[]; reviewLogs: ReviewLog[] } = {
    entries: [],
    reviewLogs: [],
  };
  if (input.includeScheduling) {
    const schedules = listCardSchedules(
      context,
      stored.map((card) => card.id),
    );
    for (const card of stored) {
      const schedule = schedules.get(card.id);
      if (schedule) {
        scheduling.entries.push({
          cardId: card.id,
          fsrs: {
            due: schedule.due,
            stability: schedule.stability,
            difficulty: schedule.difficulty,
            state: schedule.state,
            reps: schedule.reps,
            lapses: schedule.lapses,
          },
        });
      }
      scheduling.reviewLogs.push(...listReviewLogs(context, card.id));
    }
  }

  const file = buildExportFile({
    exportedAt,
    collection: {
      id: collection.id,
      name: collection.name,
      generationProfile: collection.generationProfile,
    },
    cards: stored.map((card) => ({
      id: card.id,
      collectionId: card.collectionId,
      question: card.question,
      options: card.options,
      correctOptionIds: card.correctOptionIds,
      explanation: card.explanation,
      source: card.source,
      tags: card.tags,
      media: card.media,
      createdAt: card.createdAt,
      updatedAt: card.updatedAt,
    })),
    ...(input.includeScheduling && { scheduling }),
  });
  const mediaFiles = uniqueFiles(file.cards.flatMap((card) => mediaFilesOf(card.media)));
  const extension = mediaFiles.length > 0 ? 'zip' : 'json';
  return {
    fileName: `${fileSlug(collection.name)}-${exportedAt.slice(0, 10)}.${extension}`,
    text: serializeExportFile(file),
    cardCount: file.cards.length,
    reviewCount: file.reviewLogs?.length ?? 0,
    mediaFiles,
  };
}

function uniqueFiles(files: readonly MediaFile[]): MediaFile[] {
  return [...new Map(files.map((file) => [mediaFileName(file), file])).values()];
}

export type CollectionImportResult =
  | {
      ok: true;
      collectionId: string;
      name: string;
      cardCount: number;
      reviewCount: number;
      /** The media files the imported cards name, each once. */
      mediaFiles: MediaFile[];
      /**
       * How many of `mediaFiles` are not on this device after the import: the file had no
       * package around it, or the package lacked them. Their cards say so where the player
       * would be. Only `importCollectionFile` knows; `importCollection` leaves it at 0.
       */
      missingMedia: number;
    }
  /** `issues` are sentences, one per problem, naming the card where there is one. */
  | { ok: false; issues: string[] };

/** The name for an imported collection: the one in the file, unless a collection has it already. */
function freeName(context: DbContext, wanted: string): string {
  const taken = new Set(listCollections(context).map((collection) => collection.name));
  if (!taken.has(wanted)) return wanted;
  for (let count = 1; ; count += 1) {
    const suffix = count === 1 ? ' (imported)' : ` (imported ${String(count)})`;
    const name = `${wanted.slice(0, LIMITS.maxCollectionNameLength - suffix.length).trimEnd()}${suffix}`;
    if (!taken.has(name)) return name;
  }
}

/**
 * Imports the text of an export file as a new collection (ADR 008). The file is checked as a
 * whole first: one problem anywhere and nothing is stored, and every problem is reported. The
 * collection, its cards and its reviews get new ids, so an import never changes what is already
 * on the device and importing the same file twice gives two collections.
 */
export function importCollection(context: DbContext, text: string): CollectionImportResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_FILE_BYTES) {
    return {
      ok: false,
      issues: [importTooLargeIssue()],
    };
  }
  const parsed = parseExportJson(text);
  if (!parsed.ok) return { ok: false, issues: parsed.issues.map(describeImportIssue) };
  return storeImport(context, parsed.file);
}

/**
 * Imports the file the user picked, whichever of the two it is: an export file of JSON, or a
 * package with media (ADR 030). The file is read by ranges, so a package of any size never sits
 * in memory. The JSON is checked first; only then are the media files of the package stored,
 * and the collection after them.
 */
export async function importCollectionFile(
  context: DbContext,
  input: { source: ZipSource; store: MediaStore },
): Promise<CollectionImportResult> {
  const { source, store } = input;
  const head = await source.read(0, 4);
  if (!looksLikeZip(head)) {
    if (source.size > MAX_IMPORT_FILE_BYTES) return { ok: false, issues: [importTooLargeIssue()] };
    const result = importCollection(context, utf8Decode(await source.read(0, source.size)));
    return result.ok ? withMissing(result, store) : result;
  }
  const opened = await openCollectionPackage(source, MAX_IMPORT_FILE_BYTES);
  if (!opened.ok) return { ok: false, issues: [opened.message] };
  const parsed = parseExportJson(opened.text);
  if (!parsed.ok) return { ok: false, issues: parsed.issues.map(describeImportIssue) };
  const wanted = uniqueFiles(parsed.file.cards.flatMap((card) => mediaFilesOf(card.media)));
  await opened.storeMedia(wanted, store);
  return withMissing(storeImport(context, parsed.file), store);
}

async function withMissing(
  result: Extract<CollectionImportResult, { ok: true }>,
  store: MediaStore,
): Promise<CollectionImportResult> {
  let missingMedia = 0;
  for (const file of result.mediaFiles) {
    if (!(await store.has(file))) missingMedia += 1;
  }
  return { ...result, missingMedia };
}

function storeImport(
  context: DbContext,
  file: ExportFile,
): Extract<CollectionImportResult, { ok: true }> {
  const now = nowText(context.clock);
  const collectionId = context.ids.next('collection');
  const name = freeName(context, file.collection.name);
  const cardIds = new Map(file.cards.map((card) => [card.id, context.ids.next('card')]));

  const importedCardIds = context.db.transaction((tx) => {
    const collection = collectionSchema.parse({
      id: collectionId,
      name,
      generationProfile: file.collection.generationProfile,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    tx.insert(collections).values(collection).run();

    for (const card of file.cards) {
      const id = cardIds.get(card.id) ?? context.ids.next('card');
      const stored = cardSchema.parse({
        ...card,
        id,
        collectionId,
        // When the card was written stays; it is new on this device from now on.
        updatedAt: now,
        deletedAt: null,
      });
      tx.insert(cards)
        .values({
          id: stored.id,
          collectionId,
          question: stored.question,
          options: stored.options,
          correctOptionIds: stored.correctOptionIds,
          explanation: stored.explanation,
          tags: stored.tags,
          sourceId: null,
          sourceUrl: stored.source.url,
          sourceSection: stored.source.section,
          sourceExcerpt: stored.source.excerpt,
          questionMedia: stored.media.question,
          explanationMedia: stored.media.explanation,
          createdAt: stored.createdAt,
          updatedAt: stored.updatedAt,
          deletedAt: null,
        })
        .run();
    }

    // Reviews at the same instant are replayed in id order. New ids made in the same millisecond
    // are not ordered, so the logs are sorted as the file orders them and get the new ids sorted.
    const logs = [...(file.reviewLogs ?? [])].sort(
      (a, b) =>
        Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const logIds = logs.map(() => context.ids.next('reviewLog')).sort();
    for (const [index, log] of logs.entries()) {
      const cardId = cardIds.get(log.cardId);
      const id = logIds[index];
      if (!cardId || id === undefined) continue;
      tx.insert(reviewLogs)
        .values({
          id,
          cardId,
          rating: log.rating,
          reviewedAt: log.reviewedAt,
          deviceId: log.deviceId,
        })
        .run();
    }
    return [...cardIds.values()];
  });

  // The schedule follows from the reviews; the snapshot in the file is not used (ADR 003).
  if ((file.reviewLogs?.length ?? 0) > 0) rebuildCardStates(context, importedCardIds);

  return {
    ok: true,
    collectionId,
    name,
    cardCount: importedCardIds.length,
    reviewCount: file.reviewLogs?.length ?? 0,
    mediaFiles: uniqueFiles(file.cards.flatMap((card) => mediaFilesOf(card.media))),
    missingMedia: 0,
  };
}

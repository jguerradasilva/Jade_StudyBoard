import { z } from 'zod';

import { exportCardSchema, type ExportCard } from './card';
import { exportCollectionSchema, type ExportCollection } from './collection';
import { timestampSchema } from './common';
import { hasMedia } from './media';
import {
  reviewLogSchema,
  schedulingEntrySchema,
  type ReviewLog,
  type SchedulingEntry,
} from './review';
import { looksLikeApiKey } from '../claude/key-shapes';
import { coreMessages } from '../i18n/index';

/**
 * Version of the JSON export format described in docs/brief.md. Format 2 (ADR 030) is format 1
 * with `media` on the cards that have some. A file is written as format 1 when no card has
 * media, so it stays readable by a copy of the app from before.
 */
export const EXPORT_SCHEMA_VERSION = 2;
const READABLE_EXPORT_VERSIONS: readonly number[] = [1, EXPORT_SCHEMA_VERSION];

interface ExportFileShape {
  includesScheduling: boolean;
  collection: { id: string };
  cards: { id: string; collectionId: string }[];
  scheduling?: { cardId: string }[] | undefined;
  reviewLogs?: { id: string; cardId: string }[] | undefined;
}

/** Rules that involve more than one field of the file. */
function checkExportFile(file: ExportFileShape, context: z.RefinementCtx): void {
  const issue = (path: (string | number)[], message: string) => {
    context.addIssue({ code: 'custom', path, message });
  };

  const cardIds = new Set<string>();
  file.cards.forEach((card, index) => {
    if (cardIds.has(card.id)) issue(['cards', index, 'id'], 'this card id is used more than once');
    cardIds.add(card.id);
    if (card.collectionId !== file.collection.id) {
      issue(
        ['cards', index, 'collectionId'],
        'does not match the id of the collection in the file',
      );
    }
  });

  for (const key of ['scheduling', 'reviewLogs'] as const) {
    const present = file[key] !== undefined;
    if (file.includesScheduling && !present) {
      issue([key], 'is required when includesScheduling is true');
    }
    if (!file.includesScheduling && present) {
      issue([key], 'must be left out when includesScheduling is false');
    }
  }

  const scheduled = new Set<string>();
  file.scheduling?.forEach((entry, index) => {
    if (!cardIds.has(entry.cardId)) {
      issue(['scheduling', index, 'cardId'], 'refers to a card that is not in the file');
    }
    if (scheduled.has(entry.cardId)) {
      issue(['scheduling', index, 'cardId'], 'this card has more than one scheduling entry');
    }
    scheduled.add(entry.cardId);
  });

  const logIds = new Set<string>();
  file.reviewLogs?.forEach((log, index) => {
    if (!cardIds.has(log.cardId)) {
      issue(['reviewLogs', index, 'cardId'], 'refers to a card that is not in the file');
    }
    if (logIds.has(log.id)) {
      issue(['reviewLogs', index, 'id'], 'this review id is used more than once');
    }
    logIds.add(log.id);
  });
}

/**
 * Export file, format 1. One collection with its generation profile and its cards. With
 * `includesScheduling`, the review history travels too; `scheduling` is a snapshot for humans and
 * other tools, and the importing device recomputes FSRS state from `reviewLogs` (ADR 003).
 */
export const exportFileSchema = z
  .object({
    schemaVersion: z.literal([1, EXPORT_SCHEMA_VERSION]),
    exportedAt: timestampSchema,
    includesScheduling: z.boolean(),
    collection: exportCollectionSchema,
    cards: z.array(exportCardSchema),
    scheduling: z.array(schedulingEntrySchema).optional(),
    reviewLogs: z.array(reviewLogSchema).optional(),
  })
  .superRefine(checkExportFile);

export type ExportFile = z.infer<typeof exportFileSchema>;

/** One reason why a file was rejected. */
export interface ImportIssue {
  /** Where in the file, for example `cards[3].options[1].text`. Empty for the file as a whole. */
  path: string;
  /** Zero-based index of the card the problem is in, or null when it is not inside a card. */
  cardIndex: number | null;
  message: string;
}

export type ImportResult = { ok: true; file: ExportFile } | { ok: false; issues: ImportIssue[] };

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((text, part) => {
    if (typeof part === 'number') return `${text}[${String(part)}]`;
    return text === '' ? String(part) : `${text}.${String(part)}`;
  }, '');
}

function toImportIssue(issue: z.core.$ZodIssue): ImportIssue {
  const [first, second] = issue.path;
  return {
    path: formatPath(issue.path),
    cardIndex: first === 'cards' && typeof second === 'number' ? second : null,
    message: issue.message,
  };
}

/** A sentence for the user, for example `Card 4 (cards[3].options[1].text): must not be blank`. */
export function describeImportIssue(issue: ImportIssue): string {
  const say = coreMessages().importIssue;
  const where = issue.path === '' ? say.file : issue.path;
  return issue.cardIndex === null
    ? `${where}: ${issue.message}`
    : say.card(issue.cardIndex + 1, where, issue.message);
}

/**
 * Validates a parsed export file. The file is accepted or rejected as a whole: one invalid card
 * rejects everything, and every problem found is reported with its place in the file.
 * Fields the format does not define are dropped.
 */
export function parseExportFile(input: unknown): ImportResult {
  if (typeof input === 'object' && input !== null && 'schemaVersion' in input) {
    const version = input.schemaVersion;
    if (typeof version === 'number' && !READABLE_EXPORT_VERSIONS.includes(version)) {
      return {
        ok: false,
        issues: [
          {
            path: 'schemaVersion',
            cardIndex: null,
            message: coreMessages().importIssue.otherFormat(version, EXPORT_SCHEMA_VERSION),
          },
        ],
      };
    }
  }
  const result = exportFileSchema.safeParse(input);
  if (result.success) return { ok: true, file: result.data };
  return { ok: false, issues: result.error.issues.map(toImportIssue) };
}

/** Same as `parseExportFile`, starting from the text of the file. */
export function parseExportJson(text: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      issues: [{ path: '', cardIndex: null, message: coreMessages().importIssue.notJson }],
    };
  }
  return parseExportFile(parsed);
}

/** Path of the first text that looks like an API key of any provider (ADR 028), or null. */
export function findApiKeyLikeText(value: unknown, path = ''): string | null {
  if (typeof value === 'string') return looksLikeApiKey(value) ? path : null;
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findApiKeyLikeText(item, `${path}[${String(index)}]`);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      const found = findApiKeyLikeText(item, path === '' ? key : `${path}.${key}`);
      if (found !== null) return found;
    }
  }
  return null;
}

/** Thrown instead of writing an export that holds text shaped like an API key. */
export class ExportContainsApiKeyError extends Error {
  readonly path: string;

  constructor(path: string) {
    super(`The text at ${path} looks like an API key. Remove it before exporting.`);
    this.name = 'ExportContainsApiKeyError';
    this.path = path;
  }
}

export interface BuildExportInput {
  /** Time of the export, from the clock of the app. */
  exportedAt: string;
  collection: ExportCollection;
  /** Cards of the collection. Cards with `deletedAt` set are left out. */
  cards: readonly (ExportCard & { deletedAt?: string | null })[];
  /** Give this to export the scheduling too (F17). */
  scheduling?: {
    entries: readonly SchedulingEntry[];
    reviewLogs: readonly ReviewLog[];
  };
}

/**
 * Builds an export file from stored records. Only the fields of the format are copied, so nothing
 * else that sits on a record can leak into the file, and the API key is never an input.
 * Throws when the records do not form a valid file, or when a text looks like an API key
 * (`serializeExportFile` checks that again when the file is written).
 */
export function buildExportFile(input: BuildExportInput): ExportFile {
  const cards = input.cards
    .filter((card) => card.deletedAt == null)
    // A card without media is written as format 1 writes it: without the field.
    .map(({ media, ...card }) => (hasMedia(media) ? { ...card, media } : card));
  const kept = new Set(cards.map((card) => card.id));
  const file = exportFileSchema.parse({
    schemaVersion: cards.some((card) => 'media' in card) ? EXPORT_SCHEMA_VERSION : 1,
    exportedAt: input.exportedAt,
    includesScheduling: input.scheduling !== undefined,
    collection: input.collection,
    cards,
    ...(input.scheduling && {
      scheduling: input.scheduling.entries.filter((entry) => kept.has(entry.cardId)),
      reviewLogs: input.scheduling.reviewLogs.filter((log) => kept.has(log.cardId)),
    }),
  });
  const keyPath = findApiKeyLikeText(file);
  if (keyPath !== null) throw new ExportContainsApiKeyError(keyPath);
  return file;
}

/**
 * The text written to disk. This is the last step before a file leaves the app, so the key check
 * runs here too: a file that was parsed or changed after it was built is checked like any other.
 */
export function serializeExportFile(file: ExportFile): string {
  const keyPath = findApiKeyLikeText(file);
  if (keyPath !== null) throw new ExportContainsApiKeyError(keyPath);
  return `${JSON.stringify(file, null, 2)}\n`;
}

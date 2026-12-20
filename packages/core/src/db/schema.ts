/**
 * Tables of the local SQLite database, the same on desktop (better-sqlite3) and Android
 * (expo-sqlite).
 *
 * Rules that make the data ready to sync (ADR 003):
 * - ids are made on the device (prefix + ULID);
 * - every synced record has `updatedAt`, and is deleted by setting `deletedAt`;
 * - `review_logs` only grows, and each log names the device that wrote it;
 * - `card_state` is derived from the review logs and can be rebuilt at any time.
 *
 * Timestamps are ISO 8601 text in UTC with milliseconds, so they sort as text.
 * After changing this file, run `pnpm --filter @jade/core db:generate`.
 */
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import type { CapturedPage } from '../capture/capture';
import type { DraftCard, DraftQuality, Option } from '../schema/card';
import type { Media } from '../schema/media';
import type { GenerationProfile } from '../schema/profile';
import type { Rating } from '../schema/review';
import type { StudyItemKind, StudyLogKind } from '../schema/study';

const createdAt = () => text('created_at').notNull();
const updatedAt = () => text('updated_at').notNull();
const deletedAt = () => text('deleted_at');

// ---- Synced through the sync file --------------------------------------------------------------

export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  generationProfile: text('generation_profile', { mode: 'json' })
    .$type<GenerationProfile>()
    .notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
});

/** A page (or pasted text) that cards were drafted from: address, title and when it was read. */
export const sources = sqliteTable('sources', {
  id: text('id').primaryKey(),
  /** Null for pasted text. */
  url: text('url'),
  title: text('title').notNull(),
  readAt: text('read_at').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
});

/**
 * Card content. The source address, section and excerpt are kept on the card itself, so a card is
 * complete without its `sources` row (as it is in the export file).
 */
export const cards = sqliteTable(
  'cards',
  {
    id: text('id').primaryKey(),
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id),
    question: text('question').notNull(),
    options: text('options', { mode: 'json' }).$type<Option[]>().notNull(),
    correctOptionIds: text('correct_option_ids', { mode: 'json' }).$type<string[]>().notNull(),
    explanation: text('explanation').notNull(),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull(),
    sourceId: text('source_id').references(() => sources.id),
    sourceUrl: text('source_url'),
    sourceSection: text('source_section').notNull(),
    sourceExcerpt: text('source_excerpt').notNull(),
    // Video or audio shown with the question and with the explanation (ADR 030). Null: none.
    questionMedia: text('question_media', { mode: 'json' }).$type<Media>(),
    explanationMedia: text('explanation_media', { mode: 'json' }).$type<Media>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [index('cards_collection_idx').on(table.collectionId)],
);

/** One row per rating. Never updated and never deleted (enforced by triggers). */
export const reviewLogs = sqliteTable(
  'review_logs',
  {
    id: text('id').primaryKey(),
    cardId: text('card_id')
      .notNull()
      .references(() => cards.id),
    rating: text('rating').$type<Rating>().notNull(),
    reviewedAt: text('reviewed_at').notNull(),
    deviceId: text('device_id').notNull(),
  },
  (table) => [index('review_logs_card_idx').on(table.cardId, table.reviewedAt)],
);

/** Devices that have taken part in the sync. The id of this device is stored outside the database. */
export const devices = sqliteTable('devices', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  platform: text('platform').$type<'desktop' | 'android'>().notNull(),
  lastSyncAt: text('last_sync_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: deletedAt(),
});

/** Key and value settings. Which keys are synced is decided by the code that owns the key. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
  updatedAt: updatedAt(),
});

/**
 * Records of the study tools the user edits (ADR 026): sticky notes, calendar events and
 * notebook pages. `data` is validated per kind by `studyItemSchema`. A reference to a collection
 * inside `data` is not a foreign key: a note outlives its collection.
 */
export const studyItems = sqliteTable(
  'study_items',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<StudyItemKind>().notNull(),
    data: text('data', { mode: 'json' }).$type<unknown>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: deletedAt(),
  },
  (table) => [index('study_items_kind_idx').on(table.kind)],
);

/**
 * Records of something that happened (ADR 026): a finished Pomodoro, an exam simulation. One
 * row each, never updated and never deleted (enforced by triggers), with the device that wrote it.
 */
export const studyLogs = sqliteTable(
  'study_logs',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<StudyLogKind>().notNull(),
    data: text('data', { mode: 'json' }).$type<unknown>().notNull(),
    at: text('at').notNull(),
    deviceId: text('device_id').notNull(),
  },
  (table) => [index('study_logs_kind_idx').on(table.kind, table.at)],
);

// ---- Local to the device -----------------------------------------------------------------------

/** FSRS state per card, derived by replaying the review logs. One row per card. */
export const cardState = sqliteTable(
  'card_state',
  {
    cardId: text('card_id')
      .primaryKey()
      .references(() => cards.id),
    due: text('due').notNull(),
    stability: real('stability').notNull(),
    difficulty: real('difficulty').notNull(),
    scheduledDays: integer('scheduled_days').notNull(),
    learningStep: integer('learning_step').notNull(),
    reps: integer('reps').notNull(),
    lapses: integer('lapses').notNull(),
    state: text('state').$type<'New' | 'Learning' | 'Review' | 'Relearning'>().notNull(),
    lastReview: text('last_review'),
  },
  (table) => [index('card_state_due_idx').on(table.due)],
);

/** What was captured for an import: a page, pasted text or content shared from another app. */
export const captures = sqliteTable('captures', {
  id: text('id').primaryKey(),
  collectionId: text('collection_id')
    .notNull()
    .references(() => collections.id),
  kind: text('kind').$type<'page' | 'paste' | 'share'>().notNull(),
  url: text('url'),
  title: text('title').notNull(),
  /** The captured content. Validate it with `capturedPageSchema` when reading. */
  payload: text('payload', { mode: 'json' }).$type<CapturedPage>().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Cards drafted from a capture, waiting for the user to keep, edit or discard them. */
export const drafts = sqliteTable(
  'drafts',
  {
    id: text('id').primaryKey(),
    captureId: text('capture_id')
      .notNull()
      .references(() => captures.id),
    position: integer('position').notNull(),
    card: text('card', { mode: 'json' }).$type<DraftCard>().notNull(),
    /** The verdict of the quality check, or null when it has not run since the last edit. */
    quality: text('quality', { mode: 'json' }).$type<DraftQuality>(),
    decision: text('decision').$type<'undecided' | 'keep' | 'discard'>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('drafts_capture_idx').on(table.captureId, table.position)],
);

/** The user's confirmation, once per domain, that the content may be used for personal study. */
export const domainConsents = sqliteTable('domain_consents', {
  domain: text('domain').primaryKey(),
  confirmedAt: text('confirmed_at').notNull(),
  /** What robots.txt said at the time, shown as information only. */
  robots: text('robots', { mode: 'json' }).$type<unknown>(),
});

/**
 * Cards whose excerpt was not found when their page was captured again (MVP 3): the page may
 * have changed, so the card may be out of date. Kept on this device only, like drafts: any device
 * that captures the page again finds the same thing. Editing or dismissing the card removes it.
 */
export const sourceAlerts = sqliteTable('source_alerts', {
  cardId: text('card_id')
    .primaryKey()
    .references(() => cards.id),
  /** When the page was captured again. */
  detectedAt: text('detected_at').notNull(),
  /** The title of the page at that capture. */
  pageTitle: text('page_title').notNull(),
});

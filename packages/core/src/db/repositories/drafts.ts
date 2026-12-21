import { and, asc, desc, eq, isNull, ne, sql } from 'drizzle-orm';

import { capturedPageSchema, type CapturedPage } from '../../capture/capture';
import {
  draftCardSchema,
  draftQualitySchema,
  type Card,
  type CardContent,
  type DraftCard,
  type DraftQuality,
} from '../../schema/card';
import { LIMITS } from '../../schema/common';
import { nextUpdatedAt, nowText, type DbContext } from '../database';
import { RecordNotFoundError } from '../errors';
import { captures, collections, drafts } from '../schema';
import { createCards, createSource } from './cards';

export const DRAFT_DECISIONS = ['undecided', 'keep', 'discard'] as const;
export type DraftDecision = (typeof DRAFT_DECISIONS)[number];

/** What was captured for one import. It stays on the device until its drafts are saved or dropped. */
export interface StoredCapture {
  id: string;
  collectionId: string;
  kind: CapturedPage['kind'];
  url: string | null;
  title: string;
  payload: CapturedPage;
  createdAt: string;
}

/** A drafted card waiting for the user's decision (F11). */
export interface StoredDraft {
  id: string;
  captureId: string;
  /** Order in the list, from 0. */
  position: number;
  card: DraftCard;
  decision: DraftDecision;
  /** What the quality check said, or null when it has not run since the last edit (MVP 2). */
  quality: DraftQuality | null;
}

type DraftRow = typeof drafts.$inferSelect;

function toDraft(row: DraftRow): StoredDraft {
  return {
    id: row.id,
    captureId: row.captureId,
    position: row.position,
    card: row.card,
    decision: row.decision,
    quality: row.quality ?? null,
  };
}

/** Stores a capture for a collection, so drafting and triage can go on after the app restarts. */
export function saveCapture(
  context: DbContext,
  input: { collectionId: string; capture: CapturedPage },
): StoredCapture {
  const payload = capturedPageSchema.parse(input.capture);
  const collection = context.db
    .select({ id: collections.id })
    .from(collections)
    .where(and(eq(collections.id, input.collectionId), isNull(collections.deletedAt)))
    .get();
  if (!collection) throw new RecordNotFoundError('collections', input.collectionId);
  const now = nowText(context.clock);
  const stored: StoredCapture = {
    id: context.ids.next('capture'),
    collectionId: input.collectionId,
    kind: payload.kind,
    url: payload.url,
    title: payload.title,
    payload,
    createdAt: now,
  };
  context.db
    .insert(captures)
    .values({ ...stored, updatedAt: now })
    .run();
  return stored;
}

export function getCapture(context: DbContext, id: string): StoredCapture | null {
  const row = context.db.select().from(captures).where(eq(captures.id, id)).get();
  if (!row) return null;
  return {
    id: row.id,
    collectionId: row.collectionId,
    kind: row.kind,
    url: row.url,
    title: row.title,
    payload: row.payload,
    createdAt: row.createdAt,
  };
}

export interface CaptureSummary {
  id: string;
  collectionId: string;
  title: string;
  url: string | null;
  createdAt: string;
  draftCount: number;
}

/** Captures that still have drafts to decide on, newest first. */
export function listCapturesWithDrafts(context: DbContext): CaptureSummary[] {
  return context.db
    .select({
      id: captures.id,
      collectionId: captures.collectionId,
      title: captures.title,
      url: captures.url,
      createdAt: captures.createdAt,
      draftCount: sql<number>`count(${drafts.id})`,
    })
    .from(captures)
    .innerJoin(drafts, eq(drafts.captureId, captures.id))
    .groupBy(captures.id)
    .orderBy(desc(captures.createdAt), desc(captures.id))
    .all();
}

/** Drafts of a capture, in list order. */
export function listDrafts(context: DbContext, captureId: string): StoredDraft[] {
  return context.db
    .select()
    .from(drafts)
    .where(eq(drafts.captureId, captureId))
    .orderBy(asc(drafts.position), asc(drafts.id))
    .all()
    .map(toDraft);
}

function insertDrafts(
  context: DbContext,
  captureId: string,
  cards: readonly DraftCard[],
  firstPosition: number,
): StoredDraft[] {
  const now = nowText(context.clock);
  return cards.map((card, index) => {
    const draft: StoredDraft = {
      id: context.ids.next('draft'),
      captureId,
      position: firstPosition + index,
      card,
      decision: 'undecided',
      quality: null,
    };
    context.db
      .insert(drafts)
      .values({ ...draft, createdAt: now, updatedAt: now })
      .run();
    return draft;
  });
}

function requireCapture(context: DbContext, captureId: string): StoredCapture {
  const capture = getCapture(context, captureId);
  if (!capture) throw new RecordNotFoundError('captures', captureId);
  return capture;
}

/**
 * Stores drafted cards for a capture. With `replace`, the drafts already there are dropped first
 * (F20: draft again from the same capture).
 */
export function addDrafts(
  context: DbContext,
  captureId: string,
  cards: readonly DraftCard[],
  options: { replace?: boolean } = {},
): StoredDraft[] {
  const parsed = cards.map((card) => draftCardSchema.parse(card));
  return context.db.transaction((tx) => {
    const inner = { ...context, db: tx };
    requireCapture(inner, captureId);
    if (options.replace) tx.delete(drafts).where(eq(drafts.captureId, captureId)).run();
    const existing = listDrafts(inner, captureId);
    const next = existing.reduce((max, draft) => Math.max(max, draft.position + 1), 0);
    return insertDrafts(inner, captureId, parsed, next);
  });
}

function requireDraft(context: DbContext, draftId: string): DraftRow {
  const row = context.db.select().from(drafts).where(eq(drafts.id, draftId)).get();
  if (!row) throw new RecordNotFoundError('drafts', draftId);
  return row;
}

export function setDraftDecision(
  context: DbContext,
  draftId: string,
  decision: DraftDecision,
): StoredDraft {
  const row = requireDraft(context, draftId);
  const updatedAt = nextUpdatedAt(context.clock, row.updatedAt);
  context.db.update(drafts).set({ decision, updatedAt }).where(eq(drafts.id, draftId)).run();
  return toDraft({ ...row, decision, updatedAt });
}

/** Replaces the content of a draft (F11: edit before keeping). */
export function updateDraft(context: DbContext, draftId: string, card: DraftCard): StoredDraft {
  const row = requireDraft(context, draftId);
  const parsed = draftCardSchema.parse(card);
  const updatedAt = nextUpdatedAt(context.clock, row.updatedAt);
  // An edited draft is not the one that was judged.
  context.db
    .update(drafts)
    .set({ card: parsed, quality: null, updatedAt })
    .where(eq(drafts.id, draftId))
    .run();
  return toDraft({ ...row, card: parsed, quality: null, updatedAt });
}

/** Records what the quality check said about a draft. */
export function setDraftQuality(
  context: DbContext,
  draftId: string,
  quality: DraftQuality,
): StoredDraft {
  const row = requireDraft(context, draftId);
  const parsed = draftQualitySchema.parse(quality);
  const updatedAt = nextUpdatedAt(context.clock, row.updatedAt);
  context.db.update(drafts).set({ quality: parsed, updatedAt }).where(eq(drafts.id, draftId)).run();
  return toDraft({ ...row, quality: parsed, updatedAt });
}

/** Drops a capture and its drafts. Nothing reaches the collection. */
export function deleteCapture(context: DbContext, captureId: string): void {
  context.db.transaction((tx) => {
    tx.delete(drafts).where(eq(drafts.captureId, captureId)).run();
    tx.delete(captures).where(eq(captures.id, captureId)).run();
  });
}

/** The address kept on a card. An address too long for a card loses its query, then is left out. */
function cardUrlFor(url: string | null): string | null {
  if (url === null) return null;
  if (url.length <= LIMITS.maxUrlLength) return url;
  try {
    const parsed = new URL(url);
    const short = `${parsed.origin}${parsed.pathname}`;
    return short.length <= LIMITS.maxUrlLength ? short : null;
  } catch {
    return null;
  }
}

/**
 * Saves the kept drafts of a capture to its collection, in one action (F11). In one transaction:
 * the source is recorded, the kept drafts become cards in list order, and the capture with all
 * its drafts is removed. Each card keeps its source: address, section and excerpt (F12).
 *
 * With `leaveUndecided` (the quick triage of a course run, ADR 034), the drafts nobody decided on
 * stay with the capture, waiting; the capture goes only when none is left.
 */
export function saveKeptDrafts(
  context: DbContext,
  captureId: string,
  options: { leaveUndecided?: boolean } = {},
): Card[] {
  return context.db.transaction((tx) => {
    const inner = { ...context, db: tx };
    const capture = requireCapture(inner, captureId);
    const kept = listDrafts(inner, captureId).filter((draft) => draft.decision === 'keep');
    let saved: Card[] = [];
    if (kept.length > 0) {
      const url = cardUrlFor(capture.url);
      const source = createSource(inner, {
        url,
        title: capture.title.trim().slice(0, LIMITS.maxSectionLength) || 'Untitled',
        readAt: capture.payload.capturedAt,
      });
      const contents: CardContent[] = kept.map(({ card }) => ({
        question: card.question,
        options: card.options,
        correctOptionIds: card.correctOptionIds,
        explanation: card.explanation,
        source: { url, section: card.source.section, excerpt: card.source.excerpt },
        tags: card.tags,
      }));
      saved = createCards(inner, capture.collectionId, contents, { sourceId: source.id });
    }
    if (options.leaveUndecided) {
      tx.delete(drafts)
        .where(and(eq(drafts.captureId, captureId), ne(drafts.decision, 'undecided')))
        .run();
      if (listDrafts(inner, captureId).length > 0) return saved;
    }
    tx.delete(drafts).where(eq(drafts.captureId, captureId)).run();
    tx.delete(captures).where(eq(captures.id, captureId)).run();
    return saved;
  });
}

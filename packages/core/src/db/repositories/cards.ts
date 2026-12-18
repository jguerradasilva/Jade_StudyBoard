import { and, asc, eq, isNull, sql } from 'drizzle-orm';

import { cardContentSchema, cardSchema, type Card, type CardContent } from '../../schema/card';
import { LIMITS, nonBlankString, timestampSchema } from '../../schema/common';
import { sourceSchema } from '../../schema/card';
import { nextUpdatedAt, nowText, type DbContext } from '../database';
import { RecordNotFoundError } from '../errors';
import { cards, collections, sources } from '../schema';

type CardRow = typeof cards.$inferSelect;

function toCard(row: CardRow): Card {
  return {
    id: row.id,
    collectionId: row.collectionId,
    question: row.question,
    options: row.options,
    correctOptionIds: row.correctOptionIds,
    explanation: row.explanation,
    source: { url: row.sourceUrl, section: row.sourceSection, excerpt: row.sourceExcerpt },
    tags: row.tags,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
  };
}

function contentColumns(content: CardContent) {
  return {
    question: content.question,
    options: content.options,
    correctOptionIds: content.correctOptionIds,
    explanation: content.explanation,
    tags: content.tags,
    sourceUrl: content.source.url,
    sourceSection: content.source.section,
    sourceExcerpt: content.source.excerpt,
  };
}

export interface SourceRecord {
  id: string;
  url: string | null;
  title: string;
  readAt: string;
}

/** Records a page (or pasted text) that cards are drafted from. */
export function createSource(
  context: DbContext,
  input: { url: string | null; title: string; readAt?: string },
): SourceRecord {
  const now = nowText(context.clock);
  const source = {
    id: context.ids.next('source'),
    url: sourceSchema.shape.url.parse(input.url),
    title: nonBlankString(LIMITS.maxSectionLength).parse(input.title),
    readAt: timestampSchema.parse(input.readAt ?? now),
  };
  context.db
    .insert(sources)
    .values({ ...source, createdAt: now, updatedAt: now, deletedAt: null })
    .run();
  return source;
}

/**
 * Saves cards to a collection in one transaction (F11: the kept drafts are saved with one action).
 * Either every card is saved or none is.
 */
export function createCards(
  context: DbContext,
  collectionId: string,
  contents: readonly CardContent[],
  options: { sourceId?: string } = {},
): Card[] {
  const parsed = contents.map((content) => cardContentSchema.parse(content));
  return context.db.transaction((tx) => {
    const collection = tx
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.id, collectionId), isNull(collections.deletedAt)))
      .get();
    if (!collection) throw new RecordNotFoundError('collections', collectionId);

    const now = nowText(context.clock);
    return parsed.map((content) => {
      const card = cardSchema.parse({
        id: context.ids.next('card'),
        collectionId,
        ...content,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      tx.insert(cards)
        .values({
          id: card.id,
          collectionId,
          ...contentColumns(content),
          sourceId: options.sourceId ?? null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        })
        .run();
      return card;
    });
  });
}

/** The card, or null when it does not exist or was deleted. */
export function getCard(context: DbContext, id: string): Card | null {
  const row = context.db
    .select()
    .from(cards)
    .where(and(eq(cards.id, id), isNull(cards.deletedAt)))
    .get();
  return row ? toCard(row) : null;
}

/** Cards of a collection that are not deleted, oldest first. */
export function listCards(context: DbContext, collectionId: string): Card[] {
  return context.db
    .select()
    .from(cards)
    .where(and(eq(cards.collectionId, collectionId), isNull(cards.deletedAt)))
    .orderBy(asc(cards.createdAt), asc(cards.id))
    .all()
    .map(toCard);
}

/** How many cards each collection has, deleted cards and deleted collections left out. */
export function countCardsByCollection(context: DbContext): Map<string, number> {
  const rows = context.db
    .select({ collectionId: cards.collectionId, count: sql<number>`count(*)` })
    .from(cards)
    .innerJoin(collections, eq(collections.id, cards.collectionId))
    .where(and(isNull(cards.deletedAt), isNull(collections.deletedAt)))
    .groupBy(cards.collectionId)
    .all();
  return new Map(rows.map((row) => [row.collectionId, row.count]));
}

/** Replaces the content of a saved card (F16). */
export function updateCard(context: DbContext, id: string, content: CardContent): Card {
  const current = getCard(context, id);
  if (!current) throw new RecordNotFoundError('cards', id);
  const parsed = cardContentSchema.parse(content);
  const updatedAt = nextUpdatedAt(context.clock, current.updatedAt);
  context.db
    .update(cards)
    .set({ ...contentColumns(parsed), updatedAt })
    .where(eq(cards.id, id))
    .run();
  return { ...current, ...parsed, updatedAt };
}

/** Deletes a saved card (F16) by setting `deletedAt`. Its review logs stay. */
export function deleteCard(context: DbContext, id: string): void {
  const current = getCard(context, id);
  if (!current) throw new RecordNotFoundError('cards', id);
  const stamp = nextUpdatedAt(context.clock, current.updatedAt);
  context.db
    .update(cards)
    .set({ deletedAt: stamp, updatedAt: stamp })
    .where(eq(cards.id, id))
    .run();
}

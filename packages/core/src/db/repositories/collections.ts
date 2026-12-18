import { and, asc, eq, isNull } from 'drizzle-orm';

import { collectionSchema, type Collection } from '../../schema/collection';
import { LIMITS, nonBlankString } from '../../schema/common';
import {
  DEFAULT_GENERATION_PROFILE,
  generationProfileSchema,
  type GenerationProfile,
} from '../../schema/profile';
import { nextUpdatedAt, nowText, type DbContext } from '../database';
import { RecordNotFoundError } from '../errors';
import { cards, collections } from '../schema';

const nameSchema = nonBlankString(LIMITS.maxCollectionNameLength);

function requireCollection(context: DbContext, id: string): Collection {
  const row = getCollection(context, id);
  if (!row) throw new RecordNotFoundError('collections', id);
  return row;
}

/** Creates a collection (F2). A new collection starts with the default generation profile. */
export function createCollection(
  context: DbContext,
  input: { name: string; generationProfile?: GenerationProfile },
): Collection {
  const now = nowText(context.clock);
  const collection = collectionSchema.parse({
    id: context.ids.next('collection'),
    name: input.name,
    generationProfile: input.generationProfile ?? DEFAULT_GENERATION_PROFILE,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  context.db.insert(collections).values(collection).run();
  return collection;
}

/** The collection, or null when it does not exist or was deleted. */
export function getCollection(context: DbContext, id: string): Collection | null {
  return (
    context.db
      .select()
      .from(collections)
      .where(and(eq(collections.id, id), isNull(collections.deletedAt)))
      .get() ?? null
  );
}

/** Collections that are not deleted, by name. */
export function listCollections(context: DbContext): Collection[] {
  return context.db
    .select()
    .from(collections)
    .where(isNull(collections.deletedAt))
    .orderBy(asc(collections.name), asc(collections.id))
    .all();
}

export function renameCollection(context: DbContext, id: string, name: string): Collection {
  const current = requireCollection(context, id);
  const next = {
    ...current,
    name: nameSchema.parse(name),
    updatedAt: nextUpdatedAt(context.clock, current.updatedAt),
  };
  context.db
    .update(collections)
    .set({ name: next.name, updatedAt: next.updatedAt })
    .where(eq(collections.id, id))
    .run();
  return next;
}

/** Replaces the generation profile of a collection (F3). */
export function updateGenerationProfile(
  context: DbContext,
  id: string,
  profile: GenerationProfile,
): Collection {
  const current = requireCollection(context, id);
  const next = {
    ...current,
    generationProfile: generationProfileSchema.parse(profile),
    updatedAt: nextUpdatedAt(context.clock, current.updatedAt),
  };
  context.db
    .update(collections)
    .set({ generationProfile: next.generationProfile, updatedAt: next.updatedAt })
    .where(eq(collections.id, id))
    .run();
  return next;
}

/**
 * Deletes a collection and its cards (F2). Nothing is removed from the database: each record
 * gets `deletedAt`, so the deletion reaches the other device through the sync file.
 */
export function deleteCollection(context: DbContext, id: string): void {
  const current = requireCollection(context, id);
  context.db.transaction((tx) => {
    const stamp = nextUpdatedAt(context.clock, current.updatedAt);
    tx.update(collections)
      .set({ deletedAt: stamp, updatedAt: stamp })
      .where(eq(collections.id, id))
      .run();
    const live = tx
      .select({ id: cards.id, updatedAt: cards.updatedAt })
      .from(cards)
      .where(and(eq(cards.collectionId, id), isNull(cards.deletedAt)))
      .all();
    for (const card of live) {
      const cardStamp = nextUpdatedAt(context.clock, card.updatedAt);
      tx.update(cards)
        .set({ deletedAt: cardStamp, updatedAt: cardStamp })
        .where(eq(cards.id, card.id))
        .run();
    }
  });
}

// What the navigation of both apps shows at all times: the collections with their numbers, how
// many cards are waiting for review today and how many drafts are waiting for a decision.
import type { DbContext } from '../db/database';
import { countCardsByCollection } from '../db/repositories/cards';
import { listCollections } from '../db/repositories/collections';
import { listCapturesWithDrafts } from '../db/repositories/drafts';
import { countDueByCollection } from '../scheduling/reviews';

export interface WorkspaceCollection {
  id: string;
  name: string;
  /** Saved cards, deleted ones left out. */
  cardCount: number;
  /** Reviewed cards due today, including cards in (re)learning steps. */
  dueCount: number;
  /** Cards never reviewed. */
  newCount: number;
}

export interface WorkspaceSummary {
  /** By name. */
  collections: WorkspaceCollection[];
  /** Cards to study today in all collections: due and new. */
  reviewCount: number;
  /** Drafts not yet saved or discarded, in all captures. */
  draftCount: number;
}

/** `dayEnd` is the end of the local day of the device (see `endOfLocalDay`). */
export function getWorkspaceSummary(context: DbContext, input: { dayEnd: Date }): WorkspaceSummary {
  const cardCounts = countCardsByCollection(context);
  const due = new Map(
    countDueByCollection(context, input).map((entry) => [entry.collectionId, entry]),
  );
  const collections = listCollections(context).map((collection) => ({
    id: collection.id,
    name: collection.name,
    cardCount: cardCounts.get(collection.id) ?? 0,
    dueCount: due.get(collection.id)?.due ?? 0,
    newCount: due.get(collection.id)?.new ?? 0,
  }));
  return {
    collections,
    reviewCount: collections.reduce((sum, entry) => sum + entry.dueCount + entry.newCount, 0),
    draftCount: listCapturesWithDrafts(context).reduce((sum, entry) => sum + entry.draftCount, 0),
  };
}

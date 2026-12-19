// Readiness and coverage by exam domain (MVP 3). A card belongs to the first domain of the
// collection's profile, in the profile's order, that one of its tags names (ADR 015, ADR 018). Readiness is
// the mean chance of recalling the cards of a domain today: a card never reviewed counts as 0, so
// a domain with few studied cards is not shown as ready. Both apps show these numbers.
import { and, eq, isNull } from 'drizzle-orm';

import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { getCollection } from '../db/repositories/collections';
import { cards, cardState } from '../db/schema';
import { loadSchedulingParams } from '../scheduling/reviews';
import { recallNow } from '../scheduling/retrievability';

export interface DomainReadiness {
  /** The domain as written in the profile. */
  name: string;
  cards: number;
  /** Cards reviewed at least once. */
  studied: number;
  /** Mean recall probability of all the domain's cards now, from 0 to 1; null with no cards. */
  readiness: number | null;
}

export interface CollectionReadiness {
  /** In the order of the profile. Empty when the profile lists no exam domains. */
  domains: DomainReadiness[];
  /** Cards whose tags name no domain of the profile. */
  outsideDomains: number;
  /** Domains with at least one card, out of all of them. */
  coverage: { covered: number; total: number };
  /** Mean recall probability of all the cards in the domains; null when they have none. */
  overall: number | null;
}

/**
 * Finds the exam domain of a card among the domains of a profile: the first one, in the order of
 * the profile, that one of the card's tags names (ADR 015, ADR 018). Gives its position, or
 * undefined when no tag names a domain.
 */
export function createDomainFinder(
  names: readonly string[],
): (tags: readonly string[]) => number | undefined {
  const byKey = new Map(names.map((name, index) => [name.trim().toLowerCase(), index]));
  return (tags) => {
    const indexes = tags
      .map((tag) => byKey.get(tag.trim().toLowerCase()))
      .filter((found) => found !== undefined);
    return indexes.length === 0 ? undefined : Math.min(...indexes);
  };
}

/** Readiness of one collection by the exam domains of its generation profile. */
export function getCollectionReadiness(
  context: DbContext,
  collectionId: string,
): CollectionReadiness {
  const collection = getCollection(context, collectionId);
  if (!collection) throw new RecordNotFoundError('collections', collectionId);
  const names = collection.generationProfile.examDomains ?? [];
  const domainOf = createDomainFinder(names);

  const rows = context.db
    .select({
      tags: cards.tags,
      stability: cardState.stability,
      lastReview: cardState.lastReview,
    })
    .from(cards)
    .leftJoin(cardState, eq(cardState.cardId, cards.id))
    .where(and(eq(cards.collectionId, collectionId), isNull(cards.deletedAt)))
    .all();

  const params = loadSchedulingParams(context);
  const now = context.clock.now();
  const sums = names.map(() => ({ cards: 0, studied: 0, recall: 0 }));
  let outsideDomains = 0;
  for (const row of rows) {
    const index = domainOf(row.tags);
    const sum = index === undefined ? undefined : sums[index];
    if (!sum) {
      outsideDomains += 1;
      continue;
    }
    sum.cards += 1;
    if (row.lastReview !== null && row.stability !== null) {
      sum.studied += 1;
      sum.recall += recallNow(
        { stability: row.stability, lastReview: row.lastReview },
        now,
        params,
      );
    }
  }

  const domains = names.map((name, index) => {
    const sum = sums[index] ?? { cards: 0, studied: 0, recall: 0 };
    return {
      name,
      cards: sum.cards,
      studied: sum.studied,
      readiness: sum.cards === 0 ? null : sum.recall / sum.cards,
    };
  });
  const inDomains = sums.reduce((total, sum) => total + sum.cards, 0);
  const recall = sums.reduce((total, sum) => total + sum.recall, 0);
  return {
    domains,
    outsideDomains,
    coverage: {
      covered: domains.filter((domain) => domain.cards > 0).length,
      total: domains.length,
    },
    overall: inDomains === 0 ? null : recall / inDomains,
  };
}

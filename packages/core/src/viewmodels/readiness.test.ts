import { describe, expect, it } from 'vitest';

import { createCards, deleteCard } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { rateCard } from '../scheduling/reviews';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import { getCollectionReadiness } from './readiness';

const DAY = 24 * 3_600_000;

function deck(domains: string[] | undefined, tagLists: string[][]) {
  const test = createTestDatabase();
  const collection = createCollection(test.context, {
    name: 'Exam',
    generationProfile: {
      ...DEFAULT_GENERATION_PROFILE,
      ...(domains === undefined ? {} : { examDomains: domains }),
    },
  });
  const made = createCards(
    test.context,
    collection.id,
    tagLists.map((tags, index) => ({
      question: `Question ${String(index + 1)}?`,
      options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Because.',
      source: { url: null, section: '', excerpt: '' },
      tags,
    })),
  );
  return { ...test, collection, made };
}

describe('readiness by exam domain', () => {
  it('has no domains when the profile lists none', () => {
    const { context, collection } = deck(undefined, [['caching']]);
    expect(getCollectionReadiness(context, collection.id)).toEqual({
      domains: [],
      outsideDomains: 1,
      coverage: { covered: 0, total: 0 },
      overall: null,
    });
  });

  it('puts each card in the first profile domain its tags name, whatever the case', () => {
    const { context, collection, made } = deck(
      ['Agentic Architecture', 'Prompt Engineering', 'Context Management'],
      [
        ['agentic architecture', 'tools'],
        ['tools', 'prompt engineering'],
        // Two domains: the one listed first in the profile counts, whatever the tag order.
        ['Prompt Engineering', 'Agentic Architecture'],
        ['something else'],
        ['agentic architecture'],
      ],
    );
    const deleted = made[4];
    if (!deleted) throw new Error('five cards');
    deleteCard(context, deleted.id);

    const readiness = getCollectionReadiness(context, collection.id);
    expect(readiness.domains.map(({ name, cards, studied }) => ({ name, cards, studied }))).toEqual(
      [
        { name: 'Agentic Architecture', cards: 2, studied: 0 },
        { name: 'Prompt Engineering', cards: 1, studied: 0 },
        { name: 'Context Management', cards: 0, studied: 0 },
      ],
    );
    expect(readiness.outsideDomains).toBe(1);
    expect(readiness.coverage).toEqual({ covered: 2, total: 3 });
    // Nothing was studied: nothing is ready, and an empty domain has no readiness at all.
    expect(readiness.domains.map((domain) => domain.readiness)).toEqual([0, 0, null]);
    expect(readiness.overall).toBe(0);
  });

  it('is the mean chance of recall now, and falls as time passes', () => {
    const { context, clock, collection, made } = deck(['Caching'], [['caching'], ['caching']]);
    const [first] = made;
    if (!first) throw new Error('two cards');
    rateCard(context, { cardId: first.id, rating: 'Easy', deviceId });

    const fresh = getCollectionReadiness(context, collection.id).domains[0];
    expect(fresh?.studied).toBe(1);
    // One card at 100% and one never reviewed.
    expect(fresh?.readiness).toBeCloseTo(0.5, 5);

    clock.advance(60 * DAY);
    const later = getCollectionReadiness(context, collection.id);
    expect(later.domains[0]?.readiness).toBeLessThan(0.5);
    expect(later.domains[0]?.readiness).toBeGreaterThan(0);
    expect(later.overall).toBe(later.domains[0]?.readiness);
  });
});

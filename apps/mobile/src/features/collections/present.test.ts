import { DEFAULT_GENERATION_PROFILE, type CollectionCard } from '@jade/core';
import { describe, expect, it } from 'vitest';

import { cardLine, exportedText, profileSummary } from './present';

function entry(changes: Partial<CollectionCard>, section = 'Caching'): CollectionCard {
  return {
    card: {
      id: 'card_1',
      collectionId: 'col_1',
      question: 'What is cached?',
      options: [
        { id: 'a', text: 'Tools' },
        { id: 'b', text: 'Nothing' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Tools come first.',
      source: { url: null, section, excerpt: 'Tools.' },
      tags: [],
      media: { question: null, explanation: null },
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T10:00:00.000Z',
      deletedAt: null,
    },
    state: 'Review',
    due: '2026-12-22T10:00:00.000Z',
    dueToday: false,
    nextReview: 'In 3 days',
    sourceKey: '',
    sourceChanged: null,
    ...changes,
  };
}

describe('collection words', () => {
  it('sums up a profile in one line', () => {
    expect(
      profileSummary({
        ...DEFAULT_GENERATION_PROFILE,
        questionLanguage: 'pt-BR',
        difficulty: 'exam',
      }),
    ).toMatch(/^Exam difficulty · Portuguese \(Brazil\) · \d options · \w+ questions$/);
    expect(profileSummary({ ...DEFAULT_GENERATION_PROFILE, questionLanguage: 'nl' })).toContain(
      ' · nl · ',
    );
  });

  it('says when a card comes back and from which section', () => {
    expect(cardLine(entry({}))).toBe('In 3 days · Caching');
    expect(cardLine(entry({ state: 'New', nextReview: 'Today' }, ' '))).toBe('New');
  });

  it('counts what an export carried', () => {
    expect(exportedText(1, null)).toBe('Exported 1 card.');
    expect(exportedText(3, 7)).toBe('Exported 3 cards and 7 reviews.');
  });
});

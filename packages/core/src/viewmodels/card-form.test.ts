import { describe, expect, it } from 'vitest';

import { addOption, contentOf, formOf, freeOptionId, markCorrect, removeOption } from './card-form';
import type { CollectionCard } from './collection-cards';

function entry(tags: string[]): CollectionCard {
  return {
    card: {
      id: 'card_1',
      collectionId: 'col_1',
      question: 'Which city is the capital?',
      options: [
        { id: 'a', text: 'Washington' },
        { id: 'b', text: 'New York' },
      ],
      correctOptionIds: ['a'],
      explanation: 'It is the seat of the government.',
      source: { url: 'https://course.example/lesson-1', section: 'Capitals', excerpt: 'The seat.' },
      tags,
      media: { question: null, explanation: null },
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T10:00:00.000Z',
      deletedAt: null,
    },
    state: 'New',
    due: null,
    dueToday: true,
    nextReview: 'Today',
    sourceKey: 'https://course.example/lesson-1',
    sourceChanged: null,
  };
}

describe('card form', () => {
  it('gives back the content it was made from', () => {
    const stored = entry(['geography', 'capitals']);
    expect(contentOf(formOf(stored), stored.card.tags)).toEqual({
      question: stored.card.question,
      options: stored.card.options,
      correctOptionIds: ['a'],
      explanation: stored.card.explanation,
      source: { section: 'Capitals', excerpt: 'The seat.' },
      tags: ['geography', 'capitals'],
    });
  });

  it('keeps a stored tag that contains a comma when the tags were not edited', () => {
    const stored = entry(['Washington, D.C.', 'capitals']);
    const form = { ...formOf(stored), question: 'Which city is the capital of the country?' };
    expect(contentOf(form, stored.card.tags).tags).toEqual(['Washington, D.C.', 'capitals']);
  });

  it('reads edited tags as a list separated by commas, without blanks or repeats', () => {
    const stored = entry(['capitals']);
    const form = { ...formOf(stored), tags: ' capitals, geography ,, capitals,usa ' };
    expect(contentOf(form, stored.card.tags).tags).toEqual(['capitals', 'geography', 'usa']);
  });
});

describe('option edits', () => {
  it('gives a new option the first free letter', () => {
    expect(freeOptionId([{ id: 'a' }, { id: 'c' }])).toBe('b');
    const form = addOption(formOf(entry([])));
    expect(form.options.map((option) => option.id)).toEqual(['a', 'b', 'c']);
  });

  it('moves the mark on a card with one answer and toggles it on a card with several', () => {
    const form = formOf(entry([]));
    expect(markCorrect(form, 'b', true, false).correctOptionIds).toEqual(['b']);
    expect(markCorrect(form, 'a', false, false).correctOptionIds).toEqual(['a']);
    expect(markCorrect(form, 'b', true, true).correctOptionIds).toEqual(['a', 'b']);
    expect(markCorrect(form, 'a', false, true).correctOptionIds).toEqual([]);
  });

  it('takes the mark away with the option', () => {
    const form = removeOption(formOf(entry([])), 'a');
    expect(form.options.map((option) => option.id)).toEqual(['b']);
    expect(form.correctOptionIds).toEqual([]);
  });
});

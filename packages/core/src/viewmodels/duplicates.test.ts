import { describe, expect, it } from 'vitest';

import { cardWords, indexCards, similarity } from './duplicates';

const card = (id: string, question: string, answer: string) => ({
  id,
  question,
  options: [
    { id: 'a', text: answer },
    { id: 'b', text: 'Something else entirely' },
  ],
  correctOptionIds: ['a'],
});

describe('near-duplicate cards', () => {
  it('ignores case, accents, punctuation and common words', () => {
    expect([...cardWords(card('x', 'What is the TTL of a cache entry?', 'Five minutes'))]).toEqual([
      'ttl',
      'cache',
      'entry',
      'five',
      'minutes',
    ]);
    expect(similarity(new Set(['a']), new Set())).toBe(0);
  });

  it('finds a card that asks the same thing in other words, and not an unrelated one', () => {
    const index = indexCards([
      card('card_1', 'How long does a cache entry live by default?', 'Five minutes'),
      card('card_2', 'Which block is rendered first in a prompt?', 'Tools'),
    ]);
    expect(
      index.closest(card('new', 'By default, how long does a cache entry live?', 'Five minutes')),
    ).toMatchObject({
      cardId: 'card_1',
    });
    expect(
      index.closest(card('new', 'What does the batch API cost?', 'Half the price')),
    ).toBeNull();
    expect(
      index.closest(
        card('card_1', 'How long does a cache entry live by default?', 'Five minutes'),
        'card_1',
      ),
    ).toBeNull();
  });
});

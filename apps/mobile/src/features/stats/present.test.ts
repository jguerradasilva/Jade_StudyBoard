import { describe, expect, it } from 'vitest';

import { barHeights, cardsText, percent, reviewsText, shortDate } from './present';

describe('stats words', () => {
  it('formats rates, days and counts', () => {
    expect(percent(null)).toBe('—');
    expect(percent(0.876)).toBe('88%');
    expect(shortDate('2026-12-19')).toBe('Dec 19');
    expect(shortDate('nonsense')).toBe('nonsense');
    expect(reviewsText(1)).toBe('1 review');
    expect(reviewsText(0)).toBe('0 reviews');
    expect(cardsText({ total: 3, new: 1, learning: 1, review: 1 })).toBe(
      '3 cards: 1 new, 1 learning, 1 in review.',
    );
  });

  it('scales bars to the busiest day, with an empty month left flat', () => {
    const day = (reviews: number) => ({ date: '2026-12-19', reviews });
    expect(barHeights([day(0), day(2), day(4)])).toEqual([0, 0.5, 1]);
    expect(barHeights([day(0), day(0)])).toEqual([0, 0]);
  });
});

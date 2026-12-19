import { describe, expect, it } from 'vitest';

import {
  barHeights,
  cardsText,
  domainCardsText,
  percent,
  readinessText,
  reviewsText,
  shortDate,
} from './present';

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

describe('readiness words', () => {
  it('sums up the domains and each domain', () => {
    expect(
      readinessText({
        domains: [],
        outsideDomains: 1,
        coverage: { covered: 2, total: 3 },
        overall: 0.424,
      }),
    ).toBe('Ready: 42% · 2 of 3 domains have cards · 1 card in no domain');
    expect(
      readinessText({
        domains: [],
        outsideDomains: 0,
        coverage: { covered: 0, total: 2 },
        overall: null,
      }),
    ).toBe('Ready: — · 0 of 2 domains have cards');
    expect(domainCardsText({ name: 'Tools', cards: 1, studied: 0, readiness: 0 })).toBe(
      '1 card, 0 studied',
    );
  });
});

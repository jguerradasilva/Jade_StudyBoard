import { describe, expect, it } from 'vitest';

import { createCards } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { rateCard } from '../scheduling/reviews';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import { getStudyStats, STATS_DAYS } from './stats';

const SAO_PAULO = 180;
const HOUR = 3_600_000;

function deck(count: number) {
  const test = createTestDatabase();
  const collection = createCollection(test.context, {
    name: 'Caching',
    generationProfile: DEFAULT_GENERATION_PROFILE,
  });
  const made = createCards(
    test.context,
    collection.id,
    Array.from({ length: count }, (_, index) => ({
      question: `Question ${String(index + 1)}?`,
      options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Because.',
      source: { url: null, section: '', excerpt: '' },
      tags: [],
    })),
  );
  return { ...test, collection, made };
}

describe('study statistics', () => {
  it('counts an empty collection', () => {
    const { context, collection } = deck(0);
    const stats = getStudyStats(context, {
      collectionId: collection.id,
      timezoneOffsetMinutes: SAO_PAULO,
    });
    expect(stats).toMatchObject({
      cards: { total: 0, new: 0, learning: 0, review: 0 },
      dueToday: 0,
      reviewsToday: 0,
      streakDays: 0,
      retention: { remembered: 0, reviewed: 0, rate: null },
    });
    expect(stats.activity).toHaveLength(STATS_DAYS);
    expect(stats.activity.at(-1)?.date).toBe('2026-12-18');
  });

  it('follows reviews over days: activity, streak, stages and retention', () => {
    const { context, clock, collection, made } = deck(3);
    const [first, second] = made;
    if (!first || !second) throw new Error('two cards');
    rateCard(context, { cardId: first.id, rating: 'Good', deviceId });
    clock.advance(24 * HOUR);
    rateCard(context, { cardId: first.id, rating: 'Again', deviceId });
    rateCard(context, { cardId: second.id, rating: 'Easy', deviceId });
    clock.advance(24 * HOUR);
    rateCard(context, { cardId: first.id, rating: 'Good', deviceId });

    const stats = getStudyStats(context, {
      collectionId: collection.id,
      timezoneOffsetMinutes: SAO_PAULO,
    });
    expect(stats.reviewsToday).toBe(1);
    expect(stats.streakDays).toBe(3);
    expect(stats.activity.slice(-3)).toEqual([
      { date: '2026-12-18', reviews: 1 },
      { date: '2026-12-19', reviews: 2 },
      { date: '2026-12-20', reviews: 1 },
    ]);
    expect(stats.cards.total).toBe(3);
    expect(stats.cards.new).toBe(1);
    expect(stats.retention).toEqual({ remembered: 1, reviewed: 2, rate: 0.5 });

    // A day without reviews yet keeps yesterday's streak; a missed day ends it.
    clock.advance(24 * HOUR);
    expect(
      getStudyStats(context, { collectionId: null, timezoneOffsetMinutes: SAO_PAULO }).streakDays,
    ).toBe(3);
    clock.advance(24 * HOUR);
    expect(
      getStudyStats(context, { collectionId: null, timezoneOffsetMinutes: SAO_PAULO }).streakDays,
    ).toBe(0);
  });

  it('counts the same local days for retention as the chart, across a change of clock time', () => {
    const zone = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const { context, clock, collection, made } = deck(1);
      const card = made[0];
      if (!card) throw new Error('one card');
      // 2026-10-17 00:30 in New York (summer time): a first review, then a repeat.
      clock.advance(Date.parse('2026-10-17T04:30:00Z') - clock.now().getTime());
      rateCard(context, { cardId: card.id, rating: 'Good', deviceId });
      clock.advance(60_000);
      rateCard(context, { cardId: card.id, rating: 'Good', deviceId });
      // 2026-11-15, winter time: October 17 is the first day of the chart.
      clock.advance(Date.parse('2026-11-15T17:00:00Z') - clock.now().getTime());
      const stats = getStudyStats(context, { collectionId: collection.id });
      expect(stats.activity[0]).toEqual({ date: '2026-10-17', reviews: 2 });
      expect(stats.retention).toEqual({ remembered: 1, reviewed: 1, rate: 1 });
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});

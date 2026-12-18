import { describe, expect, it } from 'vitest';

import { RecordNotFoundError } from '../db/errors';
import { createCards, deleteCard } from '../db/repositories/cards';
import { createCollection, deleteCollection } from '../db/repositories/collections';
import { addMissingReviewLogs, listReviewLogs } from '../db/repositories/review-logs';
import { getSetting } from '../db/repositories/settings';
import type { CardContent } from '../schema/card';
import { createTestDatabase } from '../testing/db';
import { makeCard, makeReviewLog, ulid } from '../testing/fixtures';
import { endOfLocalDay } from './day';
import { DEFAULT_SCHEDULING_PARAMS, SCHEDULING_PARAMS_KEY, schedulingParamsSchema } from './params';
import {
  countDueByCollection,
  getCardSchedule,
  listCardSchedules,
  listDueCards,
  loadSchedulingParams,
  previewRatings,
  rateCard,
  rebuildCardStates,
  saveSchedulingParams,
} from './reviews';
import { createScheduler } from './scheduler';

const deviceId = `dev_${ulid(1)}`;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function content(): CardContent {
  const { question, options, correctOptionIds, explanation, source, tags } = makeCard(1);
  return { question, options, correctOptionIds, explanation, source, tags };
}

function setup(cardCount = 1) {
  const test = createTestDatabase();
  const collection = createCollection(test.context, { name: 'Biology' });
  const cards = createCards(
    test.context,
    collection.id,
    Array.from({ length: cardCount }, () => content()),
  );
  const [card] = cards;
  if (!card) throw new Error('card was not created');
  // The test clock starts at 10:00 UTC; the day ends at midnight UTC.
  const dayEnd = () => endOfLocalDay(test.clock.now(), 0);
  return { ...test, collection, cards, card, dayEnd };
}

describe('scheduling parameters in the database', () => {
  it('stores the defaults the first time they are read', () => {
    const { context } = setup();
    expect(getSetting(context, SCHEDULING_PARAMS_KEY, schedulingParamsSchema)).toBeNull();
    expect(loadSchedulingParams(context)).toEqual(DEFAULT_SCHEDULING_PARAMS);
    expect(getSetting(context, SCHEDULING_PARAMS_KEY, schedulingParamsSchema)).toEqual(
      DEFAULT_SCHEDULING_PARAMS,
    );
  });

  it('recomputes every card when the parameters change', () => {
    const { context, clock, card } = setup();
    rateCard(context, { cardId: card.id, rating: 'Good', deviceId });
    clock.advance(10 * MINUTE);
    rateCard(context, { cardId: card.id, rating: 'Good', deviceId });
    clock.advance(3 * DAY);
    const before = rateCard(context, { cardId: card.id, rating: 'Good', deviceId }).schedule;

    saveSchedulingParams(context, { ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 0.8 });
    const after = getCardSchedule(context, card.id);
    expect(loadSchedulingParams(context).desiredRetention).toBe(0.8);
    expect(after?.scheduledDays).toBeGreaterThan(before.scheduledDays);
    expect(after?.stability).toBe(before.stability);
  });

  it('keeps the old parameters when the new ones are refused', () => {
    const { context } = setup();
    expect(() => {
      saveSchedulingParams(context, { ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 2 });
    }).toThrow();
    expect(loadSchedulingParams(context)).toEqual(DEFAULT_SCHEDULING_PARAMS);
  });
});

describe('rateCard', () => {
  it('adds a review log and stores the state derived from the logs', () => {
    const { context, card } = setup();
    expect(getCardSchedule(context, card.id)).toBeNull();

    const { log, schedule } = rateCard(context, { cardId: card.id, rating: 'Good', deviceId });
    expect(log).toMatchObject({
      cardId: card.id,
      rating: 'Good',
      deviceId,
      reviewedAt: '2026-12-18T10:00:00.000Z',
    });
    expect(schedule).toMatchObject({
      state: 'Learning',
      due: '2026-12-18T10:10:00.000Z',
      reps: 1,
      lastReview: '2026-12-18T10:00:00.000Z',
    });
    expect(getCardSchedule(context, card.id)).toEqual(schedule);
    expect(listReviewLogs(context, card.id)).toEqual([log]);
  });

  it('always equals a replay of the logs', () => {
    const { context, clock, card } = setup();
    const scheduler = createScheduler(DEFAULT_SCHEDULING_PARAMS);
    const steps = [
      ['Good', 0],
      ['Hard', 10 * MINUTE],
      ['Good', 10 * MINUTE],
      ['Good', 2 * DAY],
      ['Again', 9 * DAY],
      ['Good', 10 * MINUTE],
      ['Easy', 3 * DAY],
    ] as const;
    for (const [rating, wait] of steps) {
      clock.advance(wait);
      const { schedule } = rateCard(context, { cardId: card.id, rating, deviceId });
      expect(schedule).toEqual(scheduler.replay(listReviewLogs(context, card.id)));
    }
    expect(getCardSchedule(context, card.id)).toMatchObject({ reps: 7, lapses: 1 });
  });

  it('does what the preview showed when an earlier log is ahead of the clock', () => {
    const { context, clock, card } = setup();
    // A review synced from a device whose clock is one day ahead.
    addMissingReviewLogs(context, [
      {
        ...makeReviewLog(50, 1),
        cardId: card.id,
        rating: 'Good',
        reviewedAt: '2026-12-19T10:00:00.000Z',
      },
    ]);
    rebuildCardStates(context);
    clock.advance(MINUTE);

    const previews = previewRatings(context, card.id);
    const { log, schedule } = rateCard(context, { cardId: card.id, rating: 'Easy', deviceId });
    expect(log.reviewedAt).toBe('2026-12-19T10:00:00.001Z');
    expect(listReviewLogs(context, card.id).at(-1)).toEqual(log);
    expect(schedule).toMatchObject({ due: previews[3]?.due, state: previews[3]?.state, reps: 2 });
  });

  it('refuses a card that is deleted or unknown, and adds no log', () => {
    const { context, card } = setup();
    deleteCard(context, card.id);
    expect(() => rateCard(context, { cardId: card.id, rating: 'Good', deviceId })).toThrow(
      RecordNotFoundError,
    );
    expect(() =>
      rateCard(context, { cardId: `card_${ulid(99)}`, rating: 'Good', deviceId }),
    ).toThrow(RecordNotFoundError);
    expect(listReviewLogs(context, card.id)).toEqual([]);
  });
});

describe('rebuildCardStates', () => {
  it('gives the same state when the same logs were added in another order', () => {
    const first = setup();
    const steps = [
      ['Good', 0],
      ['Good', 10 * MINUTE],
      ['Again', 4 * DAY],
      ['Good', 10 * MINUTE],
    ] as const;
    for (const [rating, wait] of steps) {
      first.clock.advance(wait);
      rateCard(first.context, { cardId: first.card.id, rating, deviceId });
    }
    const logs = listReviewLogs(first.context, first.card.id);

    // The test ids repeat between databases, so the second database has the same card id.
    const second = setup();
    expect(second.card.id).toBe(first.card.id);
    addMissingReviewLogs(second.context, [...logs].reverse());
    expect(getCardSchedule(second.context, second.card.id)).toBeNull();
    expect(rebuildCardStates(second.context)).toBe(1);
    expect(getCardSchedule(second.context, second.card.id)).toEqual(
      getCardSchedule(first.context, first.card.id),
    );
  });

  it('recomputes only the cards it is given', () => {
    const { context, cards } = setup(2);
    const [one, two] = cards;
    if (!one || !two) throw new Error('cards were not created');
    rateCard(context, { cardId: one.id, rating: 'Good', deviceId });
    expect(rebuildCardStates(context, [two.id])).toBe(1);
    expect(getCardSchedule(context, two.id)).toBeNull();
    expect(listCardSchedules(context, [one.id, two.id]).size).toBe(1);
  });
});

describe('previewRatings', () => {
  it('shows what each rating would do now', () => {
    const { context, card } = setup();
    expect(previewRatings(context, card.id).map((preview) => preview.due)).toEqual([
      '2026-12-18T10:01:00.000Z',
      '2026-12-18T10:05:30.000Z',
      '2026-12-18T10:10:00.000Z',
      '2026-12-26T10:00:00.000Z',
    ]);
    const good = previewRatings(context, card.id)[2];
    const { schedule } = rateCard(context, { cardId: card.id, rating: 'Good', deviceId });
    expect(schedule.due).toBe(good?.due);
  });
});

describe('the cards of the day', () => {
  it('lists new cards, then drops what is due on another day', () => {
    const { context, clock, cards, collection, dayEnd } = setup(3);
    const [one, two, three] = cards;
    if (!one || !two || !three) throw new Error('cards were not created');
    expect(listDueCards(context, { collectionId: collection.id, dayEnd: dayEnd() })).toEqual(
      [one, two, three].map((card) => ({
        cardId: card.id,
        collectionId: collection.id,
        state: 'New',
        due: null,
        ready: true,
      })),
    );

    // Easy on a new card: due in 8 days.
    rateCard(context, { cardId: one.id, rating: 'Easy', deviceId });
    expect(listDueCards(context, { dayEnd: dayEnd() }).map((card) => card.cardId)).toEqual([
      two.id,
      three.id,
    ]);
    expect(countDueByCollection(context, { dayEnd: dayEnd() })).toEqual([
      { collectionId: collection.id, due: 0, new: 2 },
    ]);

    // Eight days later, in the morning: the card is due at 10:00 and already part of the day.
    clock.set('2026-12-26T06:00:00.000Z');
    expect(listDueCards(context, { dayEnd: dayEnd() })[0]).toMatchObject({
      cardId: one.id,
      state: 'Review',
      ready: true,
    });
    expect(countDueByCollection(context, { dayEnd: dayEnd() })).toEqual([
      { collectionId: collection.id, due: 1, new: 2 },
    ]);
  });

  it('puts a learning card last while its step runs, and first when it is over', () => {
    const { context, clock, cards, dayEnd } = setup(2);
    const [one, two] = cards;
    if (!one || !two) throw new Error('cards were not created');
    rateCard(context, { cardId: one.id, rating: 'Good', deviceId });

    expect(listDueCards(context, { dayEnd: dayEnd() })).toMatchObject([
      { cardId: two.id, state: 'New', ready: true },
      { cardId: one.id, state: 'Learning', ready: false },
    ]);
    clock.advance(10 * MINUTE);
    expect(listDueCards(context, { dayEnd: dayEnd() })).toMatchObject([
      { cardId: one.id, state: 'Learning', ready: true },
      { cardId: two.id, state: 'New', ready: true },
    ]);
  });

  it('leaves out deleted cards and deleted collections', () => {
    const { context, cards, collection, dayEnd } = setup(2);
    const [one] = cards;
    if (!one) throw new Error('cards were not created');
    const other = createCollection(context, { name: 'Chemistry' });
    createCards(context, other.id, [content()]);

    deleteCard(context, one.id);
    expect(listDueCards(context, { collectionId: collection.id, dayEnd: dayEnd() })).toHaveLength(
      1,
    );
    expect(countDueByCollection(context, { dayEnd: dayEnd() })).toEqual(
      [
        { collectionId: collection.id, due: 0, new: 1 },
        { collectionId: other.id, due: 0, new: 1 },
      ].sort((a, b) => (a.collectionId < b.collectionId ? -1 : 1)),
    );

    deleteCollection(context, other.id);
    expect(listDueCards(context, { dayEnd: dayEnd() })).toHaveLength(1);
    expect(countDueByCollection(context, { dayEnd: dayEnd() })).toHaveLength(1);
  });
});

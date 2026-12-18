import { FSRS6_DEFAULT_WEIGHTS } from 'ts-fsrs/models/fsrs-6';
import { describe, expect, it } from 'vitest';

import { ulid } from '../testing/fixtures';
import { DEFAULT_SCHEDULING_PARAMS } from './params';
import { createScheduler, reviewTimeFor, type ReplayLog } from './scheduler';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.parse('2026-01-01T10:00:00.000Z');

function log(number: number, rating: ReplayLog['rating'], offsetMs: number): ReplayLog {
  return {
    id: `rev_${ulid(number)}`,
    rating,
    reviewedAt: new Date(START + offsetMs).toISOString(),
  };
}

const history: ReplayLog[] = [
  log(1, 'Good', 0),
  log(2, 'Good', 10 * MINUTE),
  log(3, 'Good', 3 * DAY + 10 * MINUTE),
  log(4, 'Again', 13 * DAY + 10 * MINUTE),
  log(5, 'Good', 13 * DAY + 20 * MINUTE),
];

describe('scheduling parameters', () => {
  it('keeps its own copy of the FSRS-6 default weights', () => {
    // If this fails after an upgrade of ts-fsrs, the library changed its defaults. Keep the
    // weights in params.ts as they are unless the schedules are meant to change (ADR 005).
    expect(DEFAULT_SCHEDULING_PARAMS.weights).toEqual(FSRS6_DEFAULT_WEIGHTS);
  });

  it('refuses parameters outside the allowed ranges', () => {
    expect(() => createScheduler({ ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 1 })).toThrow();
    expect(() => createScheduler({ ...DEFAULT_SCHEDULING_PARAMS, weights: [1, 2, 3] })).toThrow();
    expect(() =>
      createScheduler({ ...DEFAULT_SCHEDULING_PARAMS, learningSteps: ['soon'] }),
    ).toThrow();
  });
});

describe('replay', () => {
  const scheduler = createScheduler(DEFAULT_SCHEDULING_PARAMS);

  it('gives no schedule for a card without logs', () => {
    expect(scheduler.replay([])).toBeNull();
  });

  it('walks a card through learning, review and a lapse', () => {
    expect(scheduler.replay(history.slice(0, 1))).toMatchObject({
      state: 'Learning',
      due: '2026-01-01T10:10:00.000Z',
      reps: 1,
      scheduledDays: 0,
    });
    // Pinned numbers: a change here means every schedule changes for every user.
    expect(scheduler.replay(history.slice(0, 3))).toEqual({
      due: '2026-01-18T10:10:00.000Z',
      stability: 13.8358397,
      difficulty: 2.1043314,
      state: 'Review',
      reps: 3,
      lapses: 0,
      scheduledDays: 14,
      learningStep: 0,
      lastReview: '2026-01-04T10:10:00.000Z',
    });
    expect(scheduler.replay(history.slice(0, 4))).toMatchObject({
      state: 'Relearning',
      due: '2026-01-14T10:20:00.000Z',
      lapses: 1,
    });
    expect(scheduler.replay(history)).toMatchObject({
      state: 'Review',
      due: '2026-01-16T10:20:00.000Z',
      reps: 5,
      lapses: 1,
      scheduledDays: 2,
    });
  });

  it('gives the same state whatever order the logs arrive in', () => {
    const expected = scheduler.replay(history);
    const reversed = [...history].reverse();
    const mixed = [history[2], history[4], history[0], history[3], history[1]].filter(
      (entry) => entry !== undefined,
    );
    expect(scheduler.replay(reversed)).toEqual(expected);
    expect(scheduler.replay(mixed)).toEqual(expected);
  });

  it('orders logs with the same time by id', () => {
    const tied = [log(1, 'Good', 0), log(3, 'Again', DAY), log(2, 'Easy', DAY)];
    const byId = [log(1, 'Good', 0), log(2, 'Easy', DAY), log(3, 'Again', DAY)];
    expect(scheduler.replay(tied)).toEqual(scheduler.replay(byId));
    expect(scheduler.replay(tied)).toMatchObject({ state: 'Relearning' });
  });

  it('orders by time, not by the text of the timestamp', () => {
    // As text, "…10:00:00Z" sorts after "…10:00:00.500Z".
    const first = { id: `rev_${ulid(2)}`, rating: 'Good', reviewedAt: '2026-01-01T10:00:00Z' };
    const second = {
      id: `rev_${ulid(1)}`,
      rating: 'Again',
      reviewedAt: '2026-01-01T10:00:00.500Z',
    };
    expect(scheduler.replay([second, first] as ReplayLog[])).toMatchObject({
      lastReview: '2026-01-01T10:00:00.500Z',
      due: '2026-01-01T10:01:00.500Z',
    });
  });

  it('is repeatable: no fuzz', () => {
    const long = Array.from({ length: 12 }, (_, index) => log(index + 1, 'Good', index * 30 * DAY));
    const results = Array.from({ length: 5 }, () => scheduler.replay(long));
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
    expect(results[0]?.scheduledDays).toBeGreaterThan(100);
  });

  it('respects the maximum interval and the desired retention', () => {
    const long = Array.from({ length: 12 }, (_, index) => log(index + 1, 'Easy', index * 60 * DAY));
    const capped = createScheduler({ ...DEFAULT_SCHEDULING_PARAMS, maximumInterval: 30 });
    expect(capped.replay(long)?.scheduledDays).toBe(30);

    const eager = createScheduler({ ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 0.95 });
    const relaxed = createScheduler({ ...DEFAULT_SCHEDULING_PARAMS, desiredRetention: 0.8 });
    const three = history.slice(0, 3);
    expect(eager.replay(three)?.scheduledDays).toBeLessThan(14);
    expect(relaxed.replay(three)?.scheduledDays).toBeGreaterThan(14);
  });
});

describe('preview', () => {
  const scheduler = createScheduler(DEFAULT_SCHEDULING_PARAMS);

  it('shows the four outcomes for a new card', () => {
    expect(scheduler.preview([], new Date(START))).toEqual([
      { rating: 'Again', due: '2026-01-01T10:01:00.000Z', state: 'Learning', scheduledDays: 0 },
      { rating: 'Hard', due: '2026-01-01T10:05:30.000Z', state: 'Learning', scheduledDays: 0 },
      { rating: 'Good', due: '2026-01-01T10:10:00.000Z', state: 'Learning', scheduledDays: 0 },
      { rating: 'Easy', due: '2026-01-09T10:00:00.000Z', state: 'Review', scheduledDays: 8 },
    ]);
  });

  it('agrees with what the rating then does', () => {
    const now = new Date(START + 20 * DAY);
    const three = history.slice(0, 3);
    for (const preview of scheduler.preview(three, now)) {
      const after = scheduler.replay([...three, log(9, preview.rating, 20 * DAY)]);
      expect(after).toMatchObject({
        due: preview.due,
        state: preview.state,
        scheduledDays: preview.scheduledDays,
      });
    }
  });

  it('rates right after the last review when a clock was ahead', () => {
    const one = history.slice(0, 1);
    const early = new Date(START - DAY);
    expect(reviewTimeFor(one, early).toISOString()).toBe('2026-01-01T10:00:00.001Z');
    expect(reviewTimeFor(one, new Date(START + DAY)).toISOString()).toBe(
      '2026-01-02T10:00:00.000Z',
    );
    expect(reviewTimeFor([], early)).toEqual(early);
    // Good on the second learning step graduates the card: the preview is not "a new card".
    expect(scheduler.preview(one, early)[2]).toMatchObject({ rating: 'Good', state: 'Review' });
  });
});

import { describe, expect, it } from 'vitest';

import { DEFAULT_SCHEDULING_PARAMS } from './params';
import { recallNow, recallProbability } from './retrievability';

describe('recall probability', () => {
  it('is 1 right after a review and 90% after as many days as the stability', () => {
    expect(recallProbability(0, 4, DEFAULT_SCHEDULING_PARAMS)).toBe(1);
    expect(recallProbability(4, 4, DEFAULT_SCHEDULING_PARAMS)).toBeCloseTo(0.9, 10);
    expect(recallProbability(40, 40, DEFAULT_SCHEDULING_PARAMS)).toBeCloseTo(0.9, 10);
  });

  it('falls with time and is higher for a more stable card', () => {
    const early = recallProbability(2, 4, DEFAULT_SCHEDULING_PARAMS);
    const late = recallProbability(20, 4, DEFAULT_SCHEDULING_PARAMS);
    expect(early).toBeGreaterThan(0.9);
    expect(late).toBeLessThan(0.9);
    expect(recallProbability(20, 40, DEFAULT_SCHEDULING_PARAMS)).toBeGreaterThan(late);
  });

  it('is 0 for a card never reviewed, and 1 for a review in the future of this clock', () => {
    const now = new Date('2026-12-18T12:00:00.000Z');
    expect(recallNow(null, now, DEFAULT_SCHEDULING_PARAMS)).toBe(0);
    expect(
      recallNow(
        { stability: 3, lastReview: '2026-12-19T12:00:00.000Z' },
        now,
        DEFAULT_SCHEDULING_PARAMS,
      ),
    ).toBe(1);
  });
});

// The chance of recalling a card now (FSRS-6 forgetting curve). Stability is, by definition, the
// number of days after which this chance falls to 90%; the last weight is the decay of the curve.
import type { CardSchedule } from './scheduler';
import type { SchedulingParams } from './params';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Recall probability after `elapsedDays` for a card with stability `stability`, from 0 to 1. */
export function recallProbability(
  elapsedDays: number,
  stability: number,
  params: Pick<SchedulingParams, 'weights'>,
): number {
  if (stability <= 0) return 0;
  const decay = params.weights[20] ?? 0.5;
  const factor = 0.9 ** (-1 / decay) - 1;
  return (1 + (factor * Math.max(0, elapsedDays)) / stability) ** -decay;
}

/** Recall probability of a scheduled card at `now`. Zero for a card never reviewed. */
export function recallNow(
  schedule: Pick<CardSchedule, 'stability' | 'lastReview'> | null,
  now: Date,
  params: Pick<SchedulingParams, 'weights'>,
): number {
  if (!schedule?.lastReview) return 0;
  const elapsed = (now.getTime() - Date.parse(schedule.lastReview)) / DAY_MS;
  return recallProbability(elapsed, schedule.stability, params);
}

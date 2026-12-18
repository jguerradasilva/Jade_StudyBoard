import {
  dateChrono,
  defineScheduler,
  schedulerDesiredRetentionMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerStatsMiddleware,
  type Grade,
  type StepUnit,
} from 'ts-fsrs';
import { FSRS6Model, migrateFSRS6Parameters } from 'ts-fsrs/models/fsrs-6';

import { FSRS_STATES, RATINGS, type Rating, type ReviewLog } from '../schema/review';
import { schedulingParamsSchema, type SchedulingParams } from './params';

export type FsrsState = (typeof FSRS_STATES)[number];

/** The scheduling state of a card, as derived from its review logs. */
export interface CardSchedule {
  /** When the card is due next. */
  due: string;
  stability: number;
  difficulty: number;
  state: FsrsState;
  reps: number;
  lapses: number;
  /** Days of the current interval; 0 while the card is in (re)learning steps. */
  scheduledDays: number;
  learningStep: number;
  lastReview: string;
}

/** What one rating would do to a card if it were given now. */
export interface RatingPreview {
  rating: Rating;
  due: string;
  state: FsrsState;
  scheduledDays: number;
}

/** The part of a review log that scheduling reads. */
export type ReplayLog = Pick<ReviewLog, 'id' | 'rating' | 'reviewedAt'>;

export interface Scheduler {
  /**
   * The state of a card after all its logs, or null when it has none (a new card).
   * The logs are replayed by (`reviewedAt`, `id`), so the order they are given in does not matter.
   */
  replay(logs: readonly ReplayLog[]): CardSchedule | null;
  /**
   * The four possible outcomes of rating the card now, in the order Again, Hard, Good, Easy.
   * The rating time is `reviewTimeFor(logs, now)`.
   */
  preview(logs: readonly ReplayLog[], now: Date): RatingPreview[];
}

const GRADE_OF: Record<Rating, Grade> = { Again: 1, Hard: 2, Good: 3, Easy: 4 };

// The policies of the default scheduler of ts-fsrs, without the fuzzing one. With fuzz, two
// devices that replay the same reviews could compute different due dates (ADR 003).
const definition = defineScheduler({ model: FSRS6Model, chrono: dateChrono }).use(
  schedulerDesiredRetentionMiddleware,
  schedulerStatsMiddleware,
  schedulerScheduledDaysMiddleware,
  schedulerLearningStepsMiddleware,
  schedulerMaximumIntervalMiddleware,
  schedulerMonotonicIntervalMiddleware,
);

function inReplayOrder(logs: readonly ReplayLog[]): ReplayLog[] {
  return [...logs].sort((a, b) => {
    const byTime = Date.parse(a.reviewedAt) - Date.parse(b.reviewedAt);
    if (byTime !== 0) return byTime;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * The time a rating given at `now` is recorded with: `now`, or one millisecond after the latest
 * log of the card when that log is later (it came from a device whose clock is ahead). A new
 * rating is then always the last event of the card, and what the preview showed is what happens.
 */
export function reviewTimeFor(logs: readonly ReplayLog[], now: Date): Date {
  let latest = Number.NEGATIVE_INFINITY;
  for (const log of logs) latest = Math.max(latest, Date.parse(log.reviewedAt));
  return new Date(Math.max(now.getTime(), latest + 1));
}

export function createScheduler(input: SchedulingParams): Scheduler {
  const params = schedulingParamsSchema.parse(input);
  const scheduler = definition.create({
    config: {
      weights: migrateFSRS6Parameters(params.weights),
      desiredRetention: params.desiredRetention,
      maximumInterval: params.maximumInterval,
      enableShortTerm: true,
      learningSteps: params.learningSteps as StepUnit[],
      relearningSteps: params.relearningSteps as StepUnit[],
      numRelearningSteps: params.relearningSteps.length,
      // Whole days, counted in UTC: the result does not depend on the time zone of the device.
      fractionalDays: false,
      allowModelOverride: false,
    },
  });
  type LibCard = ReturnType<typeof scheduler.newCard>;

  function replayToLibCard(logs: readonly ReplayLog[]): LibCard | null {
    const ordered = inReplayOrder(logs);
    const first = ordered[0];
    if (!first) return null;
    let card = scheduler.newCard({ now: new Date(first.reviewedAt) });
    for (const log of ordered) {
      card = scheduler.review({
        card,
        grade: GRADE_OF[log.rating],
        now: new Date(log.reviewedAt),
      }).card;
    }
    return card;
  }

  function stateName(state: number): FsrsState {
    const name = FSRS_STATES[state];
    if (!name) throw new Error(`Unknown FSRS state ${String(state)}`);
    return name;
  }

  return {
    replay(logs) {
      const card = replayToLibCard(logs);
      if (!card?.lastReviewAt) return null;
      return {
        due: card.dueAt.toISOString(),
        stability: card.stability,
        difficulty: card.difficulty,
        state: stateName(card.state),
        reps: card.reps,
        lapses: card.lapses,
        scheduledDays: card.scheduledDays,
        learningStep: card.learningStep,
        lastReview: card.lastReviewAt.toISOString(),
      };
    },

    preview(logs, now) {
      const at = reviewTimeFor(logs, now);
      const card = replayToLibCard(logs) ?? scheduler.newCard({ now: at });
      return RATINGS.map((rating) => {
        const next = scheduler.review({ card, grade: GRADE_OF[rating], now: at }).card;
        return {
          rating,
          due: next.dueAt.toISOString(),
          state: stateName(next.state),
          scheduledDays: next.scheduledDays,
        };
      });
    },
  };
}

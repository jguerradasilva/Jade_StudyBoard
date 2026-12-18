import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import { nowText, type DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { appendReviewLog, listReviewLogs } from '../db/repositories/review-logs';
import { getSetting, setSetting, storeDefaultSetting } from '../db/repositories/settings';
import { cardState, cards, collections, reviewLogs } from '../db/schema';
import type { Rating, ReviewLog } from '../schema/review';
import {
  DEFAULT_SCHEDULING_PARAMS,
  SCHEDULING_PARAMS_KEY,
  schedulingParamsSchema,
  type SchedulingParams,
} from './params';
import {
  createScheduler,
  reviewTimeFor,
  type CardSchedule,
  type FsrsState,
  type RatingPreview,
  type Scheduler,
} from './scheduler';

/**
 * The scheduling parameters of this database. The first call stores the defaults, so that the
 * parameters a schedule was computed with are always on record.
 */
export function loadSchedulingParams(context: DbContext): SchedulingParams {
  const stored = getSetting(context, SCHEDULING_PARAMS_KEY, schedulingParamsSchema);
  if (stored) return stored;
  // A stored value that no longer validates is replaced; a missing one is filled in.
  if (getSetting(context, SCHEDULING_PARAMS_KEY, z.unknown()) === null) {
    storeDefaultSetting(context, SCHEDULING_PARAMS_KEY, DEFAULT_SCHEDULING_PARAMS);
  } else {
    setSetting(context, SCHEDULING_PARAMS_KEY, DEFAULT_SCHEDULING_PARAMS);
  }
  return DEFAULT_SCHEDULING_PARAMS;
}

/** Stores new parameters and recomputes the state of every reviewed card with them. */
export function saveSchedulingParams(context: DbContext, input: SchedulingParams): void {
  const params = schedulingParamsSchema.parse(input);
  // Fails here, before anything is stored, when the library refuses the parameters.
  const scheduler = createScheduler(params);
  context.db.transaction((tx) => {
    const inner = { ...context, db: tx };
    setSetting(inner, SCHEDULING_PARAMS_KEY, params);
    rebuildCardStates(inner, undefined, scheduler);
  });
}

function loadScheduler(context: DbContext): Scheduler {
  return createScheduler(loadSchedulingParams(context));
}

function writeCardState(context: DbContext, cardId: string, schedule: CardSchedule | null): void {
  if (!schedule) {
    context.db.delete(cardState).where(eq(cardState.cardId, cardId)).run();
    return;
  }
  context.db
    .insert(cardState)
    .values({ cardId, ...schedule })
    .onConflictDoUpdate({ target: cardState.cardId, set: schedule })
    .run();
}

/**
 * Recomputes the stored state of cards from their review logs: of the given cards, or of every
 * card that has a state or a log. Run it after an import or a sync adds logs, and after the
 * parameters change. Returns how many cards were recomputed.
 */
export function rebuildCardStates(
  context: DbContext,
  cardIds?: readonly string[],
  scheduler: Scheduler = loadScheduler(context),
): number {
  return context.db.transaction((tx) => {
    const inner = { ...context, db: tx };
    const ids =
      cardIds ??
      tx
        .select({ id: reviewLogs.cardId })
        .from(reviewLogs)
        .union(tx.select({ id: cardState.cardId }).from(cardState))
        .all()
        .map((row) => row.id);
    const unique = [...new Set(ids)];
    for (const cardId of unique) {
      writeCardState(inner, cardId, scheduler.replay(listReviewLogs(inner, cardId)));
    }
    return unique.length;
  });
}

function toSchedule(row: typeof cardState.$inferSelect): CardSchedule {
  return {
    due: row.due,
    stability: row.stability,
    difficulty: row.difficulty,
    state: row.state,
    reps: row.reps,
    lapses: row.lapses,
    scheduledDays: row.scheduledDays,
    learningStep: row.learningStep,
    // A row is only written after a review, so the last review is always there.
    lastReview: row.lastReview ?? row.due,
  };
}

/** The stored state of a card, or null for a card that was never reviewed. */
export function getCardSchedule(context: DbContext, cardId: string): CardSchedule | null {
  const row = context.db.select().from(cardState).where(eq(cardState.cardId, cardId)).get();
  return row ? toSchedule(row) : null;
}

function requireLiveCard(context: DbContext, cardId: string): void {
  const card = context.db
    .select({ id: cards.id })
    .from(cards)
    .where(and(eq(cards.id, cardId), isNull(cards.deletedAt)))
    .get();
  if (!card) throw new RecordNotFoundError('card', cardId);
}

/**
 * Records a rating (F14): adds a review log and recomputes the card state from all its logs.
 * The state is never advanced in place, so it cannot drift from what a replay gives.
 */
export function rateCard(
  context: DbContext,
  input: { cardId: string; rating: Rating; deviceId: string },
): { log: ReviewLog; schedule: CardSchedule } {
  const scheduler = loadScheduler(context);
  return context.db.transaction((tx) => {
    const inner = { ...context, db: tx };
    requireLiveCard(inner, input.cardId);
    const earlier = listReviewLogs(inner, input.cardId);
    const reviewedAt = reviewTimeFor(earlier, context.clock.now()).toISOString();
    const log = appendReviewLog(inner, { ...input, reviewedAt });
    const schedule = scheduler.replay([...earlier, log]);
    if (!schedule) throw new Error('A card with a review log always has a schedule');
    writeCardState(inner, input.cardId, schedule);
    return { log, schedule };
  });
}

/** What each of the four ratings would do to the card if given now (shown on the buttons). */
export function previewRatings(context: DbContext, cardId: string): RatingPreview[] {
  requireLiveCard(context, cardId);
  return loadScheduler(context).preview(listReviewLogs(context, cardId), context.clock.now());
}

export interface DueCard {
  cardId: string;
  collectionId: string;
  /** `New` for a card that was never reviewed. */
  state: FsrsState;
  /** Null for a new card. */
  due: string | null;
  /**
   * False for a card in a (re)learning step whose time has not come yet: it belongs to today,
   * but it is shown only after its wait.
   */
  ready: boolean;
}

/**
 * The cards to study on the day that ends at `dayEnd` (see `endOfLocalDay`), in study order:
 * (re)learning cards whose step is over, reviews by due date, new cards by creation, and last
 * the (re)learning cards still waiting for their step.
 */
export function listDueCards(
  context: DbContext,
  input: { collectionId?: string; dayEnd: Date },
): DueCard[] {
  const now = nowText(context.clock);
  const rows = context.db
    .select({
      cardId: cards.id,
      collectionId: cards.collectionId,
      createdAt: cards.createdAt,
      state: cardState.state,
      due: cardState.due,
    })
    .from(cards)
    .innerJoin(collections, eq(collections.id, cards.collectionId))
    .leftJoin(cardState, eq(cardState.cardId, cards.id))
    .where(
      and(
        isNull(cards.deletedAt),
        isNull(collections.deletedAt),
        input.collectionId ? eq(cards.collectionId, input.collectionId) : undefined,
        or(isNull(cardState.cardId), lt(cardState.due, input.dayEnd.toISOString())),
      ),
    )
    .orderBy(asc(cards.createdAt), asc(cards.id))
    .all();

  const group = (card: DueCard): number => {
    if (card.state === 'New') return 2;
    if (card.state === 'Review') return 1;
    return card.ready ? 0 : 3;
  };
  return rows
    .map((row): DueCard => {
      const state = row.state ?? 'New';
      const ready = state === 'New' || state === 'Review' || (row.due !== null && row.due <= now);
      return { cardId: row.cardId, collectionId: row.collectionId, state, due: row.due, ready };
    })
    .map((card, index) => ({ card, index }))
    .sort((a, b) => {
      const byGroup = group(a.card) - group(b.card);
      if (byGroup !== 0) return byGroup;
      if (a.card.due !== null && b.card.due !== null && a.card.due !== b.card.due) {
        return a.card.due < b.card.due ? -1 : 1;
      }
      return a.index - b.index;
    })
    .map(({ card }) => card);
}

export interface CollectionDueCount {
  collectionId: string;
  /** Reviewed cards due on the day, including cards in (re)learning steps. */
  due: number;
  /** Cards never reviewed. */
  new: number;
}

/** Cards of the day per collection, for the home screen (F15). Collections with none are left out. */
export function countDueByCollection(
  context: DbContext,
  input: { dayEnd: Date },
): CollectionDueCount[] {
  return context.db
    .select({
      collectionId: cards.collectionId,
      due: sql<number>`count(${cardState.cardId})`,
      new: sql<number>`count(*) - count(${cardState.cardId})`,
    })
    .from(cards)
    .innerJoin(collections, eq(collections.id, cards.collectionId))
    .leftJoin(cardState, eq(cardState.cardId, cards.id))
    .where(
      and(
        isNull(cards.deletedAt),
        isNull(collections.deletedAt),
        or(isNull(cardState.cardId), lt(cardState.due, input.dayEnd.toISOString())),
      ),
    )
    .groupBy(cards.collectionId)
    .orderBy(asc(cards.collectionId))
    .all();
}

/** The stored state of several cards, for the scheduling block of an export. */
export function listCardSchedules(
  context: DbContext,
  cardIds: readonly string[],
): Map<string, CardSchedule> {
  const result = new Map<string, CardSchedule>();
  // SQLite limits the number of bound values in one statement.
  for (let start = 0; start < cardIds.length; start += 500) {
    const rows = context.db
      .select()
      .from(cardState)
      .where(inArray(cardState.cardId, cardIds.slice(start, start + 500)))
      .all();
    for (const row of rows) result.set(row.cardId, toSchedule(row));
  }
  return result;
}

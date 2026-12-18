import { asc, eq } from 'drizzle-orm';

import { reviewLogSchema, type Rating, type ReviewLog } from '../../schema/review';
import { nowText, type DbContext } from '../database';
import { reviewLogs } from '../schema';

/**
 * Adds one review log. There is no function to change or remove a log, and the database refuses
 * both with a trigger.
 */
export function appendReviewLog(
  context: DbContext,
  input: { cardId: string; rating: Rating; deviceId: string; reviewedAt?: string },
): ReviewLog {
  const log = reviewLogSchema.parse({
    id: context.ids.next('reviewLog'),
    cardId: input.cardId,
    rating: input.rating,
    reviewedAt: input.reviewedAt ?? nowText(context.clock),
    deviceId: input.deviceId,
  });
  context.db.insert(reviewLogs).values(log).run();
  return log;
}

/** Review logs of a card in replay order: by time, then by id. */
export function listReviewLogs(context: DbContext, cardId: string): ReviewLog[] {
  return context.db
    .select()
    .from(reviewLogs)
    .where(eq(reviewLogs.cardId, cardId))
    .orderBy(asc(reviewLogs.reviewedAt), asc(reviewLogs.id))
    .all();
}

/**
 * Adds the logs that are not in the database yet (union by id), for import and sync.
 * Returns the ids that were added.
 */
export function addMissingReviewLogs(context: DbContext, logs: readonly ReviewLog[]): string[] {
  const parsed = logs.map((log) => reviewLogSchema.parse(log));
  return context.db.transaction((tx) => {
    const added: string[] = [];
    for (const log of parsed) {
      const existing = tx
        .select({ id: reviewLogs.id })
        .from(reviewLogs)
        .where(eq(reviewLogs.id, log.id))
        .get();
      if (existing) continue;
      tx.insert(reviewLogs).values(log).run();
      added.push(log.id);
    }
    return added;
  });
}

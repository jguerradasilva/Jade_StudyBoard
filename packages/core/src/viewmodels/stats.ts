// Basic study statistics (MVP 2): how many cards are in each stage, what is due, how many reviews
// were done each day of the last 30, the streak of days with reviews, and how often a card that
// was learned before was remembered. Both apps show these numbers; the rules live here.
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import type { DbContext } from '../db/database';
import { cards, cardState, reviewLogs } from '../db/schema';
import { endOfLocalDay } from '../scheduling/day';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Days in the activity chart and in the retention window. */
export const STATS_DAYS = 30;

export interface DayActivity {
  /** Local date, `YYYY-MM-DD`. */
  date: string;
  reviews: number;
}

export interface StudyStats {
  cards: { total: number; new: number; learning: number; review: number };
  /** New cards and cards due by the end of today. */
  dueToday: number;
  reviewsToday: number;
  /** Days in a row with at least one review, ending today or, if today has none yet, yesterday. */
  streakDays: number;
  /** The last `STATS_DAYS` local days, oldest first. */
  activity: DayActivity[];
  /**
   * Reviews of cards that had been reviewed before, in the last `STATS_DAYS` days, and how many
   * of them were not rated Again. `rate` is null when there are none.
   */
  retention: { remembered: number; reviewed: number; rate: number | null };
}

function localDateOf(instant: Date, timezoneOffsetMinutes?: number): string {
  const offset = timezoneOffsetMinutes ?? instant.getTimezoneOffset();
  return new Date(instant.getTime() - offset * MINUTE_MS).toISOString().slice(0, 10);
}

/** Statistics of one collection, or of all collections with `collectionId` null. */
export function getStudyStats(
  context: DbContext,
  options: { collectionId: string | null; timezoneOffsetMinutes?: number },
): StudyStats {
  const { db } = context;
  const tz = options.timezoneOffsetMinutes;
  const now = context.clock.now();
  const todayEnd = endOfLocalDay(now, tz);

  const scope =
    options.collectionId === null ? undefined : eq(cards.collectionId, options.collectionId);
  const live = db
    .select({ id: cards.id, state: cardState.state, due: cardState.due })
    .from(cards)
    .leftJoin(cardState, eq(cardState.cardId, cards.id))
    .where(and(isNull(cards.deletedAt), scope))
    .all();

  const counts = { total: live.length, new: 0, learning: 0, review: 0 };
  let dueToday = 0;
  const todayEndText = todayEnd.toISOString();
  for (const card of live) {
    const state = card.state ?? 'New';
    if (state === 'New') counts.new += 1;
    else if (state === 'Review') counts.review += 1;
    else counts.learning += 1;
    if (state === 'New' || card.due === null || card.due < todayEndText) dueToday += 1;
  }

  const ids = live.map((card) => card.id);
  const logs =
    ids.length === 0
      ? []
      : db
          .select({
            cardId: reviewLogs.cardId,
            rating: reviewLogs.rating,
            at: reviewLogs.reviewedAt,
          })
          .from(reviewLogs)
          .where(inArray(reviewLogs.cardId, ids))
          .orderBy(asc(reviewLogs.reviewedAt), asc(reviewLogs.id))
          .all();

  // Noon of each local day, today first: an hour gained or lost to daylight saving time never
  // moves noon into another day.
  const noonOf = (daysBack: number) =>
    new Date(todayEnd.getTime() - DAY_MS / 2 - daysBack * DAY_MS);
  const dates = Array.from({ length: STATS_DAYS }, (_, back) => localDateOf(noonOf(back), tz));
  // The window is the same local days as the chart, whatever daylight saving time did.
  const firstDate = dates[dates.length - 1] ?? '';

  const perDay = new Map<string, number>();
  const seenCards = new Set<string>();
  const retention = { remembered: 0, reviewed: 0 };
  for (const log of logs) {
    const date = localDateOf(new Date(log.at), tz);
    perDay.set(date, (perDay.get(date) ?? 0) + 1);
    if (seenCards.has(log.cardId) && date >= firstDate) {
      retention.reviewed += 1;
      if (log.rating !== 'Again') retention.remembered += 1;
    }
    seenCards.add(log.cardId);
  }

  const today = localDateOf(noonOf(0), tz);

  let streakDays = 0;
  let back = (perDay.get(today) ?? 0) === 0 ? 1 : 0;
  while ((perDay.get(localDateOf(noonOf(back), tz)) ?? 0) > 0) {
    streakDays += 1;
    back += 1;
  }

  return {
    cards: counts,
    dueToday,
    reviewsToday: perDay.get(today) ?? 0,
    streakDays,
    activity: [...dates].reverse().map((date) => ({ date, reviews: perDay.get(date) ?? 0 })),
    retention: {
      ...retention,
      rate: retention.reviewed === 0 ? null : retention.remembered / retention.reviewed,
    },
  };
}

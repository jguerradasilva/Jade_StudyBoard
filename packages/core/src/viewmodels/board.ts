// The Board (ADR 025): the first screen of both apps, with the work of the day in one place.
// Everything here is read from what the other view-models keep; the Board stores nothing.
import type { DbContext } from '../db/database';
import { listCapturesWithDrafts } from '../db/repositories/drafts';
import { localDateOf } from '../scheduling/day';
import { getCalendarDay, upcomingEvents, type CalendarDay, type CalendarEvent } from './calendar';
import { listExamResults, type ExamSummary } from './exam';
import { listPages, type PageSummary } from './notebook';
import { getStudyStats } from './stats';

/** How many calendar entries after today the Board shows. */
export const BOARD_UPCOMING_LIMIT = 4;

export interface BoardToday {
  /**
   * Today with what it holds: the cards to study, the reviews done, the minutes of focus, the
   * simulations finished and the calendar entries.
   */
  day: CalendarDay;
  /** The calendar entries after today, earliest first, at most `BOARD_UPCOMING_LIMIT`. */
  upcoming: CalendarEvent[];
  /** Days in a row with at least one review. */
  streakDays: number;
  /** Drafts not yet saved or discarded. */
  draftCount: number;
  /** The simulation finished last, on any device. */
  lastExam: ExamSummary | null;
  /** The notebook page changed last. */
  lastPage: PageSummary | null;
}

/** `timezoneOffsetMinutes` has the meaning of `Date.prototype.getTimezoneOffset`. */
export function getBoardToday(
  context: DbContext,
  options: { timezoneOffsetMinutes?: number } = {},
): BoardToday {
  const tz = options.timezoneOffsetMinutes;
  const today = localDateOf(context.clock.now(), tz);
  const day = getCalendarDay(context, today, tz);
  const upcoming = upcomingEvents(context, {
    // Today's entries come first in that list and are shown with the day.
    limit: day.events.length + BOARD_UPCOMING_LIMIT,
    timezoneOffsetMinutes: tz,
  }).filter((event) => event.date > today);
  const pages = listPages(context);
  let lastPage: PageSummary | null = null;
  for (const page of pages) {
    if (lastPage === null || page.updatedAt > lastPage.updatedAt) lastPage = page;
  }
  return {
    day,
    upcoming: upcoming.slice(0, BOARD_UPCOMING_LIMIT),
    streakDays: getStudyStats(context, { collectionId: null, timezoneOffsetMinutes: tz })
      .streakDays,
    draftCount: listCapturesWithDrafts(context).reduce((sum, entry) => sum + entry.draftCount, 0),
    lastExam: listExamResults(context)[0] ?? null,
    lastPage,
  };
}

// The calendar (MVP 4, ADR 025): the entries the user writes (study sessions, exam dates), kept
// as study items (ADR 026), next to what the app already knows about each day: the cards that
// fall due, the reviews done, the focus time and the simulations taken. No invitations and no
// recurrence: it is a study planner, not an agenda.
import { and, eq, gte, isNull, lt } from 'drizzle-orm';

import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { listCollections } from '../db/repositories/collections';
import {
  createStudyItem,
  deleteStudyItem,
  getStudyItem,
  listStudyItems,
  listStudyLogs,
  updateStudyItem,
} from '../db/repositories/study';
import { cards, cardState, reviewLogs } from '../db/schema';
import { coreMessages } from '../i18n/index';
import { localDateOf } from '../scheduling/day';
import {
  eventDataSchema,
  localDateSchema,
  localTimeSchema,
  STUDY_LIMITS,
  type EventData,
  type EventKind,
  type StudyItemOf,
} from '../schema/study';

const DAY_MS = 24 * 60 * 60_000;

export interface CalendarEvent extends EventData {
  id: string;
  /** Name of the collection the entry is about, when it still exists. */
  collectionName: string | null;
}

function eventsOf(context: DbContext): CalendarEvent[] {
  const names = new Map(listCollections(context).map((entry) => [entry.id, entry.name]));
  const view = (item: StudyItemOf<'event'>): CalendarEvent => ({
    id: item.id,
    ...item.data,
    collectionName:
      item.data.collectionId === null ? null : (names.get(item.data.collectionId) ?? null),
  });
  // By day, entries for the whole day first, then by time; the id keeps equal ones in place.
  const key = (event: CalendarEvent) => `${event.date} ${event.time ?? ''} ${event.id}`;
  return listStudyItems(context, 'event')
    .map(view)
    .sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/** Every entry of the calendar, earliest first. */
export function listEvents(context: DbContext): CalendarEvent[] {
  return eventsOf(context);
}

/** Throws a `ZodError` for an entry that `readEventForm` would refuse. */
export function createEvent(context: DbContext, input: EventData): CalendarEvent {
  const item = createStudyItem(context, 'event', eventDataSchema.parse(input));
  return (
    eventsOf(context).find((event) => event.id === item.id) ?? {
      id: item.id,
      ...item.data,
      collectionName: null,
    }
  );
}

/** Throws `RecordNotFoundError` when the entry is gone. */
export function updateEvent(context: DbContext, id: string, input: EventData): CalendarEvent {
  const existing = getStudyItem(context, 'event', id);
  if (!existing || existing.deletedAt !== null) throw new RecordNotFoundError('study_items', id);
  const item = updateStudyItem(context, 'event', id, eventDataSchema.parse(input));
  return (
    eventsOf(context).find((event) => event.id === id) ?? { id, ...item.data, collectionName: null }
  );
}

/** Returns false when the entry was already gone. */
export function deleteEvent(context: DbContext, id: string): boolean {
  return deleteStudyItem(context, 'event', id);
}

/** What the entry form holds: text as typed. An empty time means the whole day. */
export interface EventForm {
  title: string;
  date: string;
  time: string;
  /** Minutes, as typed. Empty for no length. */
  duration: string;
  kind: EventKind;
  notes: string;
  collectionId: string | null;
}

export type EventFormErrors = Partial<
  Record<'title' | 'date' | 'time' | 'duration' | 'notes', string>
>;

export function emptyEventForm(date: string): EventForm {
  return { title: '', date, time: '', duration: '', kind: 'study', notes: '', collectionId: null };
}

export function eventFormOf(event: EventData): EventForm {
  return {
    title: event.title,
    date: event.date,
    time: event.time ?? '',
    duration: event.durationMinutes === null ? '' : String(event.durationMinutes),
    kind: event.kind,
    notes: event.notes,
    collectionId: event.collectionId,
  };
}

/** A day that exists: `2026-02-30` has the right shape and is not one. */
function isRealDate(date: string): boolean {
  if (!localDateSchema.safeParse(date).success) return false;
  return new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) === date;
}

/** The entry a form describes, or what is wrong with each field, in the active language. */
export function readEventForm(
  form: EventForm,
): { ok: true; data: EventData } | { ok: false; errors: EventFormErrors } {
  const messages = coreMessages().study.eventForm;
  const errors: EventFormErrors = {};
  const title = form.title.trim();
  if (title === '') errors.title = messages.titleRequired;
  else if (title.length > STUDY_LIMITS.maxTitleLength) errors.title = messages.titleTooLong;
  if (!isRealDate(form.date)) errors.date = messages.dateInvalid;
  const time = form.time.trim();
  if (time !== '' && !localTimeSchema.safeParse(time).success) errors.time = messages.timeInvalid;
  const durationText = form.duration.trim();
  const duration = durationText === '' ? null : Number(durationText);
  if (duration !== null && (!Number.isInteger(duration) || duration < 5 || duration > 1440)) {
    errors.duration = messages.durationInvalid;
  } else if (duration !== null && time === '') {
    errors.duration = messages.durationNeedsTime;
  }
  if (form.notes.length > STUDY_LIMITS.maxEventNotesLength) errors.notes = messages.notesTooLong;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      title,
      date: form.date,
      time: time === '' ? null : time,
      durationMinutes: duration,
      kind: form.kind,
      notes: form.notes.trim(),
      collectionId: form.collectionId,
    },
  };
}

export interface CalendarDay {
  /** `YYYY-MM-DD`. */
  date: string;
  dayOfMonth: number;
  /** False for the days of the months before and after that fill the first and last weeks. */
  inMonth: boolean;
  today: boolean;
  events: CalendarEvent[];
  /**
   * Cards to study on this day. Today: everything due by tonight and the new cards. A day ahead:
   * the cards whose next review falls on it, if no review moves them. A day gone by: none.
   */
  due: number;
  /** Reviews done on this day. */
  reviews: number;
  /** Minutes of finished focus periods. */
  focusMinutes: number;
  /** Exam simulations finished. */
  exams: number;
}

export interface CalendarMonth {
  year: number;
  /** 1 to 12. */
  month: number;
  /** Whole weeks, Sunday first. */
  weeks: CalendarDay[][];
  today: string;
}

function bump(counts: Map<string, number>, date: string, by = 1): void {
  counts.set(date, (counts.get(date) ?? 0) + by);
}

/** The days from `first` to `last`, both `YYYY-MM-DD` and included, with what each one holds. */
function daysBetween(
  context: DbContext,
  first: string,
  last: string,
  timezoneOffsetMinutes: number | undefined,
): Omit<CalendarDay, 'inMonth'>[] {
  const tz = timezoneOffsetMinutes;
  const today = localDateOf(context.clock.now(), tz);

  const events = new Map<string, CalendarEvent[]>();
  for (const event of eventsOf(context)) {
    if (event.date < first || event.date > last) continue;
    events.set(event.date, [...(events.get(event.date) ?? []), event]);
  }

  const due = new Map<string, number>();
  if (last >= today) {
    const live = context.db
      .select({ state: cardState.state, due: cardState.due })
      .from(cards)
      .leftJoin(cardState, eq(cardState.cardId, cards.id))
      .where(isNull(cards.deletedAt))
      .all();
    for (const card of live) {
      const fresh = card.state === null || card.state === 'New' || card.due === null;
      const date = fresh ? today : localDateOf(new Date(card.due ?? ''), tz);
      // What was due before today is still waiting today.
      bump(due, date < today ? today : date);
    }
  }

  // A local day can start up to a day before or after the same date in UTC.
  const from = new Date(Date.parse(`${first}T00:00:00.000Z`) - DAY_MS).toISOString();
  const to = new Date(Date.parse(`${last}T00:00:00.000Z`) + 2 * DAY_MS).toISOString();
  const reviews = new Map<string, number>();
  const logs = context.db
    .select({ at: reviewLogs.reviewedAt })
    .from(reviewLogs)
    .where(and(gte(reviewLogs.reviewedAt, from), lt(reviewLogs.reviewedAt, to)))
    .all();
  for (const log of logs) bump(reviews, localDateOf(new Date(log.at), tz));

  const focus = new Map<string, number>();
  for (const log of listStudyLogs(context, 'pomodoro')) {
    if (log.at >= from && log.at < to)
      bump(focus, localDateOf(new Date(log.at), tz), log.data.minutes);
  }
  const exams = new Map<string, number>();
  for (const log of listStudyLogs(context, 'exam')) {
    if (log.at >= from && log.at < to) bump(exams, localDateOf(new Date(log.at), tz));
  }

  const days: Omit<CalendarDay, 'inMonth'>[] = [];
  const end = Date.parse(`${last}T00:00:00.000Z`);
  for (let at = Date.parse(`${first}T00:00:00.000Z`); at <= end; at += DAY_MS) {
    const date = new Date(at).toISOString().slice(0, 10);
    days.push({
      date,
      dayOfMonth: Number(date.slice(8)),
      today: date === today,
      events: events.get(date) ?? [],
      due: date < today ? 0 : (due.get(date) ?? 0),
      reviews: reviews.get(date) ?? 0,
      focusMinutes: focus.get(date) ?? 0,
      exams: exams.get(date) ?? 0,
    });
  }
  return days;
}

/** The month that contains now, as `{ year, month }`. */
export function currentMonth(
  context: DbContext,
  timezoneOffsetMinutes?: number,
): { year: number; month: number } {
  const today = localDateOf(context.clock.now(), timezoneOffsetMinutes);
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

/** The month before (`by` -1) or after (`by` 1) a month. */
export function shiftMonth(
  at: { year: number; month: number },
  by: number,
): { year: number; month: number } {
  const index = at.year * 12 + (at.month - 1) + by;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

/** One month as whole weeks, with what every day holds. */
export function getCalendarMonth(
  context: DbContext,
  options: { year: number; month: number; timezoneOffsetMinutes?: number },
): CalendarMonth {
  const { year, month } = options;
  // Dates are handled as UTC midnights: a calendar grid has no time zone.
  const firstOfMonth = Date.UTC(year, month - 1, 1);
  const lastOfMonth = Date.UTC(year, month, 0);
  const gridStart = firstOfMonth - new Date(firstOfMonth).getUTCDay() * DAY_MS;
  const gridEnd = lastOfMonth + (6 - new Date(lastOfMonth).getUTCDay()) * DAY_MS;
  const text = (at: number) => new Date(at).toISOString().slice(0, 10);
  const prefix = text(firstOfMonth).slice(0, 7);

  const days = daysBetween(context, text(gridStart), text(gridEnd), options.timezoneOffsetMinutes);
  const weeks: CalendarDay[][] = [];
  for (let start = 0; start < days.length; start += 7) {
    weeks.push(
      days.slice(start, start + 7).map((day) => ({ ...day, inMonth: day.date.startsWith(prefix) })),
    );
  }
  return {
    year,
    month,
    weeks,
    today: localDateOf(context.clock.now(), options.timezoneOffsetMinutes),
  };
}

/** One day with what it holds: the panel next to the month, and today on the board. */
export function getCalendarDay(
  context: DbContext,
  date: string,
  timezoneOffsetMinutes?: number,
): CalendarDay {
  const [day] = daysBetween(context, date, date, timezoneOffsetMinutes);
  if (!day) throw new RangeError(`not a date: ${date}`);
  return { ...day, inMonth: true };
}

/** The entries from today on, earliest first, at most `limit`. */
export function upcomingEvents(
  context: DbContext,
  options: { limit: number; timezoneOffsetMinutes?: number },
): CalendarEvent[] {
  const today = localDateOf(context.clock.now(), options.timezoneOffsetMinutes);
  return eventsOf(context)
    .filter((event) => event.date >= today)
    .slice(0, options.limit);
}

import { describe, expect, it } from 'vitest';

import { RecordNotFoundError } from '../db/errors';
import { createCards } from '../db/repositories/cards';
import { createCollection, deleteCollection } from '../db/repositories/collections';
import { appendStudyLog } from '../db/repositories/study';
import { setLocale } from '../i18n/index';
import { rateCard } from '../scheduling/reviews';
import type { EventData } from '../schema/study';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import {
  createEvent,
  currentMonth,
  deleteEvent,
  emptyEventForm,
  eventFormOf,
  getCalendarDay,
  getCalendarMonth,
  listEvents,
  readEventForm,
  shiftMonth,
  upcomingEvents,
  updateEvent,
} from './calendar';

const SAO_PAULO = 180;

function event(overrides: Partial<EventData> = {}): EventData {
  return {
    title: 'Study caching',
    date: '2026-12-20',
    time: null,
    durationMinutes: null,
    kind: 'study',
    notes: '',
    collectionId: null,
    ...overrides,
  };
}

function cardsOf(count: number) {
  const test = createTestDatabase();
  const collection = createCollection(test.context, { name: 'Caching' });
  const made = createCards(
    test.context,
    collection.id,
    Array.from({ length: count }, (_unused, index) => ({
      question: `Question ${String(index + 1)}?`,
      options: [
        { id: 'a', text: 'Yes' },
        { id: 'b', text: 'No' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Because.',
      source: { url: null, section: '', excerpt: '' },
      tags: [],
    })),
  );
  return { ...test, collection, made };
}

describe('calendar entries', () => {
  it('lists entries by day, the whole-day ones first, then by time', () => {
    const { context } = createTestDatabase();
    createEvent(context, event({ title: 'Evening', time: '19:00', durationMinutes: 60 }));
    createEvent(context, event({ title: 'Earlier day', date: '2026-12-19' }));
    createEvent(context, event({ title: 'Morning', time: '08:30' }));
    createEvent(context, event({ title: 'All day' }));
    expect(listEvents(context).map((entry) => entry.title)).toEqual([
      'Earlier day',
      'All day',
      'Morning',
      'Evening',
    ]);
  });

  it('names the collection of an entry while it exists', () => {
    const { context, collection } = cardsOf(0);
    const made = createEvent(context, event({ kind: 'exam', collectionId: collection.id }));
    expect(made).toMatchObject({ kind: 'exam', collectionName: 'Caching' });
    deleteCollection(context, collection.id);
    expect(listEvents(context)[0]).toMatchObject({
      collectionId: collection.id,
      collectionName: null,
    });
  });

  it('changes and removes an entry', () => {
    const { context } = createTestDatabase();
    const made = createEvent(context, event());
    expect(
      updateEvent(context, made.id, event({ title: 'Moved', date: '2026-12-24' })),
    ).toMatchObject({ id: made.id, title: 'Moved', date: '2026-12-24' });
    expect(deleteEvent(context, made.id)).toBe(true);
    expect(deleteEvent(context, made.id)).toBe(false);
    expect(listEvents(context)).toEqual([]);
    expect(() => updateEvent(context, made.id, event())).toThrow(RecordNotFoundError);
    expect(() => createEvent(context, event({ title: '  ' }))).toThrow();
  });

  it('gives the entries from today on', () => {
    const { context } = createTestDatabase();
    // The test clock: 2026-12-18 10:00 UTC, 07:00 in São Paulo.
    createEvent(context, event({ title: 'Yesterday', date: '2026-12-17' }));
    createEvent(context, event({ title: 'Today', date: '2026-12-18' }));
    createEvent(context, event({ title: 'Later', date: '2027-01-05' }));
    createEvent(context, event({ title: 'Soon', date: '2026-12-19' }));
    const upcoming = (limit: number) =>
      upcomingEvents(context, { limit, timezoneOffsetMinutes: SAO_PAULO }).map(
        (entry) => entry.title,
      );
    expect(upcoming(5)).toEqual(['Today', 'Soon', 'Later']);
    expect(upcoming(2)).toEqual(['Today', 'Soon']);
  });
});

describe('entry form', () => {
  it('reads a filled form, trimming what was typed', () => {
    expect(
      readEventForm({
        ...emptyEventForm('2026-12-20'),
        title: '  Mock exam  ',
        time: '09:30',
        duration: '90',
        kind: 'exam',
        notes: ' Bring water. ',
      }),
    ).toEqual({
      ok: true,
      data: event({
        title: 'Mock exam',
        time: '09:30',
        durationMinutes: 90,
        kind: 'exam',
        notes: 'Bring water.',
      }),
    });
    expect(readEventForm({ ...emptyEventForm('2026-12-20'), title: 'All day' })).toEqual({
      ok: true,
      data: event({ title: 'All day' }),
    });
  });

  it('says what is wrong with each field, in the active language', () => {
    const form = {
      ...emptyEventForm('2026-02-30'),
      title: ' ',
      time: '9h',
      duration: '2',
      notes: 'x'.repeat(2001),
    };
    expect(readEventForm(form)).toEqual({
      ok: false,
      errors: {
        title: 'Give the entry a title.',
        date: 'Choose a date.',
        time: 'Use a time such as 09:30.',
        duration: 'Use a length from 5 minutes to 24 hours.',
        notes: 'The notes are too long.',
      },
    });
    expect(
      readEventForm({ ...emptyEventForm('2026-12-20'), title: 'Long', duration: '60' }),
    ).toEqual({
      ok: false,
      errors: { duration: 'Set a start time to give the entry a length.' },
    });
    setLocale('pt-BR');
    try {
      expect(readEventForm({ ...emptyEventForm('2026-12-20'), title: '' })).toEqual({
        ok: false,
        errors: { title: 'Dê um título ao compromisso.' },
      });
    } finally {
      setLocale('en');
    }
  });

  it('fills the form back from an entry', () => {
    const data = event({ time: '14:00', durationMinutes: 45, notes: 'Chapter 2' });
    expect(readEventForm(eventFormOf(data))).toEqual({ ok: true, data });
  });
});

describe('calendar month', () => {
  it('lays a month out in whole weeks, Sunday first', () => {
    const { context } = createTestDatabase();
    const month = getCalendarMonth(context, {
      year: 2026,
      month: 12,
      timezoneOffsetMinutes: SAO_PAULO,
    });
    // December 2026 starts on a Tuesday and ends on a Thursday.
    expect(month.weeks).toHaveLength(5);
    expect(month.weeks.every((week) => week.length === 7)).toBe(true);
    expect(month.weeks[0]?.map((day) => day.date)).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
    ]);
    expect(month.weeks[0]?.map((day) => day.inMonth)).toEqual([
      false,
      false,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(month.weeks[4]?.[6]).toMatchObject({ date: '2027-01-02', inMonth: false });
    expect(month.today).toBe('2026-12-18');
    const todays = month.weeks.flat().filter((day) => day.today);
    expect(todays.map((day) => day.date)).toEqual(['2026-12-18']);

    // February 2026 fits four weeks exactly; a month can also need six.
    expect(getCalendarMonth(context, { year: 2026, month: 2 }).weeks).toHaveLength(4);
    expect(getCalendarMonth(context, { year: 2026, month: 8 }).weeks).toHaveLength(6);
  });

  it('moves between months across the year', () => {
    const { context } = createTestDatabase();
    expect(currentMonth(context, SAO_PAULO)).toEqual({ year: 2026, month: 12 });
    expect(shiftMonth({ year: 2026, month: 12 }, 1)).toEqual({ year: 2027, month: 1 });
    expect(shiftMonth({ year: 2027, month: 1 }, -1)).toEqual({ year: 2026, month: 12 });
    expect(shiftMonth({ year: 2026, month: 6 }, -18)).toEqual({ year: 2024, month: 12 });
  });

  it('puts on each day its entries, its cards, its reviews and its sessions', () => {
    const { context, clock, made } = cardsOf(3);
    const [first, second] = made;
    if (!first || !second) throw new Error('missing cards');
    createEvent(context, event({ title: 'Exam day', date: '2026-12-21', kind: 'exam' }));

    // Yesterday in São Paulo: one review, one focus period, one simulation.
    clock.set('2026-12-17T15:00:00.000Z');
    rateCard(context, { cardId: first.id, rating: 'Good', deviceId });
    appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 25, collectionId: null },
      deviceId,
    });
    appendStudyLog(context, {
      kind: 'exam',
      data: {
        startedAt: '2026-12-17T14:00:00.000Z',
        collectionIds: [first.collectionId],
        timeLimitMinutes: null,
        passPercent: null,
        endedBy: 'user',
        answers: [{ cardId: first.id, chosen: ['a'], correct: true, domain: null }],
      },
      deviceId,
    });
    // 01:00 UTC on the 18th is still 22:00 on the 17th in São Paulo.
    clock.set('2026-12-18T01:00:00.000Z');
    appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 50, collectionId: null },
      deviceId,
    });

    clock.set('2026-12-18T10:00:00.000Z');
    const day = (date: string) => getCalendarDay(context, date, SAO_PAULO);
    expect(day('2026-12-17')).toMatchObject({
      today: false,
      due: 0,
      reviews: 1,
      focusMinutes: 75,
      exams: 1,
      events: [],
    });
    // Today: the two new cards, and the one reviewed yesterday if its next review has come.
    const today = day('2026-12-18');
    expect(today).toMatchObject({ today: true, reviews: 0, focusMinutes: 0, exams: 0 });
    expect(today.due).toBeGreaterThanOrEqual(2);
    expect(day('2026-12-21').events.map((entry) => entry.title)).toEqual(['Exam day']);

    const month = getCalendarMonth(context, {
      year: 2026,
      month: 12,
      timezoneOffsetMinutes: SAO_PAULO,
    });
    const days = month.weeks.flat();
    // Every live card is on exactly one day, from today on.
    expect(days.reduce((sum, entry) => sum + entry.due, 0)).toBe(3);
    expect(
      days.filter((entry) => entry.date < '2026-12-18').every((entry) => entry.due === 0),
    ).toBe(true);
  });

  it('keeps a card that was due on a day gone by waiting on today', () => {
    const { context, clock, made } = cardsOf(1);
    const [card] = made;
    if (!card) throw new Error('missing card');
    rateCard(context, { cardId: card.id, rating: 'Easy', deviceId });
    // Long after its next review was due.
    clock.set('2027-06-10T12:00:00.000Z');
    expect(getCalendarDay(context, '2027-06-10', SAO_PAULO).due).toBe(1);
    expect(getCalendarDay(context, '2027-06-11', SAO_PAULO).due).toBe(0);
  });
});

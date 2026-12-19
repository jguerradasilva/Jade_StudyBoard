import { describe, expect, it } from 'vitest';

import { createCards } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { appendStudyLog } from '../db/repositories/study';
import { rateCard } from '../scheduling/reviews';
import { createTestDatabase } from '../testing/db';
import { deviceId } from '../testing/fixtures';
import { BOARD_UPCOMING_LIMIT, getBoardToday } from './board';
import { createEvent } from './calendar';
import { createPage, savePage } from './notebook';

// São Paulo: UTC-3, so `getTimezoneOffset` gives 180.
const SAO_PAULO = 180;
const options = { timezoneOffsetMinutes: SAO_PAULO };

const entry = (title: string, date: string, time: string | null = null) => ({
  title,
  date,
  time,
  durationMinutes: null,
  kind: 'study' as const,
  notes: '',
  collectionId: null,
});

describe('the Board', () => {
  it('is empty on a new device', () => {
    const { context, clock } = createTestDatabase();
    clock.set('2026-12-19T15:00:00.000Z');
    expect(getBoardToday(context, options)).toMatchObject({
      day: {
        date: '2026-12-19',
        today: true,
        due: 0,
        reviews: 0,
        focusMinutes: 0,
        exams: 0,
        events: [],
      },
      upcoming: [],
      streakDays: 0,
      draftCount: 0,
      lastExam: null,
      lastPage: null,
    });
  });

  it('gathers the work of the day from cards, calendar, focus, exams and the notebook', () => {
    const { context, clock } = createTestDatabase();
    clock.set('2026-12-19T12:00:00.000Z');
    const collection = createCollection(context, { name: 'Caching' });
    const cards = createCards(
      context,
      collection.id,
      ['First?', 'Second?', 'Third?'].map((question) => ({
        question,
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
    const first = cards[0];
    if (!first) throw new Error('no card');
    rateCard(context, { cardId: first.id, rating: 'Easy', deviceId });
    appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 25, collectionId: null },
      deviceId,
    });
    appendStudyLog(context, {
      kind: 'exam',
      data: {
        startedAt: '2026-12-19T11:00:00.000Z',
        collectionIds: [collection.id],
        timeLimitMinutes: 30,
        passPercent: 70,
        endedBy: 'user',
        answers: [
          { cardId: first.id, chosen: ['a'], correct: true, domain: null },
          { cardId: first.id, chosen: ['b'], correct: false, domain: null },
        ],
      },
      deviceId,
    });

    createEvent(context, entry('Yesterday', '2026-12-18'));
    createEvent(context, entry('Tonight', '2026-12-19', '20:00'));
    for (let day = 20; day < 20 + BOARD_UPCOMING_LIMIT + 2; day += 1) {
      createEvent(context, entry(`Day ${String(day)}`, `2026-12-${String(day)}`));
    }

    const older = createPage(context);
    clock.set('2026-12-19T13:00:00.000Z');
    const newer = createPage(context);
    clock.set('2026-12-19T14:00:00.000Z');
    savePage(context, older.id, { title: 'OSI model', text: 'Seven layers.' });

    clock.set('2026-12-19T15:00:00.000Z');
    const board = getBoardToday(context, options);
    expect(board.day).toMatchObject({
      date: '2026-12-19',
      // Two cards never reviewed; the one rated Easy comes back another day.
      due: 2,
      reviews: 1,
      focusMinutes: 25,
      exams: 1,
    });
    expect(board.day.events.map((event) => event.title)).toEqual(['Tonight']);
    // What is over is not on the Board; what comes next is, up to the limit.
    expect(board.upcoming.map((event) => event.title)).toEqual(
      Array.from({ length: BOARD_UPCOMING_LIMIT }, (_unused, index) => `Day ${String(20 + index)}`),
    );
    expect(board.streakDays).toBe(1);
    expect(board.lastExam).toMatchObject({ total: 2, correct: 1, percent: 50, passed: false });
    // The page changed last, not the page made last.
    expect(board.lastPage).toMatchObject({ id: older.id, title: 'OSI model' });
    expect(board.lastPage?.id).not.toBe(newer.id);
  });

  it('counts the day by the local date of the device', () => {
    const { context, clock } = createTestDatabase();
    // 01:00 UTC on the 20th is still 22:00 on the 19th in São Paulo.
    clock.set('2026-12-20T01:00:00.000Z');
    appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 50, collectionId: null },
      deviceId,
    });
    createEvent(context, entry('Late study', '2026-12-19', '22:30'));
    const board = getBoardToday(context, options);
    expect(board.day).toMatchObject({ date: '2026-12-19', focusMinutes: 50 });
    expect(board.day.events.map((event) => event.title)).toEqual(['Late study']);
    expect(getBoardToday(context, { timezoneOffsetMinutes: 0 }).day).toMatchObject({
      date: '2026-12-20',
      events: [],
    });
  });
});

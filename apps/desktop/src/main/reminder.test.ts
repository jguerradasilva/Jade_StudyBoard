import { createCards, createCollection, setReminder, type DueReminder } from '@jade/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { openDatabase, type OpenDatabase } from './database';
import { createReminderTimer, REMINDER_CHECK_MS } from './reminder';

let database: OpenDatabase | null = null;

afterEach(() => {
  database?.close();
  database = null;
  vi.useRealTimers();
});

describe('daily reminder timer (F21)', () => {
  it('checks at start and every minute, and shows a due reminder once a day', () => {
    vi.useFakeTimers();
    // A fixed morning: started at 23:55 of the real clock, the minutes below would pass
    // midnight, and the next day rightly shows the reminder again.
    vi.setSystemTime(new Date(2026, 0, 15, 9, 0, 0));
    database = openDatabase(':memory:');
    const { context } = database;
    const shown: DueReminder[] = [];
    const errors: string[] = [];
    const timer = createReminderTimer({
      context,
      notify: (reminder) => shown.push(reminder),
      reportError: (what) => errors.push(what),
    });

    timer.start();
    expect(shown).toEqual([]);

    const collection = createCollection(context, { name: 'Biology' });
    createCards(context, collection.id, [
      {
        question: 'What is the mitochondrion called?',
        options: [
          { id: 'a', text: 'The powerhouse of the cell' },
          { id: 'b', text: 'The control centre of the cell' },
        ],
        correctOptionIds: ['a'],
        explanation: 'It makes most of the ATP.',
        source: { url: null, section: 'Cells', excerpt: 'Powerhouse.' },
        tags: [],
      },
    ]);
    setReminder(context, { enabled: true, time: '00:00' });
    vi.advanceTimersByTime(REMINDER_CHECK_MS);
    expect(shown.map((reminder) => reminder.count)).toEqual([1]);

    vi.advanceTimersByTime(10 * REMINDER_CHECK_MS);
    expect(shown).toHaveLength(1);

    timer.stop();
    expect(errors).toEqual([]);
  });

  it('reports a failure and keeps going', () => {
    vi.useFakeTimers();
    database = openDatabase(':memory:');
    const { context } = database;
    const errors: string[] = [];
    database.close();
    database = null;
    const timer = createReminderTimer({
      context,
      notify: () => undefined,
      reportError: (what) => errors.push(what),
    });
    timer.start();
    vi.advanceTimersByTime(REMINDER_CHECK_MS);
    expect(errors).toEqual(['checking the daily reminder', 'checking the daily reminder']);
    timer.stop();
  });
});

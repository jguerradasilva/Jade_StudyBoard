import { describe, expect, it } from 'vitest';

import { createTestDatabase } from '../../testing/db';
import { ulid } from '../../testing/fixtures';
import { RecordNotFoundError } from '../errors';
import * as tables from '../schema';
import {
  appendStudyLog,
  createStudyItem,
  deleteStudyItem,
  getStudyItem,
  listStudyItems,
  listStudyLogs,
  updateStudyItem,
} from './study';

const NOTE = { text: 'Read chapter 3', color: 'yellow', order: 1, collectionId: null } as const;
const EVENT = {
  title: 'Mock exam',
  date: '2026-12-31',
  time: '09:30',
  durationMinutes: 90,
  kind: 'exam',
  notes: '',
  collectionId: null,
} as const;
const DEVICE = `dev_${ulid(1)}`;

describe('study items (ADR 026)', () => {
  it('creates an item with an id of its own and reads it back by kind', () => {
    const { context } = createTestDatabase();
    const note = createStudyItem(context, 'note', NOTE);
    const event = createStudyItem(context, 'event', EVENT);

    expect(note.id).toMatch(/^item_/);
    expect(note.deletedAt).toBeNull();
    expect(listStudyItems(context, 'note')).toEqual([note]);
    expect(listStudyItems(context, 'event')).toEqual([event]);
    expect(listStudyItems(context, 'page')).toEqual([]);
    // An id of another kind is not found under this one.
    expect(getStudyItem(context, 'event', note.id)).toBeNull();
  });

  it('refuses data that does not fit the kind', () => {
    const { context } = createTestDatabase();
    expect(() => createStudyItem(context, 'event', { ...EVENT, date: '31/12/2026' })).toThrow();
    expect(() => createStudyItem(context, 'event', { ...EVENT, time: '25:00' })).toThrow();
    expect(() =>
      createStudyItem(context, 'page', {
        title: 'Ink',
        text: '',
        // Three numbers: a point without its y.
        strokes: [{ tool: 'pen', color: 'ink', width: 3, points: [1, 2, 3] }],
        order: 1,
        collectionId: null,
      }),
    ).toThrow();
    expect(listStudyItems(context, 'event')).toEqual([]);
  });

  it('updates an item with a later updatedAt even when the clock did not move', () => {
    const { context } = createTestDatabase();
    const note = createStudyItem(context, 'note', NOTE);
    const changed = updateStudyItem(context, 'note', note.id, { ...NOTE, text: 'Read chapter 4' });

    expect(changed.data.text).toBe('Read chapter 4');
    expect(changed.createdAt).toBe(note.createdAt);
    expect(changed.updatedAt > note.updatedAt).toBe(true);
    expect(getStudyItem(context, 'note', note.id)).toEqual(changed);
  });

  it('deletes by marking: the row stays for sync and leaves the lists', () => {
    const { context } = createTestDatabase();
    const note = createStudyItem(context, 'note', NOTE);

    expect(deleteStudyItem(context, 'note', note.id)).toBe(true);
    expect(deleteStudyItem(context, 'note', note.id)).toBe(false);
    expect(listStudyItems(context, 'note')).toEqual([]);
    const stored = getStudyItem(context, 'note', note.id);
    expect(stored?.deletedAt).not.toBeNull();
    expect(stored?.updatedAt).toBe(stored?.deletedAt);
    expect(() => updateStudyItem(context, 'note', note.id, NOTE)).toThrow(RecordNotFoundError);
  });

  it('leaves out a stored row that no longer fits its kind', () => {
    const { context } = createTestDatabase();
    const note = createStudyItem(context, 'note', NOTE);
    context.db
      .insert(tables.studyItems)
      .values({ ...note, id: `item_${ulid(99)}`, data: { colour: 'teal' } })
      .run();
    expect(listStudyItems(context, 'note')).toEqual([note]);
  });
});

describe('study logs (ADR 026)', () => {
  it('appends logs and lists them by kind, oldest first', () => {
    const { context } = createTestDatabase();
    const later = appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 25, collectionId: null },
      deviceId: DEVICE,
      at: '2026-12-19T11:00:00.000Z',
    });
    const earlier = appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 50, collectionId: null },
      deviceId: DEVICE,
      at: '2026-12-19T09:00:00.000Z',
    });

    expect(earlier.id).toMatch(/^log_/);
    expect(listStudyLogs(context, 'pomodoro')).toEqual([earlier, later]);
    expect(listStudyLogs(context, 'exam')).toEqual([]);
  });

  it('refuses a log that does not fit its kind', () => {
    const { context } = createTestDatabase();
    expect(() =>
      appendStudyLog(context, {
        kind: 'pomodoro',
        data: { minutes: 0, collectionId: null },
        deviceId: DEVICE,
      }),
    ).toThrow();
  });

  it('cannot be changed or removed: the database refuses both', () => {
    const { context } = createTestDatabase();
    appendStudyLog(context, {
      kind: 'pomodoro',
      data: { minutes: 25, collectionId: null },
      deviceId: DEVICE,
    });
    expect(() => context.db.update(tables.studyLogs).set({ at: 'x' }).run()).toThrow(/append-only/);
    expect(() => context.db.delete(tables.studyLogs).run()).toThrow(/append-only/);
  });
});

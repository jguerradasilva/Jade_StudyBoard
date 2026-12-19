import { describe, expect, it } from 'vitest';

import { RecordNotFoundError } from '../db/errors';
import { getStudyItem, listStudyItems } from '../db/repositories/study';
import { createTestDatabase } from '../testing/db';
import { createNote, deleteNote, listNotes, MAX_NOTE_LENGTH, moveNote, updateNote } from './notes';

function board(texts: string[] = []) {
  const test = createTestDatabase();
  // Each new note goes first: made in reverse, the board reads in the order given.
  const notes = [...texts].reverse().map((text) => createNote(test.context, { text }));
  const texted = () => listNotes(test.context).map((note) => note.text);
  const idOf = (text: string) => {
    const note = notes.find((entry) => entry.text === text);
    if (!note) throw new Error(`no note ${text}`);
    return note.id;
  };
  return { ...test, texted, idOf };
}

describe('sticky notes', () => {
  it('puts a new note first, yellow and empty unless told otherwise', () => {
    const { context } = board();
    const first = createNote(context);
    expect(first).toMatchObject({ text: '', color: 'yellow', collectionId: null });
    createNote(context, { text: 'Read chapter 3', color: 'blue' });
    expect(listNotes(context)).toMatchObject([
      { text: 'Read chapter 3', color: 'blue' },
      { id: first.id },
    ]);
  });

  it('changes the text and the colour, and leaves an unchanged note alone', () => {
    const { context, clock } = board();
    const note = createNote(context, { text: 'Draft' });
    clock.advance(1000);
    expect(updateNote(context, note.id, { text: 'Draft' }).updatedAt).toBe(note.updatedAt);
    const changed = updateNote(context, note.id, { text: 'Final', color: 'pink' });
    expect(changed).toMatchObject({ text: 'Final', color: 'pink' });
    expect(changed.updatedAt > note.updatedAt).toBe(true);
  });

  it('refuses a text that is too long and a note that is gone', () => {
    const { context } = board();
    const note = createNote(context);
    expect(() => updateNote(context, note.id, { text: 'x'.repeat(MAX_NOTE_LENGTH + 1) })).toThrow();
    expect(deleteNote(context, note.id)).toBe(true);
    expect(deleteNote(context, note.id)).toBe(false);
    expect(() => updateNote(context, note.id, { text: 'late' })).toThrow(RecordNotFoundError);
    expect(listNotes(context)).toEqual([]);
    // The row stays, marked, so the deletion reaches the other device.
    expect(getStudyItem(context, 'note', note.id)?.deletedAt).not.toBeNull();
  });

  it('moves a note to any place, writing only that note', () => {
    const { context, texted, idOf, clock } = board(['A', 'B', 'C', 'D']);
    expect(texted()).toEqual(['A', 'B', 'C', 'D']);
    const before = new Map(
      listStudyItems(context, 'note').map((item) => [item.id, item.updatedAt]),
    );
    clock.advance(1000);

    expect(moveNote(context, idOf('D'), 0).map((note) => note.text)).toEqual(['D', 'A', 'B', 'C']);
    expect(moveNote(context, idOf('A'), 3).map((note) => note.text)).toEqual(['D', 'B', 'C', 'A']);
    expect(moveNote(context, idOf('C'), 1).map((note) => note.text)).toEqual(['D', 'C', 'B', 'A']);
    // Past the end is the end; where it already is, nothing happens.
    expect(moveNote(context, idOf('D'), 99).map((note) => note.text)).toEqual(['C', 'B', 'A', 'D']);
    expect(moveNote(context, idOf('B'), 1).map((note) => note.text)).toEqual(['C', 'B', 'A', 'D']);

    const after = new Map(listStudyItems(context, 'note').map((item) => [item.id, item.updatedAt]));
    expect(after.get(idOf('B'))).toBe(before.get(idOf('B')));
    expect(() => moveNote(context, 'item_missing', 0)).toThrow(RecordNotFoundError);
  });

  it('numbers the notes again when two have no room left between them', () => {
    const { context, texted, idOf } = board(['A', 'B', 'C']);
    // Moving a note between the same two neighbours halves the gap each time.
    for (let turn = 0; turn < 60; turn += 1) {
      moveNote(context, idOf(turn % 2 === 0 ? 'C' : 'B'), 1);
    }
    expect(texted()).toEqual(['A', 'B', 'C']);
    const orders = listStudyItems(context, 'note')
      .map((item) => item.data.order)
      .sort((a, b) => a - b);
    const gaps = orders.slice(1).map((order, index) => order - (orders[index] ?? 0));
    expect(gaps).toHaveLength(2);
    expect(Math.min(...gaps)).toBeGreaterThan(1e-7);
  });
});

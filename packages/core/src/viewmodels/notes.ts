// Sticky notes (MVP 4, ADR 025): short coloured notes on the board, kept as study items
// (ADR 026) so they reach the other device. Both apps list, write and move them through here.
import {
  createStudyItem,
  deleteStudyItem,
  getStudyItem,
  listStudyItems,
  updateStudyItem,
} from '../db/repositories/study';
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { STUDY_LIMITS, type NoteColor, type StudyItemOf } from '../schema/study';

export interface StickyNote {
  id: string;
  text: string;
  color: NoteColor;
  collectionId: string | null;
  updatedAt: string;
}

export const DEFAULT_NOTE_COLOR: NoteColor = 'yellow';
export const MAX_NOTE_LENGTH = STUDY_LIMITS.maxNoteLength;

/** Two notes closer than this in `order` are numbered again, before halving runs out of digits. */
const MIN_GAP = 1e-6;

function viewOf(item: StudyItemOf<'note'>): StickyNote {
  return {
    id: item.id,
    text: item.data.text,
    color: item.data.color,
    collectionId: item.data.collectionId,
    updatedAt: item.updatedAt,
  };
}

function ordered(context: DbContext): StudyItemOf<'note'>[] {
  // Two devices can give two notes the same place: the id settles it the same way on both.
  return listStudyItems(context, 'note').sort(
    (a, b) => a.data.order - b.data.order || (a.id < b.id ? -1 : 1),
  );
}

/** The notes on the board, first to last. */
export function listNotes(context: DbContext): StickyNote[] {
  return ordered(context).map(viewOf);
}

/** A new note, placed first on the board. Throws a `ZodError` for a text that is too long. */
export function createNote(
  context: DbContext,
  input: { text?: string; color?: NoteColor; collectionId?: string | null } = {},
): StickyNote {
  const first = ordered(context)[0];
  return viewOf(
    createStudyItem(context, 'note', {
      text: input.text ?? '',
      color: input.color ?? DEFAULT_NOTE_COLOR,
      order: first ? first.data.order - 1 : 0,
      collectionId: input.collectionId ?? null,
    }),
  );
}

/**
 * Changes the text, the colour or the collection of a note. Throws `RecordNotFoundError` when
 * the note is gone and a `ZodError` for a text that is too long.
 */
export function updateNote(
  context: DbContext,
  id: string,
  patch: { text?: string; color?: NoteColor; collectionId?: string | null },
): StickyNote {
  const existing = getStudyItem(context, 'note', id);
  if (!existing || existing.deletedAt !== null) throw new RecordNotFoundError('study_items', id);
  const data = {
    ...existing.data,
    ...(patch.text === undefined ? {} : { text: patch.text }),
    ...(patch.color === undefined ? {} : { color: patch.color }),
    ...(patch.collectionId === undefined ? {} : { collectionId: patch.collectionId }),
  };
  // Nothing new: the note keeps its `updatedAt`, so it does not win a merge it has no part in.
  if (
    data.text === existing.data.text &&
    data.color === existing.data.color &&
    data.collectionId === existing.data.collectionId
  ) {
    return viewOf(existing);
  }
  return viewOf(updateStudyItem(context, 'note', id, data));
}

/**
 * Moves a note to a place on the board, counted from 0 among the other notes. Only the moved
 * note is written, unless the notes around the place have run out of room between them.
 */
export function moveNote(context: DbContext, id: string, toIndex: number): StickyNote[] {
  const all = ordered(context);
  const moved = all.find((note) => note.id === id);
  if (!moved) throw new RecordNotFoundError('study_items', id);
  const others = all.filter((note) => note.id !== id);
  const index = Math.max(0, Math.min(Math.trunc(toIndex), others.length));
  if (all[index]?.id === id) return all.map(viewOf);

  const before = others[index - 1]?.data.order;
  const after = others[index]?.data.order;
  if (before !== undefined && after !== undefined && after - before < MIN_GAP) {
    const next = [...others.slice(0, index), moved, ...others.slice(index)];
    next.forEach((note, position) => {
      if (note.data.order !== position) {
        updateStudyItem(context, 'note', note.id, { ...note.data, order: position });
      }
    });
    return listNotes(context);
  }
  const order =
    before === undefined
      ? (after ?? 0) - 1
      : after === undefined
        ? before + 1
        : (before + after) / 2;
  updateStudyItem(context, 'note', id, { ...moved.data, order });
  return listNotes(context);
}

/** Takes a note off the board. Returns false when it was already gone. */
export function deleteNote(context: DbContext, id: string): boolean {
  return deleteStudyItem(context, 'note', id);
}

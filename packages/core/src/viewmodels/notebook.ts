// The notebook (MVP 4, ADR 029): pages of typed text with ink over it, kept as study items
// (ADR 026) so they reach the other device. Both apps list, open and save pages through here.
import {
  createStudyItem,
  deleteStudyItem,
  getStudyItem,
  listStudyItems,
  updateStudyItem,
} from '../db/repositories/study';
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { coreMessages } from '../i18n';
import { STUDY_LIMITS, type Stroke, type StudyItemOf } from '../schema/study';

export interface NotebookPage {
  id: string;
  title: string;
  text: string;
  strokes: Stroke[];
  collectionId: string | null;
  updatedAt: string;
}

/** A page as the list of pages shows it. */
export interface PageSummary {
  id: string;
  title: string;
  /** The first written line, cut short. Empty for a page without text. */
  preview: string;
  hasInk: boolean;
  updatedAt: string;
}

export const MAX_PAGE_TITLE_LENGTH = STUDY_LIMITS.maxTitleLength;
export const MAX_PAGE_TEXT_LENGTH = STUDY_LIMITS.maxPageTextLength;

const PREVIEW_LENGTH = 80;

function pageOf(item: StudyItemOf<'page'>): NotebookPage {
  return {
    id: item.id,
    title: item.data.title,
    text: item.data.text,
    strokes: item.data.strokes,
    collectionId: item.data.collectionId,
    updatedAt: item.updatedAt,
  };
}

function summaryOf(item: StudyItemOf<'page'>): PageSummary {
  const line = item.data.text.split('\n').find((candidate) => candidate.trim() !== '') ?? '';
  const trimmed = line.trim();
  return {
    id: item.id,
    title: item.data.title,
    preview: trimmed.length > PREVIEW_LENGTH ? `${trimmed.slice(0, PREVIEW_LENGTH - 1)}…` : trimmed,
    hasInk: item.data.strokes.length > 0,
    updatedAt: item.updatedAt,
  };
}

function ordered(context: DbContext): StudyItemOf<'page'>[] {
  // Two devices can give two pages the same place: the id settles it the same way on both.
  return listStudyItems(context, 'page').sort(
    (a, b) => a.data.order - b.data.order || (a.id < b.id ? -1 : 1),
  );
}

/** A title as it is stored: without the space around it, never empty. */
function titleOf(typed: string | undefined): string {
  const title = (typed ?? '').trim();
  return title === '' ? coreMessages().study.untitledPage : title;
}

function sameStrokes(a: readonly Stroke[], b: readonly Stroke[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((stroke, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      stroke.tool === other.tool &&
      stroke.color === other.color &&
      stroke.width === other.width &&
      stroke.points.length === other.points.length &&
      stroke.points.every((value, at) => value === other.points[at])
    );
  });
}

/** The pages of the notebook, first to last. */
export function listPages(context: DbContext): PageSummary[] {
  return ordered(context).map(summaryOf);
}

/** A page with its text and ink, or null when it is gone. */
export function getPage(context: DbContext, id: string): NotebookPage | null {
  const item = getStudyItem(context, 'page', id);
  return item && item.deletedAt === null ? pageOf(item) : null;
}

/** A new empty page, placed last. Throws a `ZodError` for a title that is too long. */
export function createPage(
  context: DbContext,
  input: { title?: string; collectionId?: string | null } = {},
): NotebookPage {
  const pages = ordered(context);
  const last = pages[pages.length - 1];
  return pageOf(
    createStudyItem(context, 'page', {
      title: titleOf(input.title),
      text: '',
      strokes: [],
      order: last ? last.data.order + 1 : 0,
      collectionId: input.collectionId ?? null,
    }),
  );
}

/**
 * Saves what changed on a page: its title, its text or its ink. Throws `RecordNotFoundError`
 * when the page is gone and a `ZodError` for a text, a title or ink beyond the limits.
 */
export function savePage(
  context: DbContext,
  id: string,
  patch: { title?: string; text?: string; strokes?: Stroke[] },
): NotebookPage {
  const existing = getStudyItem(context, 'page', id);
  if (!existing || existing.deletedAt !== null) throw new RecordNotFoundError('study_items', id);
  const data = {
    ...existing.data,
    ...(patch.title === undefined ? {} : { title: titleOf(patch.title) }),
    ...(patch.text === undefined ? {} : { text: patch.text }),
    ...(patch.strokes === undefined ? {} : { strokes: patch.strokes }),
  };
  // Nothing new: the page keeps its `updatedAt`, so it does not win a merge it has no part in.
  if (
    data.title === existing.data.title &&
    data.text === existing.data.text &&
    sameStrokes(data.strokes, existing.data.strokes)
  ) {
    return pageOf(existing);
  }
  return pageOf(updateStudyItem(context, 'page', id, data));
}

/** Takes a page out of the notebook. Returns false when it was already gone. */
export function deletePage(context: DbContext, id: string): boolean {
  return deleteStudyItem(context, 'page', id);
}

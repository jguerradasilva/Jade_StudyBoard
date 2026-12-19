import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { RecordNotFoundError } from '../db/errors';
import { getStudyItem } from '../db/repositories/study';
import type { Stroke } from '../schema/study';
import { createTestDatabase } from '../testing/db';
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  MAX_PAGE_TEXT_LENGTH,
  savePage,
} from './notebook';

const stroke: Stroke = { tool: 'pen', color: 'blue', width: 6, points: [10, 10, 200, 40] };

describe('notebook pages', () => {
  it('adds an empty page at the end, with a title of its own when none is given', () => {
    const { context } = createTestDatabase();
    const first = createPage(context);
    expect(first).toMatchObject({ title: 'Untitled page', text: '', strokes: [] });
    createPage(context, { title: '  Subnetting  ' });
    expect(listPages(context).map((page) => page.title)).toEqual(['Untitled page', 'Subnetting']);
  });

  it('lists a page by its first written line and says whether it has ink', () => {
    const { context } = createTestDatabase();
    const page = createPage(context, { title: 'OSI model' });
    savePage(context, page.id, {
      text: '\n  \nSeven layers, top to bottom\nmore',
      strokes: [stroke],
    });
    expect(listPages(context)).toMatchObject([
      { id: page.id, title: 'OSI model', preview: 'Seven layers, top to bottom', hasInk: true },
    ]);
    savePage(context, page.id, { text: 'x'.repeat(200), strokes: [] });
    const [summary] = listPages(context);
    expect(summary?.preview).toHaveLength(80);
    expect(summary?.preview.endsWith('…')).toBe(true);
    expect(summary?.hasInk).toBe(false);
  });

  it('saves the title, the text and the ink, each on its own', () => {
    const { context } = createTestDatabase();
    const page = createPage(context, { title: 'Draft' });
    savePage(context, page.id, { text: 'Typed' });
    savePage(context, page.id, { strokes: [stroke] });
    savePage(context, page.id, { title: 'Final' });
    expect(getPage(context, page.id)).toMatchObject({
      title: 'Final',
      text: 'Typed',
      strokes: [stroke],
    });
  });

  it('keeps a title when the user clears it', () => {
    const { context } = createTestDatabase();
    const page = createPage(context, { title: 'Named' });
    expect(savePage(context, page.id, { title: '   ' }).title).toBe('Untitled page');
  });

  it('leaves an unchanged page alone, so it does not win a merge it has no part in', () => {
    const { context, clock } = createTestDatabase();
    const page = savePage(context, createPage(context, { title: 'Same' }).id, {
      text: 'Text',
      strokes: [stroke],
    });
    clock.advance(1000);
    const again = savePage(context, page.id, {
      title: 'Same',
      text: 'Text',
      strokes: [{ ...stroke, points: [...stroke.points] }],
    });
    expect(again.updatedAt).toBe(page.updatedAt);
    const changed = savePage(context, page.id, { strokes: [{ ...stroke, color: 'red' }] });
    expect(changed.updatedAt > page.updatedAt).toBe(true);
  });

  it('refuses what is beyond the limits and leaves the page as it was', () => {
    const { context } = createTestDatabase();
    const page = createPage(context);
    expect(() =>
      savePage(context, page.id, { text: 'x'.repeat(MAX_PAGE_TEXT_LENGTH + 1) }),
    ).toThrow(ZodError);
    expect(() =>
      savePage(context, page.id, { strokes: [{ ...stroke, points: [1, 2, 3] }] }),
    ).toThrow(ZodError);
    expect(getPage(context, page.id)).toMatchObject({ text: '', strokes: [] });
  });

  it('takes a page out of the notebook and keeps the row for the sync', () => {
    const { context } = createTestDatabase();
    const page = createPage(context);
    expect(deletePage(context, page.id)).toBe(true);
    expect(deletePage(context, page.id)).toBe(false);
    expect(listPages(context)).toEqual([]);
    expect(getPage(context, page.id)).toBeNull();
    expect(getStudyItem(context, 'page', page.id)?.deletedAt).not.toBeNull();
    expect(() => savePage(context, page.id, { text: 'late' })).toThrow(RecordNotFoundError);
  });
});

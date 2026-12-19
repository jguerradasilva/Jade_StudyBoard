import { captureFromText } from '@jade/core';
import { describe, expect, it } from 'vitest';

import { dropCapture, extrasOf, holdCapture, pendingCapture } from './pending';
import { captureNotes, draftedText, sentence, sourceChangedText } from './present';

function capture() {
  const result = captureFromText({
    text: 'A review log records the rating you gave and the time of the review.',
    capturedAt: '2026-12-19T09:00:00.000Z',
  });
  if (!result.ok) throw new Error(result.error);
  return result.capture;
}

describe('pending capture', () => {
  it('holds one capture at a time and drops only the one asked for', () => {
    const first = holdCapture({
      collectionId: 'col_1',
      capture: capture(),
      screenshot: null,
      sourceChangedCount: 0,
    });
    const second = holdCapture({
      collectionId: 'col_1',
      capture: capture(),
      screenshot: null,
      sourceChangedCount: 0,
    });
    expect(pendingCapture()?.id).toBe(second.id);
    dropCapture(first.id);
    expect(pendingCapture()?.id).toBe(second.id);
    dropCapture(second.id);
    expect(pendingCapture()).toBeNull();
  });

  it('offers the screenshot only when there is one, and never image bytes', () => {
    const held = holdCapture({
      collectionId: 'col_1',
      capture: capture(),
      screenshot: { base64: 'AAAA', width: 10, height: 20 },
      sourceChangedCount: 0,
    });
    expect(extrasOf(held)).toEqual({
      availableImageIds: [],
      screenshot: { mode: 'visible', count: 1 },
    });
    expect(extrasOf({ ...held, screenshot: null, sourceChangedCount: 0 }).screenshot).toBeNull();
  });
});

describe('import words', () => {
  it('turns a core error into a sentence', () => {
    expect(sentence('the page could not be read: no text')).toBe(
      'The page could not be read: no text.',
    );
  });

  it('says that images are not sent from the phone', () => {
    const page = capture();
    expect(captureNotes(page)).toEqual(page.problems);
    const withImage = { ...page, images: [{ ...({} as (typeof page.images)[number]) }] };
    expect(captureNotes(withImage).at(-1)).toMatch(/^1 image is on the page/);
  });

  it('sums up what came back from a draft request', () => {
    expect(
      draftedText({
        ok: true,
        captureId: 'cap_1',
        draftCount: 3,
        rejectedCount: 1,
        unverifiedCount: 2,
        fallbackUsed: true,
      }),
    ).toBe(
      '3 drafts to review. 2 excerpts were not found on the page: check them. 1 card was left out: a check failed. Another model answered: the chosen one declined.',
    );
    expect(sourceChangedText(0)).toBeNull();
    expect(sourceChangedText(2)).toBe(
      'This page changed: 2 saved cards quote text that is not on it any more. They are marked in their collection.',
    );
  });
});

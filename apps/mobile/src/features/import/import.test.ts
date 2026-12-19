import { captureFromText } from '@jade/core';
import { describe, expect, it } from 'vitest';

import { dropCapture, extrasOf, holdCapture, pendingCapture } from './pending';
import { captureNotes, draftedText, sentence } from './present';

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
    const first = holdCapture({ collectionId: 'col_1', capture: capture(), screenshot: null });
    const second = holdCapture({ collectionId: 'col_1', capture: capture(), screenshot: null });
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
    });
    expect(extrasOf(held)).toEqual({
      availableImageIds: [],
      screenshot: { mode: 'visible', count: 1 },
    });
    expect(extrasOf({ ...held, screenshot: null }).screenshot).toBeNull();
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
        sourceChangedCount: 0,
      }),
    ).toBe(
      '3 drafts to review. 2 excerpts were not found on the page: check them. 1 card was left out: a check failed. Another model answered: the chosen one declined.',
    );
    expect(
      draftedText({
        ok: true,
        captureId: 'cap_1',
        draftCount: 1,
        rejectedCount: 0,
        unverifiedCount: 0,
        fallbackUsed: false,
        sourceChangedCount: 1,
      }),
    ).toBe(
      '1 draft to review. This page changed: 1 saved card quotes text that is not on it any more. They are marked in the collection.',
    );
  });
});

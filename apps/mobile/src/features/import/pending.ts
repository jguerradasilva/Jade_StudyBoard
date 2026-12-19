// The capture waiting for review: from the browser or the paste box to the review screen. It
// lives in memory only, as on the desktop: nothing is stored until drafts come back.
import type { CapturedPage, CaptureExtras } from '@jade/core';

export interface PendingCapture {
  /** Tells one capture from the next, so a screen can see that the one it showed was replaced. */
  id: number;
  collectionId: string;
  capture: CapturedPage;
  /** The visible area of the page, as a JPEG in base64, when the user asked for it. */
  screenshot: { base64: string; width: number; height: number } | null;
  /** Saved cards from this page whose excerpt was not on it when it was read (ADR 020). */
  sourceChangedCount: number;
}

let pending: PendingCapture | null = null;
let nextId = 1;

export function holdCapture(input: Omit<PendingCapture, 'id'>): PendingCapture {
  pending = { ...input, id: nextId };
  nextId += 1;
  return pending;
}

export function pendingCapture(): PendingCapture | null {
  return pending;
}

export function dropCapture(id: number): void {
  if (pending?.id === id) pending = null;
}

/** What the phone holds besides the text: no image bytes, and the screenshot if there is one. */
export function extrasOf(held: PendingCapture): CaptureExtras {
  return {
    availableImageIds: [],
    screenshot: held.screenshot === null ? null : { mode: 'visible', count: 1 },
  };
}

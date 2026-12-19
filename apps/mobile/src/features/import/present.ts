// The words of the import screens, kept apart from the components so they can be tested.
import type { CapturedPage, DraftCreateResult } from '@jade/core';

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** Turns a capture error of core ("the page could not be read: …") into a sentence. */
export function sentence(text: string): string {
  const trimmed = text.trim().replace(/\.$/, '');
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}.`;
}

/** What the capture itself could not read, so the user is not surprised by the cards. */
export function captureNotes(capture: CapturedPage): string[] {
  const notes = [...capture.problems];
  if (capture.images.length > 0) {
    notes.push(
      `${plural(capture.images.length, 'image is', 'images are')} on the page. The phone does not send images yet: keep the screenshot for what they show.`,
    );
  }
  return notes;
}

/** What came back from a draft request, in one line. */
/** Said when a page is read and saved cards of it quote text that is gone (ADR 020). */
export function sourceChangedText(count: number): string | null {
  if (count === 0) return null;
  return `This page changed: ${plural(count, 'saved card quotes', 'saved cards quote')} text that is not on it any more. They are marked in their collection.`;
}

export function draftedText(result: Extract<DraftCreateResult, { ok: true }>): string {
  const parts = [`${plural(result.draftCount, 'draft', 'drafts')} to review.`];
  if (result.unverifiedCount > 0) {
    parts.push(
      `${plural(result.unverifiedCount, 'excerpt was', 'excerpts were')} not found on the page: check ${result.unverifiedCount === 1 ? 'it' : 'them'}.`,
    );
  }
  if (result.rejectedCount > 0) {
    parts.push(
      `${plural(result.rejectedCount, 'card was', 'cards were')} left out: a check failed.`,
    );
  }
  if (result.fallbackUsed) parts.push('Another model answered: the chosen one declined.');
  return parts.join(' ');
}

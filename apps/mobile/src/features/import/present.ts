// The words of the import screens, kept apart from the components so they can be tested.
import type { CapturedPage, DraftCreateResult } from '@jade/core';
import { t } from '../../i18n';

/** Turns a capture error of core ("the page could not be read: …") into a sentence. */
export function sentence(text: string): string {
  const trimmed = text.trim().replace(/\.$/, '');
  return `${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}.`;
}

/** What the capture itself could not read, so the user is not surprised by the cards. */
export function captureNotes(capture: CapturedPage): string[] {
  const notes = [...capture.problems];
  if (capture.images.length > 0) {
    notes.push(t().importNotes.imagesNotSent(capture.images.length));
  }
  return notes;
}

/** What came back from a draft request, in one line. */
/** Said when a page is read and saved cards of it quote text that is gone (ADR 020). */
export function sourceChangedText(count: number): string | null {
  if (count === 0) return null;
  return t().importNotes.sourceChanged(count);
}

export function draftedText(result: Extract<DraftCreateResult, { ok: true }>): string {
  const text = t().importNotes;
  const parts = [text.drafted(result.draftCount)];
  if (result.unverifiedCount > 0) parts.push(text.unverified(result.unverifiedCount));
  if (result.rejectedCount > 0) parts.push(text.rejected(result.rejectedCount));
  if (result.fallbackUsed) parts.push(text.fallback);
  return parts.join(' ');
}

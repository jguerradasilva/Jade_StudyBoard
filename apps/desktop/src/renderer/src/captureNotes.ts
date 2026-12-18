// What the Create panel says under the captured parts.
import type { CaptureOutcome, DraftOptions } from '../../shared/capture';
import { plural } from './text';

/** What could not be captured or will not be sent, so the user is not surprised by the cards. */
export function captureNotes(
  outcome: CaptureOutcome,
  kept: ReadonlySet<string>,
  options: DraftOptions | null,
): string[] {
  // What the capture itself could not read: a page cut short, a frame that failed, images left out.
  const notes: string[] = [...outcome.capture.problems];
  const unread = outcome.images.filter((image) => image.problem !== null).length;
  if (unread > 0) {
    notes.push(
      `${plural(unread, 'image', 'images')} could not be read and ${unread === 1 ? 'is' : 'are'} not listed.`,
    );
  }
  if (!outcome.screenshotsComplete) {
    notes.push('The page is very long: the screenshot does not reach its end.');
  }
  if (options) {
    const keptImages = outcome.parts.filter(
      (part) => part.kind === 'image' && kept.has(part.id),
    ).length;
    if (keptImages > options.maxImages) {
      notes.push(`Only the first ${String(options.maxImages)} kept images are sent.`);
    }
    if (kept.has('screenshot') && outcome.screenshots.length > options.maxScreenshots) {
      notes.push(
        `Only the first ${String(options.maxScreenshots)} parts of the screenshot are sent.`,
      );
    }
  }
  return notes;
}

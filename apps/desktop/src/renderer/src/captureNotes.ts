// What the Create panel says under the captured parts.
import type { CaptureOutcome, DraftOptions } from '../../shared/capture';
import { t } from './i18n';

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
    notes.push(t().captureNotes.imagesUnread(unread));
  }
  if (!outcome.screenshotsComplete) {
    notes.push(t().captureNotes.screenshotShort);
  }
  if (options) {
    const keptImages = outcome.parts.filter(
      (part) => part.kind === 'image' && kept.has(part.id),
    ).length;
    if (keptImages > options.maxImages) {
      notes.push(t().captureNotes.onlyImages(options.maxImages));
    }
    if (kept.has('screenshot') && outcome.screenshots.length > options.maxScreenshots) {
      notes.push(t().captureNotes.onlyScreenshots(options.maxScreenshots));
    }
  }
  return notes;
}

import { describe, expect, it } from 'vitest';

import type { CaptureOutcome, DraftOptions } from '../../shared/capture';
import { captureNotes } from './captureNotes';

const OPTIONS: DraftOptions = {
  defaultCardCount: 10,
  cardCount: { min: 1, max: 30 },
  optionsPerCard: { min: 2, max: 6 },
  maxFocusLength: 500,
  maxImages: 2,
  maxScreenshots: 1,
};

function outcome(changes: Partial<CaptureOutcome> = {}): CaptureOutcome {
  return {
    pendingId: 'pending-1',
    capture: {
      version: 1,
      kind: 'page',
      url: 'https://example.com/lesson',
      title: 'Lesson',
      lang: 'en',
      capturedAt: '2026-01-01T00:00:00.000Z',
      frames: [],
      images: [],
      problems: [],
    },
    parts: [],
    images: [],
    screenshots: [],
    screenshotsComplete: true,
    durationMs: 1,
    sourceChangedCount: 0,
    ...changes,
  };
}

describe('captureNotes', () => {
  it('says nothing when the whole page was read', () => {
    expect(captureNotes(outcome(), new Set(), OPTIONS)).toEqual([]);
  });

  it('passes on what the capture itself could not read', () => {
    const base = outcome();
    const notes = captureNotes(
      outcome({
        capture: {
          ...base.capture,
          problems: [
            '1 embedded frame(s) could not be read.',
            'The page is very long: its text was cut.',
          ],
        },
      }),
      new Set(),
      OPTIONS,
    );
    expect(notes).toEqual([
      '1 embedded frame(s) could not be read.',
      'The page is very long: its text was cut.',
    ]);
  });

  it('adds the screenshot that stopped short and the kept parts that will not be sent', () => {
    const image = (id: string) => ({ id, kind: 'image' as const });
    const notes = captureNotes(
      outcome({
        screenshotsComplete: false,
        parts: [image('image:0'), image('image:1'), image('image:2')] as CaptureOutcome['parts'],
        screenshots: [{}, {}] as CaptureOutcome['screenshots'],
      }),
      new Set(['image:0', 'image:1', 'image:2', 'screenshot']),
      OPTIONS,
    );
    expect(notes).toEqual([
      'The page is very long: the screenshot does not reach its end.',
      'Only the first 2 kept images are sent.',
      'Only the first 1 parts of the screenshot are sent.',
    ]);
  });
});

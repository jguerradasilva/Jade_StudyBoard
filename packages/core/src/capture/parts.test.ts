import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { capturedPageSchema, captureFromText } from './capture';
import { toPromptText } from './linearize';
import {
  DEFAULT_KEPT_IMAGES,
  defaultKeptParts,
  listCaptureParts,
  selectCaptureParts,
} from './parts';

const lesson = capturedPageSchema.parse(
  JSON.parse(
    readFileSync(new URL('../claude/prompts/reference/pages/lesson.json', import.meta.url), 'utf8'),
  ),
);
const ALL_IMAGES = lesson.images.map((image) => image.id);

describe('listCaptureParts', () => {
  it('groups the page into text, hidden content, frames, images, screenshot and furniture', () => {
    const parts = listCaptureParts(lesson, {
      availableImageIds: [2, 6],
      screenshot: { mode: 'visible', count: 1 },
    });
    expect(parts.map((part) => [part.id, part.kind, part.keptByDefault])).toEqual([
      ['text', 'text', true],
      ['hidden-text', 'hidden-text', true],
      ['frame:1', 'frame', true],
      ['image:2', 'image', true],
      ['image:6', 'image', true],
      ['screenshot', 'screenshot', false],
      ['furniture', 'furniture', false],
    ]);
    const byId = new Map(parts.map((part) => [part.id, part]));
    expect(byId.get('text')?.label).toBe('Page text');
    expect(byId.get('text')?.preview).toMatch(/^Prompt caching basics · /);
    expect(byId.get('hidden-text')?.detail).toMatch(/^10 blocks/);
    expect(byId.get('frame:1')?.detail).toMatch(/^embed\.example · \d+ words$/);
    expect(byId.get('image:2')).toMatchObject({
      label: 'Wide diagram of the request prefix',
      detail: 'image',
      imageId: 2,
    });
    expect(byId.get('image:6')).toMatchObject({ label: 'Image 6', detail: 'drawing' });
    expect(byId.get('furniture')?.detail).toBe('2 blocks · navigation');
  });

  it('lists only images the app has bytes for, and no screenshot it did not take', () => {
    const parts = listCaptureParts(lesson);
    expect(parts.some((part) => part.kind === 'image' || part.kind === 'screenshot')).toBe(false);
    expect(
      listCaptureParts(lesson, { screenshot: { mode: 'full', count: 0 } }).some(
        (part) => part.kind === 'screenshot',
      ),
    ).toBe(false);
  });

  it('keeps a whole-page screenshot by default: the user asked for it', () => {
    const parts = listCaptureParts(lesson, { screenshot: { mode: 'full', count: 4 } });
    const screenshot = parts.find((part) => part.kind === 'screenshot');
    expect(screenshot).toMatchObject({ detail: 'whole page · 4 parts', keptByDefault: true });
    expect(defaultKeptParts(parts)).toContain('screenshot');
  });

  it('keeps by default no more images than one request carries', () => {
    const many = {
      ...lesson,
      images: Array.from({ length: DEFAULT_KEPT_IMAGES + 5 }, (_, index) => ({
        ...lesson.images[1],
        id: index + 1,
        sourceUrl: `https://course.example/figure-${String(index + 1)}.png`,
      })),
    };
    const parts = listCaptureParts(capturedPageSchema.parse(many), {
      availableImageIds: many.images.map((image) => image.id),
    });
    const images = parts.filter((part) => part.kind === 'image');
    expect(images).toHaveLength(DEFAULT_KEPT_IMAGES + 5);
    expect(images.filter((part) => part.keptByDefault)).toHaveLength(DEFAULT_KEPT_IMAGES);
  });

  it('describes pasted text as one part', () => {
    const pasted = captureFromText({
      text: 'First paragraph.\n\nSecond paragraph.',
      capturedAt: '2026-12-18T10:00:00.000Z',
    });
    if (!pasted.ok) throw new Error(pasted.error);
    expect(listCaptureParts(pasted.capture)).toEqual([
      {
        id: 'text',
        kind: 'text',
        label: 'Text',
        detail: '4 words',
        preview: 'First paragraph. · Second paragraph.',
        imageId: null,
        keptByDefault: true,
      },
    ]);
  });
});

describe('selectCaptureParts', () => {
  const extras = { availableImageIds: ALL_IMAGES, screenshot: { mode: 'full', count: 3 } } as const;

  it('with the default parts, drops the furniture and nothing else', () => {
    const parts = listCaptureParts(lesson, extras);
    const selection = selectCaptureParts(lesson, defaultKeptParts(parts), extras);
    expect(selection.includeChrome).toBe(false);
    expect(selection.includeScreenshot).toBe(true);
    expect(selection.imageIds).toEqual(ALL_IMAGES);
    const blocks = selection.capture.frames.flatMap((frame) => frame.blocks);
    expect(blocks).toHaveLength(32 + 3 - 2);
    expect(blocks.some((block) => block.role === 'navigation' || block.role === 'footer')).toBe(
      false,
    );
    expect(capturedPageSchema.safeParse(selection.capture).success).toBe(true);
  });

  it('cuts hidden content and keeps each image next to the text it followed', () => {
    const selection = selectCaptureParts(lesson, ['text', 'image:2', 'frame:1'], extras);
    const main = selection.capture.frames[0];
    expect(main?.blocks.every((block) => !block.hidden && block.role === 'main')).toBe(true);
    // The embedded frame keeps its visible text only: its hidden block went with the hidden part.
    expect(selection.capture.frames[1]?.blocks.map((block) => block.hidden)).toEqual([
      false,
      false,
    ]);
    expect(selection.imageIds).toEqual([2]);
    expect(selection.includeScreenshot).toBe(false);

    // The image stays right after the heading it followed, although blocks before it were cut.
    const image = selection.capture.images[0];
    expect(main?.blocks[(image?.afterBlock ?? 0) - 1]?.text).toBe('Images');
    const text = toPromptText(selection.capture, { attachedImageIds: new Set([2]) });
    expect(text).toContain('## Images\n[image 2: Wide diagram of the request prefix]\nSpacer');
    expect(text).not.toContain('[hidden]');
  });

  it('keeps the furniture when asked and says the prompt must include it', () => {
    const selection = selectCaptureParts(lesson, ['furniture'], extras);
    expect(selection.includeChrome).toBe(true);
    expect(selection.capture.frames[0]?.blocks.map((block) => block.role)).toEqual([
      'navigation',
      'footer',
    ]);
    expect(selection.capture.images).toEqual([]);
  });

  it('ignores ids that name no part of this capture', () => {
    const selection = selectCaptureParts(
      lesson,
      ['image:99', 'frame:7', 'screenshot', 'image:3', 'constructor'],
      { availableImageIds: [2] },
    );
    expect(selection.imageIds).toEqual([]);
    expect(selection.includeScreenshot).toBe(false);
    expect(selection.capture.frames.flatMap((frame) => frame.blocks)).toEqual([]);
  });

  it('does not change the capture it was given', () => {
    const before = JSON.stringify(lesson);
    selectCaptureParts(lesson, ['text'], extras);
    expect(JSON.stringify(lesson)).toBe(before);
  });
});

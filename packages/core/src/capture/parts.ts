// The parts of a capture the user can keep or cut before drafting (F9): the page text, content
// that was hidden, embedded frames, page furniture, each image and the screenshot. Both apps
// list the same parts and send the same selection.
import type { CapturedImage, CapturedPage } from './capture';
import { isChrome, selectImagesForDraft } from './linearize';
import type { Block } from './payload';
import { coreMessages } from '../i18n/index';

/** Images kept by default: as many as one draft request carries. */
export const DEFAULT_KEPT_IMAGES = 20;

export type CapturePartKind =
  'text' | 'hidden-text' | 'frame' | 'furniture' | 'image' | 'screenshot';

export interface CapturePart {
  /** Stable for a capture: `text`, `hidden-text`, `frame:1`, `furniture`, `image:3`, `screenshot`. */
  id: string;
  kind: CapturePartKind;
  label: string;
  /** A few words on what the part is and how much of it there is. */
  detail: string;
  /** The start of the text, so the user can tell what they are keeping. */
  preview: string;
  /** For an image part: the id of the image in the capture. */
  imageId: number | null;
  keptByDefault: boolean;
}

/** What the app holds besides the capture itself. Core never sees the bytes. */
export interface CaptureExtras {
  /** Images whose bytes the app has. An image without bytes cannot be sent and is not listed. */
  availableImageIds?: readonly number[];
  /** The screenshot taken with the capture, if any. */
  screenshot?: { mode: 'visible' | 'full'; count: number } | null;
}

const PREVIEW_LENGTH = 160;

function partIdOf(block: Block, frame: { index: number; isMain: boolean }): string {
  if (isChrome(block.role)) return 'furniture';
  if (block.hidden) return 'hidden-text';
  return frame.isMain ? 'text' : `frame:${String(frame.index)}`;
}

function wordCount(blocks: readonly Block[]): number {
  return blocks.reduce((sum, block) => sum + block.text.split(/\s+/).filter(Boolean).length, 0);
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

function previewOf(blocks: readonly Block[]): string {
  const text = blocks
    .map((block) => block.text)
    .join(' · ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1).trimEnd()}…` : text;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function listedImages(capture: CapturedPage, extras: CaptureExtras): CapturedImage[] {
  const available = new Set(extras.availableImageIds ?? []);
  return selectImagesForDraft(capture, Number.POSITIVE_INFINITY).filter((image) =>
    available.has(image.id),
  );
}

/** The parts of a capture, in the order the screens list them. Empty parts are left out. */
export function listCaptureParts(capture: CapturedPage, extras: CaptureExtras = {}): CapturePart[] {
  const groups = new Map<string, Block[]>();
  for (const frame of capture.frames) {
    for (const block of frame.blocks) {
      const id = partIdOf(block, frame);
      const group = groups.get(id);
      if (group) group.push(block);
      else groups.set(id, [block]);
    }
  }

  const parts: CapturePart[] = [];
  const text = groups.get('text');
  if (text) {
    parts.push({
      id: 'text',
      kind: 'text',
      label: capture.kind === 'page' ? 'Page text' : 'Text',
      detail: plural(wordCount(text), 'word', 'words'),
      preview: previewOf(text),
      imageId: null,
      keptByDefault: true,
    });
  }
  const hidden = groups.get('hidden-text');
  if (hidden) {
    parts.push({
      id: 'hidden-text',
      kind: 'hidden-text',
      label: coreMessages().capture.hidden,
      detail: `${plural(hidden.length, 'block', 'blocks')} · flip cards, tabs, closed panels`,
      preview: previewOf(hidden),
      imageId: null,
      keptByDefault: true,
    });
  }
  for (const frame of capture.frames) {
    const blocks = groups.get(`frame:${String(frame.index)}`);
    if (!blocks || frame.isMain) continue;
    const host = hostOf(frame.url);
    parts.push({
      id: `frame:${String(frame.index)}`,
      kind: 'frame',
      label: coreMessages().capture.embedded,
      detail: [host, plural(wordCount(blocks), 'word', 'words')].filter(Boolean).join(' · '),
      preview: previewOf(blocks),
      imageId: null,
      keptByDefault: true,
    });
  }
  listedImages(capture, extras).forEach((image, position) => {
    const drawn = image.kind === 'svg' || image.kind === 'canvas';
    parts.push({
      id: `image:${String(image.id)}`,
      kind: 'image',
      label: image.alt?.trim() || coreMessages().capture.image(image.id),
      detail: [drawn ? 'drawing' : 'image', image.hidden ? 'hidden' : '']
        .filter(Boolean)
        .join(' · '),
      preview: '',
      imageId: image.id,
      keptByDefault: position < DEFAULT_KEPT_IMAGES,
    });
  });
  const screenshot = extras.screenshot;
  if (screenshot && screenshot.count > 0) {
    parts.push({
      id: 'screenshot',
      kind: 'screenshot',
      label: coreMessages().capture.screenshot,
      detail:
        screenshot.mode === 'full'
          ? `whole page · ${plural(screenshot.count, 'part', 'parts')}`
          : 'visible area',
      preview: '',
      imageId: null,
      // Asked for on purpose when it is the whole page; the visible area comes with every capture.
      keptByDefault: screenshot.mode === 'full',
    });
  }
  const furniture = groups.get('furniture');
  if (furniture) {
    parts.push({
      id: 'furniture',
      kind: 'furniture',
      label: coreMessages().capture.menus,
      detail: `${plural(furniture.length, 'block', 'blocks')} · navigation`,
      preview: previewOf(furniture),
      imageId: null,
      keptByDefault: false,
    });
  }
  return parts;
}

export function defaultKeptParts(parts: readonly CapturePart[]): string[] {
  return parts.filter((part) => part.keptByDefault).map((part) => part.id);
}

export interface CaptureSelection {
  /** The capture with only the kept text and images. This is what is drafted from and stored. */
  capture: CapturedPage;
  /** Ids of the kept images, in page order. */
  imageIds: number[];
  includeScreenshot: boolean;
  /** Page furniture was kept, so the prompt must include it. */
  includeChrome: boolean;
}

/**
 * Cuts a capture down to the parts the user kept. Ids that name no part are ignored, so a list
 * made for another capture cannot add anything.
 */
export function selectCaptureParts(
  capture: CapturedPage,
  keptPartIds: Iterable<string>,
  extras: CaptureExtras = {},
): CaptureSelection {
  const parts = listCaptureParts(capture, extras);
  const wanted = new Set(keptPartIds);
  const kept = new Set(parts.filter((part) => wanted.has(part.id)).map((part) => part.id));
  const keptImages = new Set(
    parts
      .filter((part) => part.kind === 'image' && kept.has(part.id))
      .map((part) => part.imageId)
      .filter((id): id is number => id !== null),
  );

  /** For each frame: how many kept blocks come before each original position. */
  const keptBefore = new Map<number, number[]>();
  const frames = capture.frames.map((frame) => {
    const counts: number[] = [0];
    const blocks = frame.blocks.filter((block) => {
      const keep = kept.has(partIdOf(block, frame));
      counts.push((counts.at(-1) ?? 0) + (keep ? 1 : 0));
      return keep;
    });
    keptBefore.set(frame.index, counts);
    return { ...frame, blocks };
  });
  const images = capture.images
    .filter((image) => keptImages.has(image.id))
    .map((image) => {
      const counts = keptBefore.get(image.frame) ?? [0];
      const position = Math.min(image.afterBlock, counts.length - 1);
      return { ...image, afterBlock: counts[position] ?? 0 };
    });

  return {
    capture: { ...capture, frames, images },
    imageIds: images.map((image) => image.id),
    includeScreenshot: kept.has('screenshot'),
    includeChrome: kept.has('furniture'),
  };
}

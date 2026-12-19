// A capture: what was read from a page (or pasted), in the form the app stores and drafts from.
import { z } from 'zod';

import { timestampSchema } from '../schema/common';
import {
  attributeTextSchema,
  BLOCK_ROLES,
  blockSchema,
  CAPTURE_LIMITS,
  extractedImageSchema,
  parseFrameExtraction,
  type Block,
  type ExtractedImage,
} from './payload';
import { coreMessages } from '../i18n/index';

/** An image found in the page. The bytes are fetched and kept by the app, not stored here. */
export const capturedImageSchema = z.strictObject({
  /** Number of the image in the capture, from 1. The prompt refers to it as "[image N]". */
  id: z.number().int().min(1),
  /** Index of the frame the image is in. */
  frame: z.number().int().min(0),
  kind: extractedImageSchema.shape.kind,
  alt: z.string().max(1000).nullable(),
  /** Address of the image when it is an http(s) one. Inline images have none. */
  sourceUrl: z.string().max(8000).nullable(),
  hidden: z.boolean(),
  role: z.enum(BLOCK_ROLES),
  heading: z.string().max(300).nullable(),
  afterBlock: z.number().int().min(0),
  lazy: z.boolean(),
});

export const capturedFrameSchema = z.strictObject({
  index: z.number().int().min(0),
  isMain: z.boolean(),
  url: z.string().max(8000),
  blocks: z.array(blockSchema).max(CAPTURE_LIMITS.maxBlocks),
  attributeTexts: z.array(attributeTextSchema).max(CAPTURE_LIMITS.maxAttributeTexts),
});

export const capturedPageSchema = z.strictObject({
  version: z.literal(1),
  /** A page read in the capture browser, text pasted by the user, or content shared by an app. */
  kind: z.enum(['page', 'paste', 'share']),
  /** Null for pasted text. */
  url: z.string().max(8000).nullable(),
  title: z.string().max(2000),
  lang: z.string().max(60).nullable(),
  capturedAt: timestampSchema,
  frames: z.array(capturedFrameSchema).min(1).max(CAPTURE_LIMITS.maxFrames),
  images: z.array(capturedImageSchema).max(CAPTURE_LIMITS.maxImages),
  /** What could not be read, in words for the user (a frame that failed, a page cut short). */
  problems: z.array(z.string().max(300)).max(100),
});

export type CapturedImage = z.infer<typeof capturedImageSchema>;
export type CapturedFrame = z.infer<typeof capturedFrameSchema>;
export type CapturedPage = z.infer<typeof capturedPageSchema>;

/** What the app needs to get the bytes of an image: its address, or its place in the page. */
export interface ImageSource {
  id: number;
  frame: number;
  kind: ExtractedImage['kind'];
  /** An http(s) or data address, or null when the image can only be cut from the rendered page. */
  src: string | null;
  rect: ExtractedImage['rect'];
  hidden: boolean;
}

export type CaptureResult =
  { ok: true; capture: CapturedPage; imageSources: ImageSource[] } | { ok: false; error: string };

/** One frame as the host saw it. `raw` is whatever the extraction script returned there. */
export interface FrameInput {
  /** Address of the frame as the browser reports it, not as the page says. */
  url: string;
  isMain: boolean;
  raw: unknown;
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function textLength(blocks: readonly Block[]): number {
  return blocks.reduce((sum, block) => sum + block.text.length, 0);
}

/**
 * Builds a capture from what the extraction script returned in each frame of the page.
 * Every frame result is validated here. A frame that fails is left out and reported in
 * `problems`; a main frame that fails makes the whole capture fail.
 */
export function assembleCapture(input: {
  capturedAt: string;
  frames: readonly FrameInput[];
}): CaptureResult {
  const mainFrames = input.frames.filter((frame) => frame.isMain);
  const main = mainFrames[0];
  if (!main || mainFrames.length > 1) {
    return { ok: false, error: 'a capture needs exactly one main frame' };
  }
  const mainParsed = parseFrameExtraction(main.raw);
  if (!mainParsed.ok)
    return { ok: false, error: `the page could not be read: ${mainParsed.error}` };

  const problems: string[] = [];
  const frames: CapturedFrame[] = [];
  const images: CapturedImage[] = [];
  const imageSources: ImageSource[] = [];
  let chars = 0;
  let failedFrames = 0;
  let droppedFrames = 0;
  let droppedImages = 0;

  // The main frame first, then the others in the order the host listed them.
  const ordered = [main, ...input.frames.filter((frame) => !frame.isMain)];
  for (const [position, frame] of ordered.entries()) {
    const parsed = frame === main ? mainParsed : parseFrameExtraction(frame.raw);
    if (!parsed.ok) {
      failedFrames += 1;
      continue;
    }
    const extraction = parsed.value;
    // Frames with nothing to read (ads, trackers, players) are not part of the capture.
    if (frame !== main && extraction.blocks.length === 0 && extraction.images.length === 0)
      continue;
    const size = textLength(extraction.blocks);
    if (frames.length >= CAPTURE_LIMITS.maxFrames || chars + size > CAPTURE_LIMITS.maxChars) {
      droppedFrames += 1;
      continue;
    }
    chars += size;
    if (extraction.stats.truncated) {
      problems.push(
        frame === main ? coreMessages().capture.pageCut : coreMessages().capture.frameCut,
      );
    }
    const index = position;
    frames.push({
      index,
      isMain: frame === main,
      url: frame.url.slice(0, 8000),
      blocks: extraction.blocks,
      attributeTexts: extraction.attributeTexts,
    });
    for (const image of extraction.images) {
      if (images.length >= CAPTURE_LIMITS.maxImages) {
        droppedImages += 1;
        continue;
      }
      const id = images.length + 1;
      const httpSource = image.src !== null && isHttpUrl(image.src) && image.src.length <= 8000;
      images.push({
        id,
        frame: index,
        kind: image.kind,
        alt: image.alt,
        sourceUrl: httpSource ? image.src : null,
        hidden: image.hidden,
        role: image.role,
        heading: image.heading,
        afterBlock: Math.min(image.afterBlock, extraction.blocks.length),
        lazy: image.lazy,
      });
      imageSources.push({
        id,
        frame: index,
        kind: image.kind,
        src: image.src,
        rect: image.rect,
        hidden: image.hidden,
      });
    }
  }

  if (failedFrames > 0) {
    problems.push(`${String(failedFrames)} embedded frame(s) could not be read.`);
  }
  if (droppedFrames > 0) {
    problems.push(
      `${String(droppedFrames)} embedded frame(s) were left out: the page is too large.`,
    );
  }
  if (droppedImages > 0) {
    problems.push(`${String(droppedImages)} image(s) were left out: the page has too many.`);
  }

  const mainExtraction = mainParsed.value;
  const capture = capturedPageSchema.safeParse({
    version: 1,
    kind: 'page',
    url: main.url.slice(0, 8000),
    title: mainExtraction.title.trim() || main.url.slice(0, 200),
    lang: mainExtraction.lang,
    capturedAt: input.capturedAt,
    frames,
    images,
    problems,
  });
  if (!capture.success) return { ok: false, error: 'the page could not be read' };
  return { ok: true, capture: capture.data, imageSources };
}

/**
 * A capture made from text the user pasted (F8) or that another app shared, so that drafting has
 * one input form. Paragraphs are split on blank lines.
 */
export function captureFromText(input: {
  text: string;
  capturedAt: string;
  kind?: 'paste' | 'share';
  title?: string;
  url?: string | null;
}): CaptureResult {
  if (input.text.length > CAPTURE_LIMITS.maxCharsPerFrame) {
    return { ok: false, error: coreMessages().capture.paste.tooLong };
  }
  const paragraphs = input.text
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0);
  // Refused instead of cut short: a draft from part of the text would look complete.
  if (paragraphs.length > CAPTURE_LIMITS.maxBlocks) {
    return { ok: false, error: coreMessages().capture.paste.tooManyParagraphs };
  }
  const blocks: Block[] = paragraphs.map((text) => ({
    kind: 'text',
    tag: 'p',
    role: 'main',
    hidden: false,
    hiddenReason: null,
    heading: null,
    level: null,
    text,
  }));
  if (blocks.length === 0) return { ok: false, error: coreMessages().capture.paste.noText };
  const kind = input.kind ?? 'paste';
  const url = input.url ?? null;
  const capture = capturedPageSchema.safeParse({
    version: 1,
    kind,
    url,
    title:
      input.title?.trim() ||
      (kind === 'paste' ? coreMessages().pastedText : coreMessages().sharedText),
    lang: null,
    capturedAt: input.capturedAt,
    frames: [{ index: 0, isMain: true, url: url ?? '', blocks, attributeTexts: [] }],
    images: [],
    problems: [],
  });
  if (!capture.success) return { ok: false, error: coreMessages().capture.paste.unreadable };
  return { ok: true, capture: capture.data, imageSources: [] };
}

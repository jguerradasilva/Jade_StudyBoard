// Captures the page shown in the capture browser: the text of every frame, its images and,
// when asked, screenshots. Runs in the main process. Nothing here clicks or types in the page:
// it reads the DOM, scrolls to take screenshots and puts the scroll position back (ADR 004).
import {
  assembleCapture,
  buildExtractExpression,
  buildOutlineExpression,
  type CourseReadResult,
  type CapturedPage,
  type Clock,
  type FrameInput,
  type ImageSource,
} from '@jade/core';
import { nativeImage, type NativeImage, type WebContents, type WebFrameMain } from 'electron';

import type { CapturedImageInfo, ScreenshotInfo, ScreenshotMode } from '../../shared/capture';
import { decodeDataUrl, fitSize, readLimited, sliceTile, visiblePart } from './geometry';
import type { PageCaptureResult, PageOutlineResult, StoredImage } from './service';
import { isWebUrl } from '@jade/core';
import { mainMessages } from '../messages';

const FRAME_TIMEOUT_MS = 15_000;
const IMAGE_TIMEOUT_MS = 15_000;
/** Larger downloads are dropped: no image of a lesson needs more. */
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
/** GIF and WebP cannot be resized here; small ones are kept as they are. */
const MAX_KEPT_ORIGINAL_BYTES = 4 * 1024 * 1024;
/** Bytes are fetched for the first images only; the rest are listed without bytes. */
const MAX_FETCHED_IMAGES = 60;
const MAX_TILES = 30;
const JPEG_QUALITY = 82;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Runs code in a frame of the page. The value comes from the page: never trust its shape. */
function runInFrame(frame: WebFrameMain, code: string, label: string): Promise<unknown> {
  return withTimeout(frame.executeJavaScript(code, false), FRAME_TIMEOUT_MS, label);
}

interface PageMetrics {
  scrollX: number;
  scrollY: number;
  viewportWidth: number;
  viewportHeight: number;
  pageHeight: number;
}

function toNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

async function pageMetrics(mainFrame: WebFrameMain): Promise<PageMetrics> {
  const raw = await runInFrame(
    mainFrame,
    `(() => {
      const root = document.documentElement;
      const body = document.body;
      return [
        Math.round(window.scrollX),
        Math.round(window.scrollY),
        window.innerWidth,
        window.innerHeight,
        Math.max(root.scrollHeight, body ? body.scrollHeight : 0),
      ];
    })()`,
    'Reading the page size',
  );
  const values: unknown[] = Array.isArray(raw) ? raw : [];
  return {
    scrollX: Math.max(0, toNumber(values[0])),
    scrollY: Math.max(0, toNumber(values[1])),
    viewportWidth: Math.max(1, toNumber(values[2], 1)),
    viewportHeight: Math.max(1, toNumber(values[3], 1)),
    pageHeight: Math.max(1, toNumber(values[4], 1)),
  };
}

/** Scrolls without animation, waits for two painted frames and returns the real position. */
async function scrollTo(mainFrame: WebFrameMain, x: number, y: number) {
  const raw = await runInFrame(
    mainFrame,
    `new Promise((resolve) => {
      window.scrollTo({ left: ${String(Math.round(x))}, top: ${String(Math.round(y))}, behavior: 'instant' });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        resolve([Math.round(window.scrollX), Math.round(window.scrollY)]);
      }));
    })`,
    'Scrolling the page',
  );
  const values: unknown[] = Array.isArray(raw) ? raw : [];
  return { scrollX: toNumber(values[0]), scrollY: toNumber(values[1]) };
}

/** What the extraction script returns in every frame of the page, unread. */
async function extractFrames(contents: WebContents): Promise<FrameInput[]> {
  const code = buildExtractExpression();
  const frames: FrameInput[] = [];
  for (const frame of contents.mainFrame.framesInSubtree) {
    const isMain = frame === contents.mainFrame;
    let raw: unknown = null;
    try {
      raw = await runInFrame(frame, code, 'Reading a frame');
    } catch {
      // Core reports a frame without a result; a main frame without one fails the capture.
    }
    frames.push({ url: frame.url, isMain, raw });
  }
  return frames;
}

function fit(image: NativeImage): NativeImage {
  const size = image.getSize();
  const fitted = fitSize(size);
  return fitted.width === size.width && fitted.height === size.height
    ? image
    : image.resize({ ...fitted, quality: 'best' });
}

function toJpeg(image: NativeImage): StoredImage {
  const fitted = fit(image);
  return { mediaType: 'image/jpeg', bytes: fitted.toJPEG(JPEG_QUALITY), ...fitted.getSize() };
}

interface Fetched {
  bytes: Uint8Array;
  mediaType: string;
  method: 'fetch' | 'data-url';
}

async function fetchImage(contents: WebContents, src: string): Promise<Fetched> {
  if (src.startsWith('data:')) {
    const decoded = decodeDataUrl(src);
    if (!decoded) throw new Error('unreadable inline image');
    return { ...decoded, method: 'data-url' };
  }
  if (!isWebUrl(src)) throw new Error('not a web address');
  // Through the capture session, with its cookies, so images behind the sign-in are reachable.
  const response = await contents.session.fetch(src, {
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const mediaType = (response.headers.get('content-type') ?? '').split(';')[0] ?? '';
  // The address comes from the page: only something the server calls an image is read.
  if (!mediaType.trim().toLowerCase().startsWith('image/')) throw new Error('not an image');
  if (Number(response.headers.get('content-length') ?? 0) > MAX_IMAGE_BYTES) {
    throw new Error('image is too large');
  }
  // Read in pieces: a response that does not say its length stops at the limit too.
  const { bytes, complete } = await readLimited(response, MAX_IMAGE_BYTES);
  if (!complete) throw new Error('image is too large');
  return { bytes, mediaType: mediaType.trim().toLowerCase(), method: 'fetch' };
}

/** Fetched bytes as a file the Claude API accepts, with a long edge of at most 1568 px. */
function normalize(fetched: Fetched): StoredImage {
  const { bytes, mediaType } = fetched;
  const decoded = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (!decoded.isEmpty()) {
    const fitted = fit(decoded);
    if (fitted === decoded && (mediaType === 'image/png' || mediaType === 'image/jpeg')) {
      return { mediaType, bytes, ...decoded.getSize() };
    }
    return mediaType === 'image/jpeg'
      ? { mediaType, bytes: fitted.toJPEG(88), ...fitted.getSize() }
      : { mediaType: 'image/png', bytes: fitted.toPNG(), ...fitted.getSize() };
  }
  if (
    (mediaType === 'image/gif' || mediaType === 'image/webp') &&
    bytes.length <= MAX_KEPT_ORIGINAL_BYTES
  ) {
    return { mediaType, bytes, width: null, height: null };
  }
  throw new Error('the image format cannot be used');
}

/** Cuts an element out of the rendered page. Only for visible content of the main frame. */
async function clipFromPage(
  contents: WebContents,
  rect: ImageSource['rect'],
): Promise<{ image: StoredImage; partial: boolean }> {
  const metrics = await pageMetrics(contents.mainFrame);
  const targetY = Math.max(0, rect.y - Math.max(0, (metrics.viewportHeight - rect.height) / 2));
  const position = await scrollTo(contents.mainFrame, Math.max(0, rect.x - 16), targetY);
  await sleep(80);
  // Only what is inside the viewport: when the page cannot scroll far enough, the rest of the
  // element is left out instead of cutting what is next to it.
  const visible = visiblePart(
    {
      x: rect.x - position.scrollX,
      y: rect.y - position.scrollY,
      width: rect.width,
      height: rect.height,
    },
    { width: metrics.viewportWidth, height: metrics.viewportHeight },
  );
  if (!visible || visible.width < 8 || visible.height < 8) {
    throw new Error('the element is outside the visible page');
  }
  const { x: left, y: top, width, height } = visible;
  const shot = await contents.capturePage({
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  });
  if (shot.isEmpty()) throw new Error('empty screenshot');
  const fitted = fit(shot);
  return {
    image: { mediaType: 'image/png', bytes: fitted.toPNG(), ...fitted.getSize() },
    partial: width < rect.width - 1 || height < rect.height - 1,
  };
}

async function captureImages(contents: WebContents, sources: readonly ImageSource[]) {
  const images: CapturedImageInfo[] = [];
  const imageData = new Map<number, StoredImage>();
  const bySource = new Map<string, number>();

  for (const [position, source] of sources.entries()) {
    const info: CapturedImageInfo = {
      id: source.id,
      mediaType: null,
      width: null,
      height: null,
      byteLength: 0,
      method: null,
      partial: false,
      duplicateOf: null,
      problem: null,
    };
    images.push(info);
    if (position >= MAX_FETCHED_IMAGES) {
      info.problem = mainMessages().tooManyImages;
      continue;
    }
    const original = source.src === null ? undefined : bySource.get(source.src);
    const first =
      original === undefined ? undefined : images.find((entry) => entry.id === original);
    if (first) {
      Object.assign(info, { ...first, id: source.id, duplicateOf: first.id });
      continue;
    }

    let stored: StoredImage | null = null;
    const problems: string[] = [];
    if (source.src !== null && (source.kind === 'img' || source.kind === 'video')) {
      try {
        const fetched = await fetchImage(contents, source.src);
        stored = normalize(fetched);
        info.method = fetched.method;
      } catch (error) {
        problems.push(messageOf(error));
      }
    }
    if (!stored) {
      // Frame 0 is the main frame; a clip is cut from the screenshot of the top-level page.
      if (source.frame !== 0) problems.push('inside an embedded frame');
      else if (source.hidden) problems.push('not shown on the page');
      else {
        try {
          const clipped = await clipFromPage(contents, source.rect);
          stored = clipped.image;
          info.method = 'clip';
          info.partial = clipped.partial;
        } catch (error) {
          problems.push(messageOf(error));
        }
      }
    }
    if (!stored) {
      info.problem = mainMessages().imageUnreadable(problems.join('; '));
      continue;
    }
    info.mediaType = stored.mediaType;
    info.width = stored.width;
    info.height = stored.height;
    info.byteLength = stored.bytes.length;
    imageData.set(source.id, stored);
    if (source.src !== null) bySource.set(source.src, source.id);
  }
  return { images, imageData };
}

/** The whole page as viewport-sized tiles, top to bottom, with no overlap and no gap. */
async function captureTiles(contents: WebContents) {
  const metrics = await pageMetrics(contents.mainFrame);
  const screenshots: ScreenshotInfo[] = [];
  const screenshotData: StoredImage[] = [];
  let y = 0;
  while (y < metrics.pageHeight && screenshots.length < MAX_TILES) {
    const position = await scrollTo(contents.mainFrame, 0, y);
    await sleep(60);
    let shot = await contents.capturePage();
    if (shot.isEmpty()) break;
    const size = shot.getSize();
    const scale = size.height / metrics.viewportHeight;
    const { skip, rows } = sliceTile({
      wantedY: y,
      scrollY: position.scrollY,
      viewportHeight: metrics.viewportHeight,
      pageHeight: metrics.pageHeight,
    });
    if (rows <= 0) break;
    if (skip > 0 || rows < metrics.viewportHeight) {
      shot = shot.crop({
        x: 0,
        y: Math.round(skip * scale),
        width: size.width,
        height: Math.max(1, Math.round(rows * scale)),
      });
    }
    const stored = toJpeg(shot);
    screenshotData.push(stored);
    screenshots.push({
      index: screenshots.length + 1,
      width: stored.width ?? 0,
      height: stored.height ?? 0,
      byteLength: stored.bytes.length,
      pageY: y,
      pageRows: rows,
    });
    y += rows;
  }
  return { screenshots, screenshotData, complete: y >= metrics.pageHeight };
}

/** Captures the page that `contents` shows. The view has to be on screen for screenshots. */
export async function capturePage(
  contents: WebContents,
  options: { screenshot: ScreenshotMode; clock: Clock },
): Promise<PageCaptureResult> {
  const startedAt = options.clock.now();
  const url = contents.getURL();
  if (!isWebUrl(url)) return { ok: false, message: mainMessages().openPageFirst };

  let before: PageMetrics;
  try {
    before = await pageMetrics(contents.mainFrame);
  } catch {
    return { ok: false, message: mainMessages().pageNoAnswer };
  }

  let screenshots: ScreenshotInfo[] = [];
  let screenshotData: StoredImage[] = [];
  let screenshotsComplete = true;
  const problems: string[] = [];
  try {
    if (options.screenshot === 'visible') {
      const shot = await contents.capturePage();
      if (shot.isEmpty()) throw new Error('empty screenshot');
      const stored = toJpeg(shot);
      screenshotData = [stored];
      screenshots = [
        {
          index: 1,
          width: stored.width ?? 0,
          height: stored.height ?? 0,
          byteLength: stored.bytes.length,
          pageY: null,
          pageRows: null,
        },
      ];
    }

    const assembled = assembleCapture({
      capturedAt: startedAt.toISOString(),
      frames: await extractFrames(contents),
    });
    if (!assembled.ok) {
      return { ok: false, message: mainMessages().cannotCapture(assembled.error) };
    }

    const { images, imageData } = await captureImages(contents, assembled.imageSources);

    if (options.screenshot === 'full') {
      try {
        const tiles = await captureTiles(contents);
        screenshots = tiles.screenshots;
        screenshotData = tiles.screenshotData;
        screenshotsComplete = tiles.complete;
        if (!tiles.complete) problems.push(mainMessages().screenshotPartial);
      } catch {
        screenshotsComplete = false;
        problems.push(mainMessages().screenshotFailed);
      }
    }

    if (contents.getURL() !== url) {
      return { ok: false, message: mainMessages().pageChanged };
    }
    const capture: CapturedPage = {
      ...assembled.capture,
      problems: [...assembled.capture.problems, ...problems].slice(0, 100),
    };
    return {
      ok: true,
      capture,
      images,
      imageData,
      screenshots,
      screenshotData,
      screenshotsComplete,
      durationMs: options.clock.now().getTime() - startedAt.getTime(),
    };
  } catch (error) {
    return { ok: false, message: mainMessages().cannotCaptureBecause(messageOf(error)) };
  } finally {
    // Clips and tiles scroll the page: put it back where the user had it.
    await scrollTo(contents.mainFrame, before.scrollX, before.scrollY).catch(() => undefined);
  }
}

/**
 * Reads the text of the page, for a course run (ADR 034). Unlike a capture it fetches no image
 * and takes no screenshot, so the page is not scrolled.
 */
export async function readPageText(
  contents: WebContents,
  options: { clock: Clock },
): Promise<CourseReadResult> {
  const url = contents.getURL();
  if (!isWebUrl(url)) return { ok: false, message: mainMessages().openPageFirst };
  try {
    const assembled = assembleCapture({
      capturedAt: options.clock.now().toISOString(),
      frames: await extractFrames(contents),
    });
    if (!assembled.ok) {
      return { ok: false, message: mainMessages().cannotCapture(assembled.error) };
    }
    if (contents.getURL() !== url) return { ok: false, message: mainMessages().pageChanged };
    return { ok: true, capture: assembled.capture };
  } catch (error) {
    return { ok: false, message: mainMessages().cannotCaptureBecause(messageOf(error)) };
  }
}

/** Runs the outline script in the main frame of the page. Core reads what comes back. */
export async function readPageOutline(contents: WebContents): Promise<PageOutlineResult> {
  const url = contents.getURL();
  if (!isWebUrl(url)) return { ok: false, message: mainMessages().openPageFirst };
  try {
    const raw = await runInFrame(contents.mainFrame, buildOutlineExpression(), 'Reading the page');
    return { ok: true, url, raw };
  } catch (error) {
    return { ok: false, message: mainMessages().courseOutlineFailed(messageOf(error)) };
  }
}

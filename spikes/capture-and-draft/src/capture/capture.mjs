// Capture of the page shown in the capture view: text of every frame, images and screenshots.
// Runs in the Electron main process. Nothing here clicks or types in the page; it only reads the
// DOM, scrolls to take screenshots and puts the scroll position back.
import { nativeImage } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toPromptText } from '../shared/linearize.mjs';
import { parseFrameExtraction } from '../shared/payload-schema.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const EXTRACT_SOURCE = readFileSync(path.join(here, '../extract/extract.js'), 'utf8')
  .trim()
  .replace(/;$/, '');

export const MAX_IMAGE_EDGE = 1568;
const API_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_KEPT_ORIGINAL_BYTES = 4 * 1024 * 1024;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${String(ms)} ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

function slugify(text) {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'page'
  );
}

function timestamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '');
}

/** Downscales to a long edge of MAX_IMAGE_EDGE. Returns the same image when it is small enough. */
function fitImage(image) {
  const { width, height } = image.getSize();
  const longEdge = Math.max(width, height);
  if (longEdge <= MAX_IMAGE_EDGE) return image;
  const scale = MAX_IMAGE_EDGE / longEdge;
  return image.resize({
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    quality: 'best',
  });
}

async function runInFrame(frame, code, label, ms = 15000) {
  return withTimeout(frame.executeJavaScript(code, false), ms, label);
}

async function pageMetrics(mainFrame) {
  return runInFrame(
    mainFrame,
    `(() => {
      const root = document.documentElement;
      const body = document.body;
      return {
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollHeight: Math.max(root.scrollHeight, body ? body.scrollHeight : 0),
      };
    })()`,
    'page metrics',
  );
}

/** Scrolls without animation, waits for two frames to be painted and returns the real position. */
async function scrollTo(mainFrame, x, y) {
  return runInFrame(
    mainFrame,
    `new Promise((resolve) => {
      window.scrollTo({ left: ${String(Math.round(x))}, top: ${String(Math.round(y))}, behavior: 'instant' });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        resolve({ scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) });
      }));
    })`,
    'scroll',
  );
}

async function extractFrames(webContents) {
  const code = `(${EXTRACT_SOURCE})({})`;
  const frames = [];
  const all = webContents.mainFrame.framesInSubtree;
  for (const [index, frame] of all.entries()) {
    const entry = {
      index,
      isMain: frame === webContents.mainFrame,
      url: frame.url,
      origin: frame.origin,
      error: null,
      result: null,
    };
    try {
      const raw = await runInFrame(frame, code, `extraction in frame ${String(index)}`);
      const parsed = parseFrameExtraction(raw);
      if (parsed.ok) entry.result = parsed.value;
      else entry.error = parsed.error;
    } catch (error) {
      entry.error = error instanceof Error ? error.message : String(error);
    }
    frames.push(entry);
  }
  return frames;
}

function decodeDataUrl(src) {
  const match = /^data:([^;,]+)((?:;[^;,]+)*),(.*)$/s.exec(src);
  if (!match) return null;
  const isBase64 = match[2].split(';').includes('base64');
  const bytes = isBase64
    ? Buffer.from(match[3], 'base64')
    : Buffer.from(decodeURIComponent(match[3]), 'utf8');
  return { bytes, type: match[1].toLowerCase() };
}

async function fetchImage(captureSession, src) {
  if (src.startsWith('data:')) {
    const decoded = decodeDataUrl(src);
    if (!decoded) throw new Error('unreadable data URL');
    return { ...decoded, method: 'data-url' };
  }
  if (!/^https?:/i.test(src)) throw new Error(`unsupported scheme: ${src.slice(0, 12)}`);
  // The capture session sends its own cookies, so images behind the sign-in are reachable.
  const response = await captureSession.fetch(src, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('image is larger than 15 MB');
  return { bytes, type, method: 'fetch' };
}

/** Turns fetched bytes into a file the Claude API accepts, with a long edge of at most 1568 px. */
function normalizeFetched({ bytes, type }) {
  const decoded = nativeImage.createFromBuffer(bytes);
  if (!decoded.isEmpty()) {
    const fitted = fitImage(decoded);
    const size = fitted.getSize();
    if (fitted === decoded && (type === 'image/png' || type === 'image/jpeg')) {
      return { bytes, type, ...size };
    }
    return type === 'image/jpeg'
      ? { bytes: fitted.toJPEG(88), type: 'image/jpeg', ...size }
      : { bytes: fitted.toPNG(), type: 'image/png', ...size };
  }
  // Electron cannot decode GIF and WebP here. Small ones are kept as they are.
  if ((type === 'image/gif' || type === 'image/webp') && bytes.length <= MAX_KEPT_ORIGINAL_BYTES) {
    return { bytes, type, width: null, height: null };
  }
  throw new Error(`cannot decode ${type || 'unknown type'}`);
}

/** Cuts an element out of the rendered page. Only works for visible content of the main frame. */
async function clipFromPage(webContents, rect) {
  const mainFrame = webContents.mainFrame;
  const metrics = await pageMetrics(mainFrame);
  const targetY = Math.max(0, rect.y - Math.max(0, (metrics.viewportHeight - rect.height) / 2));
  const position = await scrollTo(mainFrame, Math.max(0, rect.x - 16), targetY);
  await sleep(80);
  const left = Math.max(0, rect.x - position.scrollX);
  const top = Math.max(0, rect.y - position.scrollY);
  const width = Math.min(rect.width, metrics.viewportWidth - left);
  const height = Math.min(rect.height, metrics.viewportHeight - top);
  if (width < 8 || height < 8) throw new Error('element is outside the visible page');
  const shot = await webContents.capturePage({
    x: Math.round(left),
    y: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  });
  if (shot.isEmpty()) throw new Error('empty screenshot');
  const fitted = fitImage(shot);
  const partial = width < rect.width - 1 || height < rect.height - 1;
  return { bytes: fitted.toPNG(), type: 'image/png', ...fitted.getSize(), method: 'clip', partial };
}

const EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

async function captureImages({ webContents, frames, outDir, maxImages }) {
  const candidates = [];
  for (const frame of frames) {
    if (!frame.result) continue;
    for (const image of frame.result.images) candidates.push({ frame, image });
  }
  const images = [];
  const seen = new Map();
  mkdirSync(path.join(outDir, 'images'), { recursive: true });

  for (const [position, { frame, image }] of candidates.entries()) {
    const id = position + 1;
    const record = {
      id,
      frame: frame.index,
      kind: image.kind,
      alt: image.alt,
      sourceUrl: image.src && !image.src.startsWith('data:') ? image.src : null,
      hidden: image.hidden,
      role: image.role,
      heading: image.heading,
      afterBlock: image.afterBlock,
      lazy: image.lazy,
      file: null,
      type: null,
      method: null,
      width: null,
      height: null,
      bytes: null,
      partial: false,
      error: null,
    };
    images.push(record);
    if (id > maxImages) {
      record.error = `skipped: over the limit of ${String(maxImages)} images`;
      continue;
    }
    if (record.sourceUrl && seen.has(record.sourceUrl)) {
      Object.assign(record, seen.get(record.sourceUrl), {
        duplicateOf: seen.get(record.sourceUrl).id,
      });
      continue;
    }

    let saved = null;
    const errors = [];
    if (image.src && (image.kind === 'img' || image.kind === 'video')) {
      try {
        const fetched = await fetchImage(webContents.session, image.src);
        saved = { ...normalizeFetched(fetched), method: fetched.method };
      } catch (error) {
        errors.push(`fetch: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (!saved) {
      if (!frame.isMain) errors.push('clip: not available inside an embedded frame');
      else if (image.hidden) errors.push('clip: the element is not rendered');
      else {
        try {
          saved = await clipFromPage(webContents, image.rect);
        } catch (error) {
          errors.push(`clip: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    if (!saved) {
      record.error = errors.join('; ');
      continue;
    }
    const file = `images/${String(id).padStart(3, '0')}.${EXTENSIONS[saved.type] ?? 'bin'}`;
    writeFileSync(path.join(outDir, file), saved.bytes);
    const stored = {
      file,
      type: saved.type,
      method: saved.method,
      width: saved.width,
      height: saved.height,
      bytes: saved.bytes.length,
      partial: Boolean(saved.partial),
    };
    Object.assign(record, stored);
    if (record.sourceUrl) seen.set(record.sourceUrl, { id, ...stored });
  }
  return images;
}

/** Full page as viewport-sized tiles, top to bottom, with no overlap and no gap. */
async function captureTiles({ webContents, outDir, maxTiles }) {
  const mainFrame = webContents.mainFrame;
  const metrics = await pageMetrics(mainFrame);
  const tiles = [];
  mkdirSync(path.join(outDir, 'tiles'), { recursive: true });
  let y = 0;
  while (y < metrics.scrollHeight && tiles.length < maxTiles) {
    const position = await scrollTo(mainFrame, 0, y);
    await sleep(60);
    let shot = await webContents.capturePage();
    const size = shot.getSize();
    const scale = size.height / metrics.viewportHeight;
    // The last scroll stops short of `y`; the part already covered by the previous tile is cut.
    const overlap = Math.max(0, y - position.scrollY);
    const visible = Math.min(metrics.viewportHeight - overlap, metrics.scrollHeight - y);
    if (visible <= 0) break;
    if (overlap > 0 || visible < metrics.viewportHeight) {
      shot = shot.crop({
        x: 0,
        y: Math.round(overlap * scale),
        width: size.width,
        height: Math.max(1, Math.round(visible * scale)),
      });
    }
    const fitted = fitImage(shot);
    const file = `tiles/${String(tiles.length + 1).padStart(2, '0')}.jpg`;
    const bytes = fitted.toJPEG(82);
    writeFileSync(path.join(outDir, file), bytes);
    tiles.push({ file, pageY: y, pageHeight: visible, ...fitted.getSize(), bytes: bytes.length });
    y += visible;
  }
  return { tiles, scrollHeight: metrics.scrollHeight, complete: y >= metrics.scrollHeight };
}

/**
 * Captures the page shown in `view` into a new folder under `resultsDir`.
 * Returns { outDir, capture }.
 */
export async function capturePage({
  view,
  resultsDir,
  tiles = false,
  maxImages = 40,
  maxTiles = 30,
}) {
  const webContents = view.webContents;
  const mainFrame = webContents.mainFrame;
  const startedAt = Date.now();
  const title = webContents.getTitle();
  const outDir = path.join(resultsDir, `${timestamp()}-${slugify(title)}`);
  mkdirSync(outDir, { recursive: true });
  const timings = {};
  const before = await pageMetrics(mainFrame);

  let mark = Date.now();
  const visible = fitImage(await webContents.capturePage());
  writeFileSync(path.join(outDir, 'visible.jpg'), visible.toJPEG(82));
  timings.visibleScreenshotMs = Date.now() - mark;

  mark = Date.now();
  const frames = await extractFrames(webContents);
  timings.extractMs = Date.now() - mark;

  mark = Date.now();
  const images = await captureImages({ webContents, frames, outDir, maxImages });
  timings.imagesMs = Date.now() - mark;

  let tileResult = { tiles: [], scrollHeight: before.scrollHeight, complete: false };
  if (tiles) {
    mark = Date.now();
    tileResult = await captureTiles({ webContents, outDir, maxTiles });
    timings.tilesMs = Date.now() - mark;
  }
  await scrollTo(mainFrame, before.scrollX, before.scrollY);
  timings.totalMs = Date.now() - startedAt;

  const good = frames.filter((frame) => frame.result);
  const sum = (pick) => good.reduce((total, frame) => total + pick(frame.result.stats), 0);
  const capture = {
    version: 1,
    capturedAt: new Date(startedAt).toISOString(),
    url: webContents.getURL(),
    title,
    viewport: { width: before.viewportWidth, height: before.viewportHeight },
    scrollHeight: tileResult.scrollHeight,
    frames,
    images,
    visibleScreenshot: 'visible.jpg',
    tiles: tileResult.tiles,
    tilesComplete: tileResult.complete,
    timings,
    stats: {
      frames: frames.length,
      framesFailed: frames.length - good.length,
      blocks: sum((stats) => stats.blocks),
      chars: sum((stats) => stats.chars),
      hiddenChars: sum((stats) => stats.hiddenChars),
      truncated: good.some((frame) => frame.result.stats.truncated),
      imagesFound: images.length,
      imagesSaved: images.filter((image) => image.file).length,
      tiles: tileResult.tiles.length,
    },
  };
  writeFileSync(path.join(outDir, 'capture.json'), JSON.stringify(capture, null, 2));
  const attached = new Set(images.filter((image) => image.file).map((image) => image.id));
  writeFileSync(
    path.join(outDir, 'text.md'),
    toPromptText(capture, { includeChrome: true, attachedImageIds: attached }) + '\n',
  );
  return { outDir, capture };
}

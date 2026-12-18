// The arithmetic of screenshots and images, kept apart from Electron so it can be tested.

/** The longest edge of an image sent to the Claude API. Larger images are scaled down first. */
export const MAX_IMAGE_EDGE = 1568;

export interface Size {
  width: number;
  height: number;
}

/** The size that fits `maxEdge` on the long edge, keeping the shape. Never scales up. */
export function fitSize(size: Size, maxEdge = MAX_IMAGE_EDGE): Size {
  const longEdge = Math.max(size.width, size.height);
  if (longEdge <= maxEdge) return size;
  const scale = maxEdge / longEdge;
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

export interface TileSlice {
  /** Rows to cut from the top of the screenshot: already covered by the previous tile. */
  skip: number;
  /** Rows of the page this tile adds. Zero or less: the page is covered. */
  rows: number;
}

/**
 * The part of a viewport screenshot that belongs to the tile starting at page row `wantedY`.
 * At the end of a page the browser cannot scroll as far as asked, so the screenshot starts above
 * `wantedY`; the rows above it are in the previous tile already.
 */
export function sliceTile(input: {
  wantedY: number;
  scrollY: number;
  viewportHeight: number;
  pageHeight: number;
}): TileSlice {
  const skip = Math.max(0, input.wantedY - input.scrollY);
  const rows = Math.min(input.viewportHeight - skip, input.pageHeight - input.wantedY);
  return { skip, rows };
}

export interface DecodedDataUrl {
  bytes: Uint8Array;
  mediaType: string;
}

/** The bytes of a `data:` address. Null when it cannot be read. */
export function decodeDataUrl(src: string): DecodedDataUrl | null {
  const match = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s.exec(src);
  if (!match) return null;
  const [, type = '', parameters = '', payload = ''] = match;
  try {
    const bytes = parameters.toLowerCase().split(';').includes('base64')
      ? Buffer.from(payload, 'base64')
      : Buffer.from(decodeURIComponent(payload), 'utf8');
    return { bytes, mediaType: type.trim().toLowerCase() || 'text/plain' };
  } catch {
    return null;
  }
}

export interface Rect extends Size {
  x: number;
  y: number;
}

/**
 * Where the renderer wants the capture browser, clamped to the window. Null when nothing of it
 * would be visible.
 */
export function clampBounds(wanted: Rect, window: Size): Rect | null {
  const x = Math.min(Math.max(0, Math.round(wanted.x)), window.width);
  const y = Math.min(Math.max(0, Math.round(wanted.y)), window.height);
  const width = Math.min(Math.round(wanted.width), window.width - x);
  const height = Math.min(Math.round(wanted.height), window.height - y);
  if (width < 1 || height < 1) return null;
  return { x, y, width, height };
}

/**
 * The part of an element that is inside the viewport, in viewport coordinates. Null when nothing
 * of it is. An element that starts above or left of the viewport loses that part: the cut never
 * reaches what is next to it.
 */
export function visiblePart(element: Rect, viewport: Size): Rect | null {
  const left = Math.max(0, element.x);
  const top = Math.max(0, element.y);
  const right = Math.min(viewport.width, element.x + element.width);
  const bottom = Math.min(viewport.height, element.y + element.height);
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** What `readLimited` needs of a response body. */
export interface ByteSource {
  body: { getReader: () => ByteReader } | null;
}

interface ByteReader {
  read: () => Promise<{ done: boolean; value?: Uint8Array }>;
  cancel: () => Promise<void>;
}

/**
 * Reads a response body piece by piece, up to `maxBytes`, and stops the download there: a
 * response of unknown or endless length never fills the memory. `complete` is false when the
 * body was longer than the limit; `bytes` then holds its first `maxBytes`.
 */
export async function readLimited(
  response: ByteSource,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; complete: boolean }> {
  if (!response.body) return { bytes: new Uint8Array(0), complete: true };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let complete = true;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (length + value.length > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - length));
      length = maxBytes;
      complete = false;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    length += value.length;
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return { bytes, complete };
}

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

// Small pictures of captured images for the capture panel. The panel gets a `data:` address,
// which the content security policy of the app allows for images; the full bytes stay here.
import { nativeImage } from 'electron';

import type { StoredImage } from './service';

const THUMBNAIL_EDGE = 240;
/** A GIF or WebP that cannot be decoded here is shown as it is when it is this small. */
const MAX_RAW_PREVIEW_BYTES = 400_000;

export function thumbnailOf(image: StoredImage): string | null {
  const decoded = nativeImage.createFromBuffer(Buffer.from(image.bytes));
  if (decoded.isEmpty()) {
    if (image.bytes.length > MAX_RAW_PREVIEW_BYTES) return null;
    return `data:${image.mediaType};base64,${Buffer.from(image.bytes).toString('base64')}`;
  }
  const { width, height } = decoded.getSize();
  const scale = Math.min(1, THUMBNAIL_EDGE / Math.max(width, height));
  const small =
    scale < 1
      ? decoded.resize({
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale)),
          quality: 'good',
        })
      : decoded;
  return `data:image/jpeg;base64,${small.toJPEG(78).toString('base64')}`;
}

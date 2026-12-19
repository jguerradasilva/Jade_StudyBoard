// What another app shared with this one (F18), as a start for a new import: a web page to open in
// the capture browser, or text for the paste box. Images and files are not taken: a capture is a
// page or text, and a lone picture has nothing to ground a card on.
import { CAPTURE_LIMITS } from './payload';
import { toWebUrl } from './web-url';

/** One item another app shared, as the platform hands it over. */
export interface SharedItem {
  shareType: string;
  value: string;
  mimeType?: string | null;
}

export type SharedContent =
  | { kind: 'url'; url: string }
  | { kind: 'text'; text: string }
  | { kind: 'none'; reason: 'empty' | 'unsupported' };

/**
 * The start of a new import from what was shared. A lone web address, alone or after a title (as
 * browsers share "Title https://…"), opens that page; any other text goes to the paste box, cut to
 * what one capture holds.
 */
export function readSharedContent(items: readonly SharedItem[]): SharedContent {
  const texts = items
    .filter((item) => item.shareType === 'text' || item.shareType === 'url')
    .map((item) => item.value.trim())
    .filter((value) => value !== '');
  if (texts.length === 0) {
    return { kind: 'none', reason: items.length === 0 ? 'empty' : 'unsupported' };
  }
  const joined = texts.join('\n\n');
  const url = sharedLink(joined);
  if (url !== null) return { kind: 'url', url };
  return { kind: 'text', text: joined.slice(0, CAPTURE_LIMITS.maxCharsPerFrame) };
}

/** The web address of a share that is only a link, or a title line and then a link. */
function sharedLink(text: string): string | null {
  const lines = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  const last = lines.at(-1) ?? '';
  const words = last.split(/\s+/);
  const candidate = words.at(-1) ?? '';
  if (!/^https?:\/\//i.test(candidate)) return null;
  // Only a short title may come before the link; a longer text that ends with a link is text.
  const before = [...lines.slice(0, -1), ...words.slice(0, -1)].join(' ');
  if (before.length > 200) return null;
  return toWebUrl(candidate);
}

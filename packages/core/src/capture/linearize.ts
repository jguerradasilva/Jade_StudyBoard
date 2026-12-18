// Turns a capture into text: for the drafting prompt, and plain for search and checks.
import type { CapturedImage, CapturedPage } from './capture';
import type { Block } from './payload';

/** Page furniture: read and kept, but left out of the prompt unless asked for. */
const CHROME_ROLES: ReadonlySet<Block['role']> = new Set([
  'navigation',
  'footer',
  'aside',
  'header',
]);

export function isChrome(role: Block['role']): boolean {
  return CHROME_ROLES.has(role);
}

/** Every block text, one per line, in reading order. */
export function toPlainText(
  capture: CapturedPage,
  options: { includeChrome?: boolean } = {},
): string {
  const includeChrome = options.includeChrome ?? true;
  return capture.frames
    .flatMap((frame) => frame.blocks)
    .filter((block) => includeChrome || !isChrome(block.role))
    .map((block) => block.text)
    .join('\n');
}

function renderBlock(block: Block): string {
  const prefix = block.hidden ? '[hidden] ' : '';
  if (block.kind === 'heading') return `\n${'#'.repeat(block.level ?? 2)} ${prefix}${block.text}`;
  if (block.kind === 'list-item') return `- ${prefix}${block.text}`;
  return `${prefix}${block.text}`;
}

/**
 * The capture as the text sent to the model. Headings become Markdown headings, content that was
 * in the page but not visible starts with "[hidden]", and each attached image is named where it
 * appears as "[image N]". The same capture and options always give the same text, so the prompt
 * cache can be reused.
 */
export function toPromptText(
  capture: CapturedPage,
  options: { includeChrome?: boolean; attachedImageIds?: ReadonlySet<number> } = {},
): string {
  const includeChrome = options.includeChrome ?? false;
  const attached = options.attachedImageIds ?? new Set<number>();
  const lines = [`Title: ${capture.title}`];
  if (capture.url) lines.push(`URL: ${capture.url}`);
  lines.push('');
  for (const frame of capture.frames) {
    if (!frame.isMain) lines.push('', `--- Embedded frame: ${frame.url} ---`);
    const images = capture.images.filter(
      (image) => image.frame === frame.index && attached.has(image.id),
    );
    const emitImages = (position: number) => {
      for (const image of images) {
        if (image.afterBlock !== position) continue;
        lines.push(`[image ${String(image.id)}${image.alt ? `: ${image.alt}` : ''}]`);
      }
    };
    frame.blocks.forEach((block, index) => {
      emitImages(index);
      if (!includeChrome && isChrome(block.role)) return;
      lines.push(renderBlock(block));
    });
    emitImages(frame.blocks.length);
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The images worth sending with a draft request, in page order: content images only (not page
 * furniture), one per address, up to `max`.
 */
export function selectImagesForDraft(capture: CapturedPage, max: number): CapturedImage[] {
  const seen = new Set<string>();
  const selected: CapturedImage[] = [];
  for (const image of capture.images) {
    if (selected.length >= max) break;
    if (isChrome(image.role)) continue;
    if (image.sourceUrl) {
      if (seen.has(image.sourceUrl)) continue;
      seen.add(image.sourceUrl);
    }
    selected.push(image);
  }
  return selected;
}

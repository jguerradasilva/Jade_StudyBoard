// Turns a capture (capture.json) into text: one form for the coverage scorer and one for the prompt.

const CHROME_ROLES = new Set(['navigation', 'footer', 'aside', 'header']);

/** Blocks of every frame, in order, with the frame they came from. */
export function listBlocks(capture, { includeChrome = true } = {}) {
  const out = [];
  for (const frame of capture.frames) {
    if (!frame.result) continue;
    frame.result.blocks.forEach((block, blockIndex) => {
      if (!includeChrome && CHROME_ROLES.has(block.role)) return;
      out.push({ frameIndex: frame.index, isMainFrame: frame.isMain, blockIndex, block });
    });
  }
  return out;
}

export function toPlainText(capture, options) {
  return listBlocks(capture, options)
    .map((entry) => entry.block.text)
    .join('\n');
}

function renderBlock(block) {
  const prefix = block.hidden ? '[hidden] ' : '';
  if (block.kind === 'heading') return `\n${'#'.repeat(block.level ?? 2)} ${prefix}${block.text}`;
  if (block.kind === 'list-item') return `- ${prefix}${block.text}`;
  return `${prefix}${block.text}`;
}

/**
 * Text sent to the model. Headings become Markdown headings, content that was in the page but not
 * visible is prefixed with "[hidden]", and images that are attached are referenced in place.
 * `attachedImageIds` is the set of capture image ids that are sent with the request.
 */
export function toPromptText(
  capture,
  { includeChrome = false, attachedImageIds = new Set() } = {},
) {
  const lines = [`Page title: ${capture.title}`, `Page URL: ${capture.url}`, ''];
  for (const frame of capture.frames) {
    if (!frame.result) continue;
    if (!frame.isMain) lines.push('', `--- Embedded frame: ${frame.url} ---`);
    const images = capture.images.filter(
      (image) => image.frame === frame.index && attachedImageIds.has(image.id),
    );
    const emitImages = (position) => {
      for (const image of images) {
        if (image.afterBlock !== position) continue;
        lines.push(`[image ${String(image.id)}${image.alt ? `: ${image.alt}` : ''}]`);
      }
    };
    frame.result.blocks.forEach((block, index) => {
      emitImages(index);
      if (!includeChrome && CHROME_ROLES.has(block.role)) return;
      lines.push(renderBlock(block));
    });
    emitImages(frame.result.blocks.length);
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A capture-shaped object built from pasted text (F8), so the same drafting path can be used. */
export function captureFromPastedText(text, { title = 'Pasted text', url = 'about:pasted' } = {}) {
  const blocks = text
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((part) => ({
      kind: 'text',
      tag: 'p',
      role: 'main',
      hidden: false,
      hiddenReason: null,
      heading: null,
      level: null,
      text: part,
    }));
  return {
    version: 1,
    capturedAt: new Date().toISOString(),
    url,
    title,
    frames: [{ index: 0, isMain: true, url, error: null, result: { blocks } }],
    images: [],
    tiles: [],
  };
}

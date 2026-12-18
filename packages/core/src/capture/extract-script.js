/*
 * Page extraction script (ADR 004). Both apps inject it into every frame of the capture browser.
 *
 * This file evaluates to ONE function expression. The host runs it as
 *   (<source>)(<options JSON>)
 * and gets plain data back, which it must validate with `parseFrameExtraction` because the page
 * can tamper with anything the script uses.
 *
 * Rules: no imports, and only reading. The script must not click, dispatch events, change the
 * document, scroll, navigate or make network requests. A test enforces this.
 *
 * After changing this file, run `pnpm --filter @jade/core capture:embed`.
 */
(function jadeExtract(options) {
  'use strict';

  const settings = Object.assign(
    {
      maxBlocks: 4000,
      maxChars: 1500000,
      maxImages: 300,
      maxFrames: 100,
      maxAttributeTexts: 50,
      maxSrcLength: 3000000,
      minGraphicSize: 80,
    },
    options || {},
  );
  const startedAt = performance.now();

  const SKIPPED_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'HEAD',
    'OBJECT',
    'EMBED',
    'AUDIO',
    'SELECT',
    'TEXTAREA',
    'INPUT',
    'OPTION',
    'DATALIST',
  ]);
  const HEADING = /^H([1-6])$/;

  const styleCache = new Map();
  const chainCache = new Map();
  const roleCache = new Map();

  function styleOf(element) {
    let style = styleCache.get(element);
    if (!style) {
      style = getComputedStyle(element);
      styleCache.set(element, style);
    }
    return style;
  }

  /** Parent element, crossing open shadow roots. */
  function parentOf(element) {
    if (element.parentElement) return element.parentElement;
    const node = element.parentNode;
    return node && node.host ? node.host : null;
  }

  function pageRect(element) {
    const rect = element.getBoundingClientRect();
    return {
      x: Math.round(rect.left + window.scrollX),
      y: Math.round(rect.top + window.scrollY),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  }

  /** True when the element's accumulated 3D transform shows its back face (flip cards). */
  function facesAway(element) {
    let matrix = new DOMMatrix();
    let current = element;
    for (let depth = 0; current && depth < 8; depth += 1) {
      const transform = styleOf(current).transform;
      if (transform && transform !== 'none') {
        matrix = new DOMMatrix(transform).multiply(matrix);
      }
      current = parentOf(current);
    }
    return matrix.m33 < 0;
  }

  /** Reason why this element hides its whole subtree, or null. Does not look at ancestors. */
  function ownHiddenReason(element) {
    const style = styleOf(element);
    if (style.display === 'none') return 'display-none';
    if (style.contentVisibility === 'hidden') return 'content-visibility';
    if (parseFloat(style.opacity) === 0) return 'opacity-zero';

    const parent = parentOf(element);
    if (parent && parent.tagName === 'DETAILS' && !parent.open) {
      const isSummary =
        element.tagName === 'SUMMARY' && element === parent.querySelector(':scope > summary');
      if (!isSummary) return 'details-closed';
    }

    if (style.backfaceVisibility === 'hidden' && facesAway(element)) return 'backface';

    if (style.display !== 'contents' && !style.display.startsWith('inline')) {
      const rect = element.getBoundingClientRect();
      const clipsContent = style.overflowX !== 'visible' || style.overflowY !== 'visible';
      if (clipsContent && (rect.width <= 1 || rect.height <= 1)) return 'collapsed';
      if (rect.right + window.scrollX < 0 || rect.bottom + window.scrollY < 0) return 'offscreen';
    }
    return null;
  }

  /** Reason why the element is not rendered, looking at the element and its ancestors. */
  function chainHiddenReason(element) {
    if (!element) return null;
    if (chainCache.has(element)) return chainCache.get(element);
    const reason = ownHiddenReason(element) || chainHiddenReason(parentOf(element));
    chainCache.set(element, reason);
    return reason;
  }

  function textHiddenReason(textNode) {
    const element = textNode.parentElement || (textNode.parentNode && textNode.parentNode.host);
    if (!element) return null;
    const visibility = styleOf(element).visibility;
    if (visibility === 'hidden' || visibility === 'collapse') return 'visibility-hidden';
    if (element.tagName === 'DETAILS' && !element.open) return 'details-closed';
    return chainHiddenReason(element);
  }

  /** Like `chainHiddenReason`, plus `visibility`, which is inherited and can be undone lower down. */
  function graphicHiddenReason(element) {
    const visibility = styleOf(element).visibility;
    if (visibility === 'hidden' || visibility === 'collapse') return 'visibility-hidden';
    return chainHiddenReason(element);
  }

  /** Nearest ancestor that is not laid out inline: the unit we call a block. */
  function blockContainerOf(textNode) {
    let element = textNode.parentElement || (textNode.parentNode && textNode.parentNode.host);
    while (element && element !== document.body) {
      const display = styleOf(element).display;
      if (!display.startsWith('inline') && display !== 'contents') {
        // Cells of a table row are read as one block, so a value stays next to its label.
        const row = display === 'table-cell' ? parentOf(element) : null;
        return row && styleOf(row).display === 'table-row' ? row : element;
      }
      const parent = parentOf(element);
      if (!parent) return element;
      element = parent;
    }
    return element || document.body;
  }

  function landmarkOf(element) {
    const tag = element.tagName;
    const role = (element.getAttribute('role') || '').toLowerCase();
    const label = (element.getAttribute('aria-label') || '').toLowerCase();
    if (tag === 'NAV' || role === 'navigation' || label.includes('breadcrumb')) return 'navigation';
    if (tag === 'ASIDE' || role === 'complementary') return 'aside';
    if (tag === 'FOOTER' || role === 'contentinfo') return 'footer';
    if (tag === 'MAIN' || tag === 'ARTICLE' || role === 'main' || role === 'article') return 'main';
    if (tag === 'HEADER' || role === 'banner') {
      // A header inside the article is part of the content, not page chrome.
      return element.closest('main, article, [role="main"], [role="article"]') ? null : 'header';
    }
    return null;
  }

  function roleOf(element) {
    if (!element) return 'other';
    if (roleCache.has(element)) return roleCache.get(element);
    const role = landmarkOf(element) || roleOf(parentOf(element));
    roleCache.set(element, role);
    return role;
  }

  const blocks = [];
  const images = [];
  const frames = [];
  const attributeTexts = [];
  let current = null;
  let currentHeading = null;
  let totalChars = 0;
  let hiddenChars = 0;
  let truncated = false;

  function flush() {
    if (!current) return;
    const pending = current;
    current = null;
    const text = pending.raw
      .replace(/\s+/g, ' ')
      .replace(/^( ?\|)+ | (\| ?)+$/g, '')
      .trim();
    if (!text) return;
    if (blocks.length >= settings.maxBlocks || totalChars + text.length > settings.maxChars) {
      truncated = true;
      return;
    }
    const container = pending.container;
    const tag = container.tagName ? container.tagName.toUpperCase() : 'BODY';
    const headingMatch = HEADING.exec(tag);
    const ariaLevel = Number(container.getAttribute && container.getAttribute('aria-level'));
    const rawLevel = headingMatch ? Number(headingMatch[1]) : ariaLevel;
    const level = Number.isFinite(rawLevel) ? Math.min(6, Math.max(1, Math.round(rawLevel))) : 2;
    const isHeading =
      Boolean(headingMatch) ||
      (container.getAttribute && container.getAttribute('role') === 'heading');
    let kind = 'text';
    if (isHeading) kind = 'heading';
    else if (tag === 'LI' || tag === 'DT' || tag === 'DD') kind = 'list-item';
    else if (tag === 'TR' || tag === 'TD' || tag === 'TH') kind = 'row';

    const block = {
      kind,
      tag: tag.toLowerCase(),
      role: roleOf(container),
      hidden: pending.hiddenReason !== null,
      hiddenReason: pending.hiddenReason,
      heading: isHeading ? null : currentHeading,
      level: isHeading ? level : null,
      text,
    };
    blocks.push(block);
    totalChars += text.length;
    if (block.hidden) hiddenChars += text.length;
    if (isHeading) currentHeading = text.slice(0, 300);
  }

  function handleText(textNode) {
    const raw = textNode.nodeValue;
    if (!raw) return;
    if (!raw.trim()) {
      if (current) current.raw += ' ';
      return;
    }
    const container = blockContainerOf(textNode);
    const hiddenReason = textHiddenReason(textNode);
    const parent = textNode.parentElement;
    if (!current || current.container !== container || current.hiddenReason !== hiddenReason) {
      flush();
      current = { container, hiddenReason, raw: '', lastParent: parent, lastCell: null };
    }
    if (parent && parent !== current.lastParent) {
      if (container.tagName === 'TR') {
        const cell = parent.closest('td, th');
        if (current.lastCell && cell !== current.lastCell) current.raw += ' | ';
        current.lastCell = cell;
      }
      // Inline boxes (buttons, chips, inline-block spans) are separate words, not one word.
      const boxed = (element) => element && styleOf(element).display.startsWith('inline-');
      if (boxed(parent) || boxed(current.lastParent)) current.raw += ' ';
      current.lastParent = parent;
    } else if (container.tagName === 'TR' && !current.lastCell && parent) {
      current.lastCell = parent.closest('td, th');
    }
    current.raw += raw;
  }

  function absoluteUrl(value) {
    if (!value) return null;
    try {
      return new URL(value, document.baseURI).href;
    } catch {
      return null;
    }
  }

  function recordGraphic(element, kind) {
    if (images.length >= settings.maxImages) return;
    // An image outside the block being read ends that block, so its position is right.
    if (current && !current.container.contains(element)) flush();
    const rect = pageRect(element);
    const hiddenReason = graphicHiddenReason(element);
    if (
      kind !== 'img' &&
      (rect.width < settings.minGraphicSize || rect.height < settings.minGraphicSize)
    ) {
      return;
    }
    const entry = {
      kind,
      src: null,
      alt: null,
      naturalWidth: null,
      naturalHeight: null,
      rect,
      hidden: hiddenReason !== null,
      hiddenReason,
      role: roleOf(element),
      heading: currentHeading,
      afterBlock: blocks.length + (current && current.raw.trim() ? 1 : 0),
      lazy: false,
    };
    if (kind === 'img') {
      const loaded = element.currentSrc || element.src || null;
      const lazySource = absoluteUrl(
        element.getAttribute('data-src') ||
          element.getAttribute('data-lazy-src') ||
          element.getAttribute('data-original'),
      );
      // Until a lazy image is swapped in, `src` is empty or a placeholder and the real address
      // sits in a data attribute. The placeholder's size says nothing about the real image.
      const pending = Boolean(lazySource) && lazySource !== loaded;
      entry.src = pending ? lazySource : loaded;
      entry.lazy = pending;
      entry.alt = element.getAttribute('alt');
      entry.naturalWidth = pending ? null : element.naturalWidth || null;
      entry.naturalHeight = pending ? null : element.naturalHeight || null;
      const tiny =
        (entry.naturalWidth !== null && entry.naturalWidth < 8) ||
        (entry.naturalHeight !== null && entry.naturalHeight < 8);
      const tinyBox = rect.width < 8 || rect.height < 8;
      // Tracking pixels and spacers are not content.
      if (tiny || (!entry.src && tinyBox)) return;
    } else if (kind === 'video') {
      entry.src = absoluteUrl(element.getAttribute('poster'));
    }
    // A very long inline (data:) source is dropped; the host clips the rendered image instead.
    if (entry.src && entry.src.length > settings.maxSrcLength) entry.src = null;
    if (!entry.src && (rect.width < 8 || rect.height < 8)) return;
    if (entry.alt && entry.alt.length > 1000) entry.alt = entry.alt.slice(0, 1000);
    images.push(entry);
  }

  function recordFrame(element) {
    if (frames.length >= settings.maxFrames) return;
    let sameOrigin;
    try {
      sameOrigin = Boolean(element.contentDocument);
    } catch {
      sameOrigin = false;
    }
    frames.push({
      src: absoluteUrl(element.getAttribute('src')),
      title: (element.getAttribute('title') || '').slice(0, 500) || null,
      rect: pageRect(element),
      hidden: graphicHiddenReason(element) !== null,
      sameOrigin,
    });
  }

  function recordAttributeTexts(element) {
    if (attributeTexts.length >= settings.maxAttributeTexts) return;
    for (const attribute of element.attributes) {
      if (!attribute.name.startsWith('data-')) continue;
      const value = attribute.value;
      // Long, sentence-like values may hold content the page only renders on interaction.
      if (value.length < 60 || (value.match(/\s/g) || []).length < 8) continue;
      attributeTexts.push({
        tag: element.tagName.toLowerCase(),
        attribute: attribute.name,
        value: value.slice(0, 2000),
      });
      if (attributeTexts.length >= settings.maxAttributeTexts) return;
    }
  }

  function walk(node) {
    if (truncated) return;
    if (node.nodeType === Node.TEXT_NODE) {
      handleText(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const tag = node.tagName.toUpperCase();
    if (SKIPPED_TAGS.has(tag)) return;
    if (node.attributes.length > 0) recordAttributeTexts(node);
    if (tag === 'BR') {
      if (current) current.raw += '\n';
      return;
    }
    if (tag === 'IMG') return recordGraphic(node, 'img');
    if (tag === 'SVG') return recordGraphic(node, 'svg');
    if (tag === 'CANVAS') return recordGraphic(node, 'canvas');
    if (tag === 'VIDEO') return recordGraphic(node, 'video');
    if (tag === 'IFRAME' || tag === 'FRAME') return recordFrame(node);
    if (tag === 'SLOT') {
      const assigned = node.assignedNodes({ flatten: true });
      (assigned.length > 0 ? assigned : Array.from(node.childNodes)).forEach(walk);
      return;
    }
    const children = node.shadowRoot ? node.shadowRoot.childNodes : node.childNodes;
    for (const child of Array.from(children)) walk(child);
  }

  if (document.body) walk(document.body);
  flush();

  const root = document.documentElement;
  return {
    version: 1,
    url: location.href,
    title: document.title,
    lang: root.getAttribute('lang'),
    isTopFrame: window.top === window,
    viewport: {
      width: window.innerWidth,
      height: window.innerHeight,
      scrollX: Math.round(window.scrollX),
      scrollY: Math.round(window.scrollY),
      scrollWidth: root.scrollWidth,
      scrollHeight: root.scrollHeight,
      devicePixelRatio: window.devicePixelRatio,
    },
    blocks,
    images,
    frames,
    attributeTexts,
    stats: {
      blocks: blocks.length,
      chars: totalChars,
      hiddenChars,
      images: images.length,
      frames: frames.length,
      truncated,
      durationMs: Math.round(performance.now() - startedAt),
    },
  };
});

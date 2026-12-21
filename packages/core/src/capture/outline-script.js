/*
 * Course outline script (ADR 034). Both apps run it in the main frame of the capture browser, on
 * the page of a course, to list the links a course run could visit.
 *
 * This file evaluates to ONE function expression. The host runs it as
 *   (<source>)(<options JSON>)
 * and gets plain data back, which it must validate with `readOutline` because the page can
 * tamper with anything the script uses.
 *
 * Rules: no imports, and only reading. The script must not click, dispatch events, change the
 * document, scroll, navigate or make network requests. A test enforces this.
 *
 * After changing this file, run `pnpm --filter @jade/core capture:embed`.
 */
(function jadeOutline(options) {
  'use strict';

  const settings = Object.assign(
    { maxLinks: 600, maxTextLength: 300, maxHrefLength: 2000 },
    options || {},
  );

  const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'SVG', 'svg']);
  const HEADING = /^H[1-6]$/;
  const roleCache = new Map();

  function tidy(text) {
    return String(text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, settings.maxTextLength);
  }

  /** Parent element, crossing open shadow roots. */
  function parentOf(element) {
    if (element.parentElement) return element.parentElement;
    const node = element.parentNode;
    return node && node.host ? node.host : null;
  }

  function landmarkOf(element) {
    const tag = element.tagName;
    const role = (element.getAttribute('role') || '').toLowerCase();
    if (tag === 'NAV' || role === 'navigation') return 'navigation';
    if (tag === 'ASIDE' || role === 'complementary') return 'aside';
    if (tag === 'FOOTER' || role === 'contentinfo') return 'footer';
    if (tag === 'MAIN' || tag === 'ARTICLE' || role === 'main' || role === 'article') return 'main';
    if (tag === 'HEADER' || role === 'banner') return 'header';
    return null;
  }

  function roleOf(element) {
    if (!element) return 'other';
    if (roleCache.has(element)) return roleCache.get(element);
    const role = landmarkOf(element) || roleOf(parentOf(element));
    roleCache.set(element, role);
    return role;
  }

  /** A heading, or what a course list uses as one: the title of a section that opens and closes. */
  function isHeading(element) {
    return (
      HEADING.test(element.tagName) ||
      element.tagName === 'SUMMARY' ||
      (element.getAttribute('role') || '').toLowerCase() === 'heading'
    );
  }

  const links = [];
  let currentHeading = null;
  let truncated = false;

  function record(anchor) {
    if (links.length >= settings.maxLinks) {
      truncated = true;
      return;
    }
    // The resolved address, as the browser would load it.
    const href = String(anchor.href || '');
    if (!/^https?:\/\//i.test(href) || href.length > settings.maxHrefLength) return;
    const text =
      tidy(anchor.textContent) ||
      tidy(anchor.getAttribute('aria-label')) ||
      tidy(anchor.getAttribute('title'));
    if (!text) return;
    links.push({
      href,
      text,
      heading: currentHeading,
      role: roleOf(anchor),
      current: anchor.hasAttribute('aria-current'),
    });
  }

  function walk(node) {
    if (node.nodeType !== 1) return;
    const tag = node.tagName;
    if (SKIPPED_TAGS.has(tag)) return;
    if (tag === 'A' && node.hasAttribute('href')) {
      record(node);
      return;
    }
    if (isHeading(node)) {
      const text = tidy(node.textContent);
      if (text) currentHeading = text;
      // A heading can hold the link to its own page.
    }
    const children = node.shadowRoot ? node.shadowRoot.children : node.children;
    for (const child of Array.from(children)) walk(child);
  }

  if (document.body) walk(document.body);

  return {
    version: 1,
    url: location.href,
    title: tidy(document.title),
    links,
    truncated,
  };
});

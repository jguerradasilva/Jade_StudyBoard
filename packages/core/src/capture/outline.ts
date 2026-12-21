// The outline of a course (ADR 034): the links of the course page that a course run could
// visit, as the user sees them before ticking the ones to read. The outline script runs inside a
// third-party page, so what it returns is untrusted and is checked here.
import { z } from 'zod';

import { domainOf } from '../consent/consent';
import { OUTLINE_SCRIPT_SOURCE } from './outline-script.generated';
import { BLOCK_ROLES } from './payload';
import { isWebUrl } from './web-url';

/** Limits of an outline. The script stops at the same numbers; the schema refuses more. */
export const OUTLINE_LIMITS = {
  maxLinks: 600,
  maxTextLength: 300,
  maxHrefLength: 2000,
  /** Pages offered to the user, after the links that are not pages of the course are dropped. */
  maxItems: 300,
} as const;

/**
 * The JavaScript expression a host evaluates in the main frame of the capture browser. Its value
 * goes, unread, to `readOutline`.
 */
export function buildOutlineExpression(): string {
  const options = {
    maxLinks: OUTLINE_LIMITS.maxLinks,
    maxTextLength: OUTLINE_LIMITS.maxTextLength,
    maxHrefLength: OUTLINE_LIMITS.maxHrefLength,
  };
  return `(${OUTLINE_SCRIPT_SOURCE})(${JSON.stringify(options)})`;
}

const outlineExtractionSchema = z.strictObject({
  version: z.literal(1),
  url: z.string().max(8000),
  title: z.string().max(OUTLINE_LIMITS.maxTextLength),
  links: z
    .array(
      z.strictObject({
        href: z.string().min(1).max(OUTLINE_LIMITS.maxHrefLength),
        text: z.string().min(1).max(OUTLINE_LIMITS.maxTextLength),
        heading: z.string().max(OUTLINE_LIMITS.maxTextLength).nullable(),
        role: z.enum(BLOCK_ROLES),
        current: z.boolean(),
      }),
    )
    .max(OUTLINE_LIMITS.maxLinks),
  truncated: z.boolean(),
});

export const OUTLINE_ITEM_KINDS = ['lesson', 'questions'] as const;
/** A page of content to draft cards from, or a page of questions the course already has. */
export type OutlineItemKind = (typeof OUTLINE_ITEM_KINDS)[number];

export interface OutlineItem {
  url: string;
  title: string;
  /** The heading the link stands under: usually the module. */
  group: string | null;
  kind: OutlineItemKind;
  /** Ticked to start with: the link looks like a page of this course. */
  suggested: boolean;
}

export interface CourseOutline {
  /** The course page, as the browser reports it. */
  url: string;
  title: string;
  /** The site of the course. A run only visits pages of it. */
  domain: string;
  items: OutlineItem[];
  /** True when the page had more links than the outline holds. */
  truncated: boolean;
}

export type OutlineResult = { ok: true; outline: CourseOutline } | { ok: false; error: string };

/**
 * Addresses a run must never load by itself: they act on the account instead of showing a page.
 * Matched on the path and the query, where words stand between separators.
 */
const ACCOUNT_ACTION =
  /(^|[/_.?&=-])(log[-_]?(out|off|in)|sign[-_]?(out|off|in|up)|logout|login|signin|signup|register|account|settings|password|billing|checkout|cart|purchase|subscribe|unsubscribe|delete|remove|cancel|sair|entrar)([/_.?&=-]|$)/i;
const ACCOUNT_ACTION_TEXT =
  /^(log ?(out|off|in)|sign ?(out|off|in|up)|logout|login|sair|entrar|cadastrar|register)$/i;

/** Words that name a page of questions, in English and Portuguese. */
const QUESTION_WORDS =
  /(^|[^\p{L}])(quiz(zes)?|exams?|tests?|assessments?|exercises?|practice|knowledge[- ]checks?|questions?|simulados?|provas?|exerc[ií]cios?|avalia[cç][aã]o|avalia[cç][oõ]es|quest[oõ]es|question[aá]rios?|testes?)([^\p{L}]|$)/iu;

/** The address without its fragment: two links to places in one page are one page. */
function pageAddress(url: URL): string {
  const copy = new URL(url.href);
  copy.hash = '';
  return copy.href;
}

function withoutTrailingSlash(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

/** True when the words of a link or of its address say it is a page of questions. */
export function looksLikeQuestions(title: string, url: string): boolean {
  if (QUESTION_WORDS.test(title)) return true;
  try {
    const path = decodeURIComponent(new URL(url).pathname).replace(/[-_/.]+/g, ' ');
    return QUESTION_WORDS.test(path);
  } catch {
    return false;
  }
}

/**
 * Reads what the outline script returned on the page at `pageUrl`, the address the browser
 * reports. Keeps the links to other pages of the same site, one per page, in page order.
 * The error is short and safe to log: it never holds page content.
 */
export function readOutline(raw: unknown, pageUrl: string): OutlineResult {
  const domain = domainOf(pageUrl);
  if (domain === null || !isWebUrl(pageUrl)) {
    return { ok: false, error: 'the page has no web address' };
  }
  const parsed = outlineExtractionSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first && first.path.length > 0 ? first.path.join('.') : '(root)';
    return { ok: false, error: `invalid outline at ${where}: ${first?.code ?? 'unknown'}` };
  }
  const page = new URL(pageUrl);
  const here = pageAddress(page);
  const coursePath = withoutTrailingSlash(page.pathname);

  const items: OutlineItem[] = [];
  const mainUrls = new Set<string>();
  const seen = new Set<string>([here]);
  let dropped = false;
  for (const link of parsed.data.links) {
    let target: URL;
    try {
      target = new URL(link.href);
    } catch {
      continue;
    }
    if (!isWebUrl(target.href) || domainOf(target.href) !== domain) continue;
    const url = pageAddress(target);
    if (seen.has(url)) continue;
    if (ACCOUNT_ACTION.test(`${target.pathname}${target.search}`)) continue;
    if (ACCOUNT_ACTION_TEXT.test(link.text.trim())) continue;
    seen.add(url);
    if (items.length >= OUTLINE_LIMITS.maxItems) {
      dropped = true;
      continue;
    }
    if (link.role === 'main') mainUrls.add(url);
    const path = withoutTrailingSlash(target.pathname);
    items.push({
      url,
      title: link.text.trim(),
      group: link.heading?.trim() || null,
      kind: looksLikeQuestions(link.text, url) ? 'questions' : 'lesson',
      // A page below the course page: "/course" lists "/course/lesson-1".
      suggested: coursePath !== '/' && path.startsWith(`${coursePath}/`),
    });
  }
  // A course page whose lessons are not below its own address: the links of its main content.
  if (!items.some((item) => item.suggested)) {
    for (const item of items) item.suggested = mainUrls.has(item.url);
  }
  return {
    ok: true,
    outline: {
      url: here,
      title: parsed.data.title.trim() || domain,
      domain,
      items,
      truncated: parsed.data.truncated || dropped,
    },
  };
}

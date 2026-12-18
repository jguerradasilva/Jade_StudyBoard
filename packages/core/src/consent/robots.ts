// What a site's robots.txt says about a page, shown to the user as information only (F23, D14).
// No model is involved and the answer never blocks a capture: the user decides.
import { z } from 'zod';

import type { Clock } from '../ports';
import { timestampSchema } from '../schema/common';

export const ROBOTS_STATUSES = ['allowed', 'disallowed', 'no-rule', 'unreachable'] as const;
export type RobotsStatus = (typeof ROBOTS_STATUSES)[number];

/** The result of one check, as stored with the consent of the domain. */
export const robotsInfoSchema = z.object({
  status: z.enum(ROBOTS_STATUSES),
  /** The line that decided, for example "Disallow: /courses/". Null when no line did. */
  rule: z.string().max(600).nullable(),
  checkedAt: timestampSchema,
});

export type RobotsInfo = z.infer<typeof robotsInfoSchema>;

/** A robots.txt file is read up to this size; the rest is ignored (RFC 9309 asks for 500 KiB). */
const MAX_ROBOTS_CHARS = 512_000;

interface Rule {
  allow: boolean;
  pattern: string;
}

/** The rules that apply to every crawler: the groups for `User-agent: *`. */
export function parseRobotsTxt(text: string): Rule[] {
  const rules: Rule[] = [];
  let agents: string[] = [];
  let readingAgents = false;
  for (const rawLine of text.slice(0, MAX_ROBOTS_CHARS).split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      // Agent lines one after another share the rules that follow them.
      if (!readingAgents) agents = [];
      agents.push(value.toLowerCase());
      readingAgents = true;
    } else if (key === 'allow' || key === 'disallow') {
      readingAgents = false;
      // An empty Disallow means "nothing is disallowed": not a rule.
      if (value !== '' && agents.includes('*'))
        rules.push({ allow: key === 'allow', pattern: value });
    } else {
      // Sitemap, Crawl-delay and unknown lines do not end the list of agents (RFC 9309).
    }
  }
  return rules;
}

/**
 * One spelling for a path or a rule, so the two can be compared (RFC 9309, section 2.2.2):
 * characters outside ASCII are percent-encoded as UTF-8, an escape of a letter, digit, "-", ".",
 * "_" or "~" is decoded, and every other escape is kept with upper-case digits.
 */
export function normalizeRobotsPath(text: string): string {
  let encoded: string;
  try {
    encoded = text.replace(/[\u0080-\uffff]+/g, (run) => encodeURIComponent(run));
  } catch {
    // Half of a surrogate pair cannot be encoded: leave the text as it is.
    encoded = text;
  }
  return encoded.replace(/%([0-9a-fA-F]{2})/g, (_whole, hex: string) => {
    const char = String.fromCharCode(parseInt(hex, 16));
    return /[A-Za-z0-9\-._~]/.test(char) ? char : `%${hex.toUpperCase()}`;
  });
}

/** True when a robots.txt pattern, with `*` and a final `$`, matches the start of the path. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  let position = 0;
  for (const [index, part] of parts.entries()) {
    if (index === 0) {
      if (!path.startsWith(part)) return false;
      position = part.length;
      continue;
    }
    const last = index === parts.length - 1;
    const found = last && anchored ? path.lastIndexOf(part) : path.indexOf(part, position);
    if (found < position) return false;
    position = found + part.length;
  }
  return anchored ? position === path.length : true;
}

/**
 * What the rules say about one address: the longest matching rule decides, and `Allow` wins a
 * tie (RFC 9309).
 */
export function evaluateRobots(
  robotsTxt: string,
  url: string,
): { status: 'allowed' | 'disallowed' | 'no-rule'; rule: string | null } {
  const parsed = new URL(url);
  const path = normalizeRobotsPath(`${parsed.pathname}${parsed.search}`);
  // Specificity is the length of the rule in its normalised spelling; the rule is shown as written.
  let best: (Rule & { length: number }) | null = null;
  for (const rule of parseRobotsTxt(robotsTxt)) {
    const pattern = normalizeRobotsPath(rule.pattern);
    if (!matches(pattern, path)) continue;
    if (
      !best ||
      pattern.length > best.length ||
      (pattern.length === best.length && rule.allow && !best.allow)
    ) {
      best = { ...rule, length: pattern.length };
    }
  }
  if (!best) return { status: 'no-rule', rule: null };
  return {
    status: best.allow ? 'allowed' : 'disallowed',
    rule: `${best.allow ? 'Allow' : 'Disallow'}: ${best.pattern}`.slice(0, 600),
  };
}

/**
 * Reads a text file from the web. The app provides it, with its own time limit; it throws when
 * the site cannot be reached.
 */
export type HttpGetText = (url: string) => Promise<{ status: number; text: string }>;

/**
 * Reads the robots.txt of the site of `url` and says what it has for that page. Never throws:
 * a site that cannot be reached, or answers with a server error, gives `unreachable`.
 */
export async function checkRobots(
  getText: HttpGetText,
  url: string,
  clock: Clock,
): Promise<RobotsInfo> {
  const checkedAt = clock.now().toISOString();
  const unreachable: RobotsInfo = { status: 'unreachable', rule: null, checkedAt };
  let robotsUrl: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return unreachable;
    robotsUrl = `${parsed.origin}/robots.txt`;
  } catch {
    return unreachable;
  }
  try {
    const response = await getText(robotsUrl);
    // No robots.txt (404 and other client errors) means the site has no rule for anyone.
    if (response.status >= 400 && response.status < 500) {
      return { status: 'no-rule', rule: null, checkedAt };
    }
    if (response.status < 200 || response.status >= 300) return unreachable;
    return { ...evaluateRobots(response.text, url), checkedAt };
  } catch {
    return unreachable;
  }
}

/** One sentence for the screen. It informs; it is not a verdict on whether the use is allowed. */
export function describeRobots(info: Pick<RobotsInfo, 'status' | 'rule'>): string {
  switch (info.status) {
    case 'allowed':
      return `The site's robots.txt allows automated reading of this page (${info.rule ?? 'Allow'}).`;
    case 'disallowed':
      return `The site's robots.txt asks automated readers not to read this page (${info.rule ?? 'Disallow'}).`;
    case 'no-rule':
      return "The site's robots.txt has no rule for this page.";
    case 'unreachable':
      return "The site's robots.txt could not be read.";
  }
}

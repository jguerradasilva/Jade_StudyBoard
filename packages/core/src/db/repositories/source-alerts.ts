// Source alerts (MVP 3): when a page is captured again, the saved cards from the same address are
// checked against it. A card whose excerpt is no longer in the page gets an alert; a card whose
// excerpt is there again loses it. Kept on this device only (ADR 020).
import { and, eq, inArray, isNull } from 'drizzle-orm';

import { toPromptText } from '../../capture/linearize';
import type { CapturedPage } from '../../capture/capture';
import { normalizeForSearch } from '../../claude/check';
import type { DbContext } from '../database';
import { LIMITS } from '../../schema/common';
import { cards, sourceAlerts } from '../schema';

export interface SourceAlert {
  cardId: string;
  detectedAt: string;
  pageTitle: string;
}

/**
 * One key for the addresses of the same page: scheme, host and path without a final slash, and
 * the query. The fragment names a place in the page, not another page.
 */
export function pageKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${path}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * Whether a card's stored address names the captured page. An address too long to store is kept
 * without its query (see `cardUrlFor` in drafts.ts), so only then does the short form match.
 */
function samePage(cardUrl: string, captureKey: string, captureShortKey: string | null): boolean {
  const key = pageKey(cardUrl);
  return key !== null && (key === captureKey || key === captureShortKey);
}

export interface SourceCheckResult {
  /** Saved cards from this page whose excerpt was looked for. */
  checked: number;
  /** Of these, the ones whose excerpt is not in the page now. */
  changed: number;
}

/**
 * Checks the saved cards from the page of `capture` against it, in every collection. The apps
 * call it as soon as a page is captured, whether or not drafts follow (ADR 020).
 */
export function checkSourcesAgainstCapture(
  context: DbContext,
  capture: CapturedPage,
): SourceCheckResult {
  if (capture.url === null) return { checked: 0, changed: 0 };
  const captureKey = pageKey(capture.url);
  if (captureKey === null) return { checked: 0, changed: 0 };
  const parsed = new URL(capture.url);
  const captureShortKey =
    capture.url.length > LIMITS.maxUrlLength
      ? `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`
      : null;

  const candidates = context.db
    .select({ id: cards.id, url: cards.sourceUrl, excerpt: cards.sourceExcerpt })
    .from(cards)
    .where(isNull(cards.deletedAt))
    .all()
    .filter(
      (card) =>
        card.url !== null &&
        card.excerpt.trim() !== '' &&
        samePage(card.url, captureKey, captureShortKey),
    );
  if (candidates.length === 0) return { checked: 0, changed: 0 };

  // The whole page, page furniture included: a quote found anywhere in it is still there.
  const text = normalizeForSearch(toPromptText(capture, { includeChrome: true }));
  const missing = candidates.filter((card) => !text.includes(normalizeForSearch(card.excerpt)));
  const found = candidates.filter((card) => !missing.includes(card));
  const now = context.clock.now().toISOString();

  context.db.transaction((tx) => {
    if (found.length > 0) {
      tx.delete(sourceAlerts)
        .where(
          inArray(
            sourceAlerts.cardId,
            found.map((card) => card.id),
          ),
        )
        .run();
    }
    for (const card of missing) {
      const row = { cardId: card.id, detectedAt: now, pageTitle: capture.title };
      tx.insert(sourceAlerts)
        .values(row)
        .onConflictDoUpdate({ target: sourceAlerts.cardId, set: row })
        .run();
    }
  });
  return { checked: candidates.length, changed: missing.length };
}

/** The alerts of the live cards of a collection, by card id. */
export function listSourceAlerts(
  context: DbContext,
  collectionId: string,
): Map<string, SourceAlert> {
  const rows = context.db
    .select({
      cardId: sourceAlerts.cardId,
      detectedAt: sourceAlerts.detectedAt,
      pageTitle: sourceAlerts.pageTitle,
    })
    .from(sourceAlerts)
    .innerJoin(cards, eq(cards.id, sourceAlerts.cardId))
    .where(and(eq(cards.collectionId, collectionId), isNull(cards.deletedAt)))
    .all();
  return new Map(rows.map((row) => [row.cardId, row]));
}

/** Removes the alert of a card: the user checked it, or edited it. */
export function dismissSourceAlert(context: DbContext, cardId: string): void {
  context.db.delete(sourceAlerts).where(eq(sourceAlerts.cardId, cardId)).run();
}

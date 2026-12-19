// The collection screen (F2, F15, F16), without any screen: the cards of a collection with when
// each one comes back, the search and the filters, and the edits of a card and of the profile
// with their problems in words. Both apps show this.
import type { DbContext } from '../db/database';
import { getCard, listCards, updateCard } from '../db/repositories/cards';
import {
  deleteCollection,
  getCollection,
  updateGenerationProfile,
} from '../db/repositories/collections';
import { deleteCapture, listCapturesWithDrafts } from '../db/repositories/drafts';
import {
  dismissSourceAlert,
  listSourceAlerts,
  type SourceAlert,
} from '../db/repositories/source-alerts';
import { listCardSchedules } from '../scheduling/reviews';
import { cardContentSchema, type Card, type CardContent, type DraftCard } from '../schema/card';
import type { Collection } from '../schema/collection';
import { generationProfileSchema, type GenerationProfile } from '../schema/profile';
import type { FsrsState } from '../scheduling/scheduler';
import { describeIssues } from './issues';
import { coreMessages, formatNumber } from '../i18n/index';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CollectionCard {
  card: Card;
  /** "New" for a card that was never reviewed. */
  state: FsrsState;
  /** Null for a card that was never reviewed. */
  due: string | null;
  /** True when the card is part of today's review. */
  dueToday: boolean;
  /** "Today", "Tomorrow", "In 5 days", "In 3 months". */
  nextReview: string;
  /** Names the page the card came from, for the filter. Empty for pasted text. */
  sourceKey: string;
  /**
   * Set when the page was captured again and the card's excerpt was not on it (MVP 3): the card
   * may be out of date. Null otherwise.
   */
  sourceChanged: SourceAlert | null;
}

export interface CardSourceOption {
  key: string;
  label: string;
  cardCount: number;
}

export interface CardFilter {
  /** Words to find in the question, the options and the tags. All of them must be there. */
  query?: string;
  /** Only the cards whose page changed. */
  sourceChanged?: boolean;
  state?: FsrsState | null;
  /** A `sourceKey`. Null or left out: every source. */
  sourceKey?: string | null;
}

export interface CollectionCardsView {
  collectionId: string;
  /** Before the filter. */
  cardCount: number;
  dueTodayCount: number;
  /** Cards whose page changed since they were saved (before the filter). */
  sourceChangedCount: number;
  sources: CardSourceOption[];
  /** After the filter, oldest first. */
  cards: CollectionCard[];
}

/**
 * When a card comes back, in words. `dayEnd` is the end of the user's day (`endOfLocalDay`):
 * everything before it is "Today", the day after is "Tomorrow".
 */
export function describeNextReview(due: string | null, dayEnd: Date): string {
  const say = coreMessages().nextReview;
  if (due === null) return say.today;
  const ahead = new Date(due).getTime() - dayEnd.getTime();
  if (ahead < 0) return say.today;
  const days = Math.floor(ahead / DAY_MS) + 1;
  if (days === 1) return say.tomorrow;
  if (days < 60) return say.inDays(days);
  if (days < 365) return say.inMonths(Math.round(days / 30.4375));
  const years = Math.round((days / 365.25) * 10) / 10;
  return say.inYears(formatNumber(years), years === 1);
}

/** A short name for the page behind an address: "course.example/lesson-4". */
export function describeSourceUrl(url: string | null): string {
  if (url === null) return coreMessages().pastedText;
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.hostname.replace(/^www\./, '')}${path}`;
  } catch {
    return url;
  }
}

/** Lower case, without accents, so "revisao" finds "Revisão". */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function searchText(card: Card): string {
  return fold(
    [card.question, ...card.options.map((option) => option.text), ...card.tags].join('\n'),
  );
}

/** The cards that pass the filter, in the order given. */
export function filterCollectionCards(
  cards: readonly CollectionCard[],
  filter: CardFilter,
): CollectionCard[] {
  const words = fold(filter.query ?? '')
    .split(/\s+/)
    .filter((word) => word !== '');
  return cards.filter((entry) => {
    if (filter.state && entry.state !== filter.state) return false;
    if (filter.sourceKey != null && entry.sourceKey !== filter.sourceKey) return false;
    if (filter.sourceChanged && entry.sourceChanged === null) return false;
    if (words.length === 0) return true;
    const text = searchText(entry.card);
    return words.every((word) => text.includes(word));
  });
}

/** The cards of a collection that is not deleted, with their schedule. Null: no such collection. */
export function getCollectionCards(
  context: DbContext,
  input: { collectionId: string; dayEnd: Date; filter?: CardFilter },
): CollectionCardsView | null {
  if (!getCollection(context, input.collectionId)) return null;
  const stored = listCards(context, input.collectionId);
  const schedules = listCardSchedules(
    context,
    stored.map((card) => card.id),
  );
  const dayEndText = input.dayEnd.toISOString();
  const alerts = listSourceAlerts(context, input.collectionId);
  const all = stored.map((card): CollectionCard => {
    const schedule = schedules.get(card.id);
    const due = schedule?.due ?? null;
    return {
      card,
      state: schedule?.state ?? 'New',
      due,
      dueToday: due === null || due < dayEndText,
      nextReview: describeNextReview(due, input.dayEnd),
      sourceKey: card.source.url ?? '',
      sourceChanged: alerts.get(card.id) ?? null,
    };
  });

  const sources = new Map<string, CardSourceOption>();
  for (const entry of all) {
    const known = sources.get(entry.sourceKey);
    if (known) known.cardCount += 1;
    else {
      sources.set(entry.sourceKey, {
        key: entry.sourceKey,
        label: describeSourceUrl(entry.card.source.url),
        cardCount: 1,
      });
    }
  }

  return {
    collectionId: input.collectionId,
    cardCount: all.length,
    dueTodayCount: all.filter((entry) => entry.dueToday).length,
    sourceChangedCount: all.filter((entry) => entry.sourceChanged !== null).length,
    sources: [...sources.values()].sort((a, b) => a.label.localeCompare(b.label)),
    cards: filterCollectionCards(all, input.filter ?? {}),
  };
}

export type CardEditResult = { ok: true; card: Card } | { ok: false; issues: string[] };

/**
 * Replaces the content of a saved card (F16), or says in words which rule of a card it broke.
 * Where the card came from is a fact of the capture: an edit keeps the page address it had.
 */
export function editCard(context: DbContext, cardId: string, content: DraftCard): CardEditResult {
  const stored = getCard(context, cardId);
  if (!stored) return { ok: false, issues: [coreMessages().cardGone] };
  const parsed = cardContentSchema.safeParse({
    ...content,
    source: { ...content.source, url: stored.source.url },
  } satisfies CardContent);
  if (!parsed.success) return { ok: false, issues: describeIssues(parsed.error) };
  const card = updateCard(context, cardId, parsed.data);
  // The user looked at the card and saved it: an alert that its page changed is answered.
  dismissSourceAlert(context, cardId);
  return { ok: true, card };
}

export type ProfileEditResult =
  { ok: true; collection: Collection } | { ok: false; issues: string[] };

/** Replaces the generation profile of a collection (F3), or says which rule it broke. */
export function editGenerationProfile(
  context: DbContext,
  collectionId: string,
  profile: GenerationProfile,
): ProfileEditResult {
  if (!getCollection(context, collectionId)) {
    return { ok: false, issues: [coreMessages().collectionGone] };
  }
  const parsed = generationProfileSchema.safeParse(profile);
  if (!parsed.success) return { ok: false, issues: describeIssues(parsed.error) };
  return { ok: true, collection: updateGenerationProfile(context, collectionId, parsed.data) };
}

/**
 * Deletes a collection (F2) and the captures whose drafts were waiting to become its cards: they
 * have nowhere to go. Returns the ids of those captures, whose files the app removes.
 */
export function removeCollection(context: DbContext, collectionId: string): string[] {
  const orphans = listCapturesWithDrafts(context)
    .filter((capture) => capture.collectionId === collectionId)
    .map((capture) => capture.id);
  deleteCollection(context, collectionId);
  for (const captureId of orphans) deleteCapture(context, captureId);
  return orphans;
}

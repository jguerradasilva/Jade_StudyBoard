// Words and numbers for the Stats screen, kept apart from the components so they can be tested.
import type { CollectionReadiness, DomainReadiness, StudyStats } from '@jade/core';
import { t } from '../../i18n';

export function percent(rate: number | null): string {
  return rate === null ? '—' : `${String(Math.round(rate * 100))}%`;
}

/** "Dec 19" for a "2026-12-19" day. */
export function shortDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  if (month === undefined || day === undefined || Number.isNaN(month) || Number.isNaN(day)) {
    return date;
  }
  return t().stats.shortDate(month - 1, day);
}

export function reviewsText(count: number): string {
  return t().stats.reviews(count);
}

/** The height of each day's bar, from 0 to 1, against the busiest day. */
export function barHeights(activity: StudyStats['activity']): number[] {
  const max = Math.max(1, ...activity.map((day) => day.reviews));
  return activity.map((day) => day.reviews / max);
}

export function cardsText(cards: StudyStats['cards']): string {
  return t().stats.cards(cards.total, cards.new, cards.learning, cards.review);
}

/** "Ready: 42% · 3 of 5 domains have cards · 2 cards in no domain". */
export function readinessText(readiness: CollectionReadiness): string {
  const text = t().stats;
  const parts = [
    text.ready(percent(readiness.overall)),
    text.covered(readiness.coverage.covered, readiness.coverage.total),
  ];
  if (readiness.outsideDomains > 0) parts.push(text.outside(readiness.outsideDomains));
  return parts.join(' · ');
}

export function domainCardsText(domain: DomainReadiness): string {
  return t().stats.domainCards(domain.cards, domain.studied);
}

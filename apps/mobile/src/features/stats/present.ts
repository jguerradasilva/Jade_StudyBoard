// Words and numbers for the Stats screen, kept apart from the components so they can be tested.
import type { CollectionReadiness, DomainReadiness, StudyStats } from '@jade/core';

export function percent(rate: number | null): string {
  return rate === null ? '—' : `${String(Math.round(rate * 100))}%`;
}

/** "Dec 19" for a "2026-12-19" day. */
export function shortDate(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  if (month === undefined || day === undefined || Number.isNaN(month) || Number.isNaN(day)) {
    return date;
  }
  return `${MONTHS[month - 1] ?? ''} ${String(day)}`;
}

export function reviewsText(count: number): string {
  return `${String(count)} ${count === 1 ? 'review' : 'reviews'}`;
}

/** The height of each day's bar, from 0 to 1, against the busiest day. */
export function barHeights(activity: StudyStats['activity']): number[] {
  const max = Math.max(1, ...activity.map((day) => day.reviews));
  return activity.map((day) => day.reviews / max);
}

export function cardsText(cards: StudyStats['cards']): string {
  return `${String(cards.total)} ${cards.total === 1 ? 'card' : 'cards'}: ${String(cards.new)} new, ${String(cards.learning)} learning, ${String(cards.review)} in review.`;
}

/** "Ready: 42% · 3 of 5 domains have cards · 2 cards in no domain". */
export function readinessText(readiness: CollectionReadiness): string {
  const parts = [
    `Ready: ${percent(readiness.overall)}`,
    `${String(readiness.coverage.covered)} of ${String(readiness.coverage.total)} domains have cards`,
  ];
  if (readiness.outsideDomains > 0) {
    parts.push(
      `${String(readiness.outsideDomains)} ${readiness.outsideDomains === 1 ? 'card' : 'cards'} in no domain`,
    );
  }
  return parts.join(' · ');
}

export function domainCardsText(domain: DomainReadiness): string {
  return `${String(domain.cards)} ${domain.cards === 1 ? 'card' : 'cards'}, ${String(domain.studied)} studied`;
}

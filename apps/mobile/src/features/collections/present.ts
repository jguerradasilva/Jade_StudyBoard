// The words of the collection screens, kept apart from the components so they can be tested
// without a phone.
import {
  DIFFICULTY_LABELS,
  languageChoices,
  QUESTION_LENGTH_LABELS,
  type CollectionCard,
  type GenerationProfile,
} from '@jade/core';

/** "1 card", "3 cards". */
export function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** The profile in one line, under its row on the collection screen. */
export function profileSummary(profile: GenerationProfile): string {
  const language =
    languageChoices(profile.questionLanguage).find(
      ([tag]) => tag === profile.questionLanguage,
    )?.[1] ?? profile.questionLanguage;
  return [
    `${DIFFICULTY_LABELS[profile.difficulty]} difficulty`,
    language,
    plural(profile.defaultOptionsPerCard, 'option', 'options'),
    `${QUESTION_LENGTH_LABELS[profile.questionLength]} questions`,
  ].join(' · ');
}

/** When a card comes back and where it came from: "New · Lesson 4", "In 3 days · Caching". */
export function cardLine(entry: CollectionCard): string {
  const when = entry.state === 'New' ? 'New' : entry.nextReview;
  const section = entry.card.source.section.trim();
  return section === '' ? when : `${when} · ${section}`;
}

/** What an export put in the share sheet. */
export function exportedText(cardCount: number, reviewCount: number | null): string {
  const cards = plural(cardCount, 'card', 'cards');
  return reviewCount === null
    ? `Exported ${cards}.`
    : `Exported ${cards} and ${plural(reviewCount, 'review', 'reviews')}.`;
}

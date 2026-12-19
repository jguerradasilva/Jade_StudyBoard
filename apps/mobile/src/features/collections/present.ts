// The words of the collection screens, kept apart from the components so they can be tested
// without a phone.
import {
  languageChoices,
  profileLabels,
  type CollectionCard,
  type GenerationProfile,
} from '@jade/core';
import { t } from '../../i18n';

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
  const labels = profileLabels();
  const text = t().collections;
  return [
    text.difficulty(labels.difficulty[profile.difficulty]),
    language,
    text.options(profile.defaultOptionsPerCard),
    text.questions(labels.questionLength[profile.questionLength]),
  ].join(' · ');
}

/** When a card comes back and where it came from: "New · Lesson 4", "In 3 days · Caching". */
export function cardLine(entry: CollectionCard): string {
  const when = entry.state === 'New' ? t().collections.newCard : entry.nextReview;
  const section = entry.card.source.section.trim();
  return section === '' ? when : `${when} · ${section}`;
}

/** What an export put in the share sheet. */
export function exportedText(cardCount: number, reviewCount: number | null): string {
  return t().collections.exported(cardCount, reviewCount);
}

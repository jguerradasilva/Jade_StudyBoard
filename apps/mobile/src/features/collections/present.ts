// The words of the collection screens, kept apart from the components so they can be tested
// without a phone.
import {
  hasMedia,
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

/**
 * When a card comes back, where it came from and whether it has video or audio (ADR 030):
 * "New · Lesson 4", "In 3 days · Caching · media".
 */
export function cardLine(entry: CollectionCard): string {
  const when = entry.state === 'New' ? t().collections.newCard : entry.nextReview;
  const section = entry.card.source.section.trim();
  const parts = section === '' ? [when] : [when, section];
  if (hasMedia(entry.card.media)) parts.push(t().media.chip);
  return parts.join(' · ');
}

/** What an export put in the share sheet. */
export function exportedText(
  cardCount: number,
  reviewCount: number | null,
  media: { files: number; missing: number } = { files: 0, missing: 0 },
): string {
  const text = t();
  const sentences = [
    `${text.collections.exported(cardCount, reviewCount)}${text.media.exportedWith(media.files, media.missing)}`,
  ];
  if (media.missing > 0) sentences.push(text.media.exportMissing(media.missing));
  return sentences.join(' ');
}

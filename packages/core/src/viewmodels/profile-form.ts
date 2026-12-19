// What the editor of a generation profile (F3) offers, with its labels, and the tidy-up before a
// save. Both apps show the same choices.
import type { GenerationProfile } from '../schema/profile';
import { coreMessages } from '../i18n/index';

/** The languages offered for the questions, as BCP 47 tags with their names. */
export const PROFILE_LANGUAGES: readonly (readonly [tag: string, name: string])[] = [
  ['en', 'English'],
  ['pt-BR', 'Portuguese (Brazil)'],
  ['pt-PT', 'Portuguese (Portugal)'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['ja', 'Japanese'],
];

/** The labels of the profile's choices, in the active language. */
export function profileLabels() {
  return coreMessages().profile;
}

/** The entries of a label record, in their order. */
export function choicesOf<Key extends string>(labels: Record<Key, string>): [Key, string][] {
  return Object.entries(labels) as [Key, string][];
}

/** The languages to offer for a profile: the list, plus the profile's own if it is not there. */
export function languageChoices(current: string): (readonly [tag: string, name: string])[] {
  const names = coreMessages().profile.languages;
  const listed = PROFILE_LANGUAGES.map(([tag, name]) => [tag, names[tag] ?? name] as const);
  return PROFILE_LANGUAGES.some(([tag]) => tag === current)
    ? listed
    : [...listed, [current, current] as const];
}

/** The profile as it is saved: trimmed, and without reference questions left empty. */
export function tidyProfile(profile: GenerationProfile): GenerationProfile {
  return {
    ...profile,
    styleInstructions: profile.styleInstructions.trim(),
    referenceQuestions: profile.referenceQuestions
      .map((question) => question.trim())
      .filter((question) => question !== ''),
    examDomains: tidyDomains(profile.examDomains ?? []),
  };
}

/** Domains as saved: trimmed, without blanks or repeats (case ignored), in the order given. */
export function tidyDomains(domains: readonly string[]): string[] {
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const domain of domains) {
    const name = domain.trim().replace(/\s+/g, ' ');
    const key = name.toLowerCase();
    if (name === '' || seen.has(key)) continue;
    seen.add(key);
    kept.push(name);
  }
  return kept;
}

/** The domains of a profile as the text of the editor: one per line. */
export function domainsText(profile: GenerationProfile): string {
  return (profile.examDomains ?? []).join('\n');
}

/** The domains typed in the editor, one per line. */
export function parseDomains(text: string): string[] {
  return tidyDomains(text.split('\n'));
}

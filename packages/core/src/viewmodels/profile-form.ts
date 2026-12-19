// What the editor of a generation profile (F3) offers, with its labels, and the tidy-up before a
// save. Both apps show the same choices.
import type { GenerationProfile, QuestionStyle } from '../schema/profile';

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

// Records, so that the compiler asks for a label when the schema gains a value.
export const QUESTION_LENGTH_LABELS: Record<GenerationProfile['questionLength'], string> = {
  short: 'Short',
  medium: 'Medium',
  long: 'Long',
};
/** The kind of question (MVP 3). A profile without one asks direct questions. */
export const QUESTION_STYLE_LABELS: Record<QuestionStyle, string> = {
  direct: 'Direct',
  scenario: 'Scenario',
  mixed: 'Mixed',
};
export const DIFFICULTY_LABELS: Record<GenerationProfile['difficulty'], string> = {
  foundational: 'Foundational',
  exam: 'Exam',
  hard: 'Hard',
};
export const EXPLANATION_LENGTH_LABELS: Record<GenerationProfile['explanationLength'], string> = {
  short: 'Short',
  detailed: 'Detailed',
};

/** The entries of a label record, in their order. */
export function choicesOf<Key extends string>(labels: Record<Key, string>): [Key, string][] {
  return Object.entries(labels) as [Key, string][];
}

/** The languages to offer for a profile: the list, plus the profile's own if it is not there. */
export function languageChoices(current: string): (readonly [tag: string, name: string])[] {
  return PROFILE_LANGUAGES.some(([tag]) => tag === current)
    ? [...PROFILE_LANGUAGES]
    : [...PROFILE_LANGUAGES, [current, current] as const];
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

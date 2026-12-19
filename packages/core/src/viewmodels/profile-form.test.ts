import { describe, expect, it } from 'vitest';

import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import {
  choicesOf,
  domainsText,
  languageChoices,
  parseDomains,
  PROFILE_LANGUAGES,
  profileLabels,
  tidyProfile,
} from './profile-form';

describe('profile form', () => {
  it('offers the profile language even when it is not in the list', () => {
    expect(languageChoices('pt-BR')).toHaveLength(PROFILE_LANGUAGES.length);
    expect(languageChoices('nl').at(-1)).toEqual(['nl', 'nl']);
  });

  it('lists the choices in their order', () => {
    expect(choicesOf(profileLabels().difficulty).map(([value]) => value)).toEqual([
      'foundational',
      'exam',
      'hard',
    ]);
  });

  it('trims the text and drops empty reference questions', () => {
    expect(
      tidyProfile({
        ...DEFAULT_GENERATION_PROFILE,
        styleInstructions: '  Scenario questions. ',
        referenceQuestions: [' One? ', '   ', ''],
      }),
    ).toMatchObject({ styleInstructions: 'Scenario questions.', referenceQuestions: ['One?'] });
  });

  it('keeps exam domains one per line, trimmed, without blanks or repeats', () => {
    expect(parseDomains(' Domain 1:  Agents \n\ndomain 1: agents\nDomain 2: Tools ')).toEqual([
      'Domain 1: Agents',
      'Domain 2: Tools',
    ]);
    expect(
      tidyProfile({ ...DEFAULT_GENERATION_PROFILE, examDomains: ['A', '', ' a ', 'B'] })
        .examDomains,
    ).toEqual(['A', 'B']);
    expect(domainsText({ ...DEFAULT_GENERATION_PROFILE, examDomains: ['A', 'B'] })).toBe('A\nB');
    expect(domainsText(DEFAULT_GENERATION_PROFILE)).toBe('');
  });
});

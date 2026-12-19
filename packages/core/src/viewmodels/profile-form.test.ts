import { describe, expect, it } from 'vitest';

import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import {
  choicesOf,
  DIFFICULTY_LABELS,
  languageChoices,
  PROFILE_LANGUAGES,
  tidyProfile,
} from './profile-form';

describe('profile form', () => {
  it('offers the profile language even when it is not in the list', () => {
    expect(languageChoices('pt-BR')).toHaveLength(PROFILE_LANGUAGES.length);
    expect(languageChoices('nl').at(-1)).toEqual(['nl', 'nl']);
  });

  it('lists the choices in their order', () => {
    expect(choicesOf(DIFFICULTY_LABELS).map(([value]) => value)).toEqual([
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
});

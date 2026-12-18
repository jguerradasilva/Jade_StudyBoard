import { describe, expect, it } from 'vitest';

import { makeCollection } from './fixtures.test-util';
import {
  DEFAULT_GENERATION_PROFILE,
  draftSettingsSchema,
  generationProfileSchema,
} from './profile';

describe('generation profile', () => {
  const profile = makeCollection().generationProfile;

  it('accepts the profile from the brief and the default profile', () => {
    expect(generationProfileSchema.parse(profile)).toEqual(profile);
    expect(generationProfileSchema.safeParse(DEFAULT_GENERATION_PROFILE).success).toBe(true);
  });

  it('accepts only the choices shown on the profile screen', () => {
    const reject = (change: object) => {
      expect(generationProfileSchema.safeParse({ ...profile, ...change }).success).toBe(false);
    };
    reject({ questionLength: 'huge' });
    reject({ difficulty: 'easy' });
    reject({ explanationLength: 'long' });
    reject({ defaultOptionsPerCard: 1 });
    reject({ defaultOptionsPerCard: 6 });
    reject({ defaultOptionsPerCard: 3.5 });
    reject({ questionLanguage: 'English' });
    reject({ referenceQuestions: [''] });
    expect(
      generationProfileSchema.safeParse({ ...profile, questionLanguage: 'pt-BR' }).success,
    ).toBe(true);
  });
});

describe('draft settings', () => {
  it('asks for 1 to 30 cards and 2 to 5 options', () => {
    const ok = (cardCount: number, optionsPerCard: number) =>
      draftSettingsSchema.safeParse({ cardCount, optionsPerCard }).success;
    expect(ok(1, 2)).toBe(true);
    expect(ok(30, 5)).toBe(true);
    expect(ok(0, 4)).toBe(false);
    expect(ok(31, 4)).toBe(false);
    expect(ok(10, 1)).toBe(false);
    expect(ok(10, 6)).toBe(false);
    expect(ok(2.5, 4)).toBe(false);
  });

  it('takes an optional focus and adjustment', () => {
    const settings = {
      cardCount: 10,
      optionsPerCard: 4,
      focus: 'only caching',
      adjustment: 'harder',
    };
    expect(draftSettingsSchema.parse(settings)).toEqual(settings);
  });
});

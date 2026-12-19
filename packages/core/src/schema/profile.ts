import { z } from 'zod';

import { LIMITS, nonBlankString } from './common';
import { coreMessages } from '../i18n/index';

export const QUESTION_LENGTHS = ['short', 'medium', 'long'] as const;
export const DIFFICULTIES = ['foundational', 'exam', 'hard'] as const;
export const EXPLANATION_LENGTHS = ['short', 'detailed'] as const;
export const QUESTION_STYLES = ['direct', 'scenario', 'mixed'] as const;
export type QuestionStyle = (typeof QUESTION_STYLES)[number];

/**
 * The generation profile of a collection (F3). It is sent with every drafting request as the
 * system instruction (F4), so the cards follow the style of the user's exam.
 */
export const generationProfileSchema = z.object({
  styleInstructions: z.string().max(LIMITS.maxStyleInstructionsLength),
  referenceQuestions: z
    .array(nonBlankString(LIMITS.maxReferenceQuestionLength))
    .max(LIMITS.maxReferenceQuestions),
  /** BCP 47 language tag, for example "en" or "pt-BR". */
  questionLanguage: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, {
    error: () => coreMessages().validation.languageTag,
  }),
  questionLength: z.enum(QUESTION_LENGTHS),
  difficulty: z.enum(DIFFICULTIES),
  explanationLength: z.enum(EXPLANATION_LENGTHS),
  defaultOptionsPerCard: z.number().int().min(LIMITS.minOptions).max(LIMITS.maxOptions),
  /**
   * The domains of the exam guide, as written there (MVP 2). Each drafted card is tagged with the
   * one it belongs to. Optional: collections made before it, and their files, have none.
   */
  examDomains: z.array(nonBlankString(LIMITS.maxTagLength)).max(LIMITS.maxExamDomains).optional(),
  /**
   * Direct questions, scenario questions, or both (MVP 3). Optional: without it the questions are
   * direct, as in collections made before it.
   */
  questionStyle: z.enum(QUESTION_STYLES).optional(),
});

export type GenerationProfile = z.infer<typeof generationProfileSchema>;

/** The profile of a new collection. */
export const DEFAULT_GENERATION_PROFILE: GenerationProfile = {
  styleInstructions: '',
  referenceQuestions: [],
  questionLanguage: 'en',
  questionLength: 'medium',
  difficulty: 'exam',
  explanationLength: 'short',
  defaultOptionsPerCard: 4,
};

/** Number of cards offered by default in a new import. The options default comes from the profile. */
export const DEFAULT_CARDS_PER_IMPORT = 10;

/** What the user chooses for one import (F10), plus the optional focus (F9) and adjustment (F19). */
export const draftSettingsSchema = z.object({
  cardCount: z.number().int().min(LIMITS.minCardsPerImport).max(LIMITS.maxCardsPerImport),
  optionsPerCard: z.number().int().min(LIMITS.minOptions).max(LIMITS.maxOptions),
  focus: z.string().max(LIMITS.maxFocusLength).optional(),
  adjustment: z.string().max(LIMITS.maxFocusLength).optional(),
});

export type DraftSettings = z.infer<typeof draftSettingsSchema>;

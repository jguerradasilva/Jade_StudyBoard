import { z } from 'zod';
import { coreMessages } from '../i18n/index';

/**
 * Limits shared by the schemas, the drafting prompt and the screens.
 * The ones that come from the brief are marked; the others are sanity limits that keep a broken or
 * hostile file from filling the database.
 */
export const LIMITS = {
  /** Brief: `options` has 2 to 5 items. */
  minOptions: 2,
  maxOptions: 5,
  /** Brief (F12): the source excerpt has at most 300 characters. */
  maxExcerptLength: 300,
  /** Brief (F10): an import asks for 1 to 30 cards. */
  minCardsPerImport: 1,
  maxCardsPerImport: 30,
  maxQuestionLength: 4000,
  maxOptionLength: 1000,
  maxExplanationLength: 8000,
  maxSectionLength: 300,
  maxUrlLength: 2000,
  maxTags: 20,
  maxExamDomains: 15,
  maxTagLength: 60,
  maxCollectionNameLength: 120,
  maxStyleInstructionsLength: 8000,
  maxReferenceQuestions: 20,
  maxReferenceQuestionLength: 4000,
  maxFocusLength: 500,
} as const;

/**
 * ISO 8601 in UTC ("Z"). Any sub-second precision is accepted and the value is rewritten with
 * milliseconds, so every timestamp the app holds has one form and text order equals time order.
 */
export const timestampSchema = z.iso.datetime().transform((value) => new Date(value).toISOString());

/** A string that is not empty and not only white space. The text itself is kept as written. */
export function nonBlankString(maxLength: number) {
  return z
    .string()
    .max(maxLength)
    .refine((value) => value.trim().length > 0, { error: () => coreMessages().validation.blank });
}

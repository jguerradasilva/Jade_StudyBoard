import { z } from 'zod';

import { LIMITS, nonBlankString, timestampSchema } from './common';
import { cardIdSchema, collectionIdSchema, sourceIdSchema } from './ids';
import { cardMediaSchema, noMedia } from './media';
import { coreMessages } from '../i18n/index';

export const optionSchema = z.object({
  /** Stable within the card ("a", "b"…). The file order is the canonical order (the review shuffles). */
  id: z.string().regex(/^[a-z0-9]{1,8}$/, { error: 'must be 1 to 8 lowercase letters or digits' }),
  text: nonBlankString(LIMITS.maxOptionLength),
});

/** Where a card came from (F12). `url` is null for pasted text (F8). */
export const sourceSchema = z.object({
  url: z
    .url({ protocol: /^https?$/, error: () => coreMessages().validation.httpAddress })
    .max(LIMITS.maxUrlLength)
    .nullable(),
  section: z.string().max(LIMITS.maxSectionLength),
  excerpt: z.string().max(LIMITS.maxExcerptLength),
});

const contentShape = {
  question: nonBlankString(LIMITS.maxQuestionLength),
  options: z.array(optionSchema).min(LIMITS.minOptions).max(LIMITS.maxOptions),
  /** A list from day one, so "choose two" questions (F22) need no schema change. */
  correctOptionIds: z.array(z.string()).min(1),
  explanation: z.string().max(LIMITS.maxExplanationLength),
};

const tagsSchema = z.array(nonBlankString(LIMITS.maxTagLength)).max(LIMITS.maxTags);

interface AnswerKey {
  options: { id: string }[];
  correctOptionIds: string[];
}

/** Option ids are unique, and the correct ids are a subset of them with no repeats. */
function checkAnswerKey(value: AnswerKey, context: z.RefinementCtx): void {
  const seen = new Set<string>();
  value.options.forEach((option, index) => {
    if (seen.has(option.id)) {
      context.addIssue({
        code: 'custom',
        path: ['options', index, 'id'],
        message: `option id "${option.id}" is used more than once`,
      });
    }
    seen.add(option.id);
  });
  const correct = new Set<string>();
  value.correctOptionIds.forEach((id, index) => {
    if (!seen.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['correctOptionIds', index],
        message: `"${id}" is not the id of an option`,
      });
    }
    if (correct.has(id)) {
      context.addIssue({
        code: 'custom',
        path: ['correctOptionIds', index],
        message: `"${id}" is listed more than once`,
      });
    }
    correct.add(id);
  });
}

/**
 * What a card says, as a screen or a draft hands it over. `media` (ADR 030) is left out by a
 * caller that does not deal with it: a new card then has none, and a saved card keeps its own.
 */
export const cardContentSchema = z
  .object({
    ...contentShape,
    source: sourceSchema,
    tags: tagsSchema,
    media: cardMediaSchema.optional(),
  })
  .superRefine(checkAnswerKey);

/**
 * A card as the model drafts it: no ids, no timestamps and no URL (the app knows the URL).
 * An explanation and an excerpt are required here, because a draft without them cannot be checked
 * against the page by the user.
 */
export const draftCardSchema = z
  .object({
    ...contentShape,
    explanation: nonBlankString(LIMITS.maxExplanationLength),
    source: z.object({
      section: z.string().max(LIMITS.maxSectionLength),
      excerpt: nonBlankString(LIMITS.maxExcerptLength),
    }),
    tags: tagsSchema,
  })
  .superRefine(checkAnswerKey);

const identityShape = {
  id: cardIdSchema,
  collectionId: collectionIdSchema,
};

const timestampsShape = {
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
};

/** A card as stored on the device. A deleted card keeps its row and gets `deletedAt`. */
export const cardSchema = z
  .object({
    ...identityShape,
    ...contentShape,
    source: sourceSchema,
    tags: tagsSchema,
    media: cardMediaSchema.default(noMedia),
    ...timestampsShape,
    deletedAt: timestampSchema.nullable(),
  })
  .superRefine(checkAnswerKey);

/**
 * A card inside an export file: the stored card without `deletedAt` (deleted cards are left
 * out). `media` is written only for a card that has some, so a collection without media still
 * gives a file of format 1.
 */
export const exportCardSchema = z
  .object({
    ...identityShape,
    ...contentShape,
    source: sourceSchema,
    tags: tagsSchema,
    media: cardMediaSchema.optional(),
    ...timestampsShape,
  })
  .superRefine(checkAnswerKey);

/**
 * A card inside the sync file: the stored card, deleted or not, with the id of the `sources`
 * record it was drafted from (ADR 003).
 */
export const syncCardSchema = z
  .object({
    ...identityShape,
    ...contentShape,
    source: sourceSchema,
    tags: tagsSchema,
    // A file written before ADR 030 has no media.
    media: cardMediaSchema.default(noMedia),
    sourceId: sourceIdSchema.nullable(),
    ...timestampsShape,
    deletedAt: timestampSchema.nullable(),
  })
  .superRefine(checkAnswerKey);

export type Option = z.infer<typeof optionSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type CardContent = z.infer<typeof cardContentSchema>;
export type DraftCard = z.infer<typeof draftCardSchema>;
export type Card = z.infer<typeof cardSchema>;
export type ExportCard = z.infer<typeof exportCardSchema>;
export type SyncCard = z.infer<typeof syncCardSchema>;

/**
 * What the quality check (MVP 2) said about a draft: "weak" with the problems found, or "ok". Kept
 * with the draft on this device only, and dropped when the draft is edited.
 */
export const draftQualitySchema = z.object({
  verdict: z.enum(['ok', 'weak']),
  /** Short sentences for the user, at most three. Empty when the verdict is "ok". */
  problems: z.array(z.string().max(300)).max(3),
  /** The version of the prompt that judged it. */
  promptVersion: z.string().max(20),
});

export type DraftQuality = z.infer<typeof draftQualitySchema>;

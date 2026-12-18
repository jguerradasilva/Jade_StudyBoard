import { z } from 'zod';

import { timestampSchema } from './common';
import { cardIdSchema, deviceIdSchema, reviewLogIdSchema } from './ids';

export const RATINGS = ['Again', 'Hard', 'Good', 'Easy'] as const;
export const ratingSchema = z.enum(RATINGS);

/**
 * One rating given by the user (F14). Logs are only ever added, never changed or removed, and
 * they are the source of truth for scheduling: FSRS state is recomputed by replaying them (ADR 003).
 */
export const reviewLogSchema = z.object({
  id: reviewLogIdSchema,
  cardId: cardIdSchema,
  rating: ratingSchema,
  reviewedAt: timestampSchema,
  deviceId: deviceIdSchema,
});

export const FSRS_STATES = ['New', 'Learning', 'Review', 'Relearning'] as const;

/** FSRS state of a card at export time. Informative only: an import recomputes it from the logs. */
export const fsrsSnapshotSchema = z.object({
  due: timestampSchema,
  stability: z.number().min(0),
  difficulty: z.number().min(0),
  state: z.enum(FSRS_STATES),
  reps: z.number().int().min(0),
  lapses: z.number().int().min(0),
});

export const schedulingEntrySchema = z.object({
  cardId: cardIdSchema,
  fsrs: fsrsSnapshotSchema,
});

export type Rating = z.infer<typeof ratingSchema>;
export type ReviewLog = z.infer<typeof reviewLogSchema>;
export type FsrsSnapshot = z.infer<typeof fsrsSnapshotSchema>;
export type SchedulingEntry = z.infer<typeof schedulingEntrySchema>;

// The format of the answers stored in answers/<version>/.
import { z } from 'zod';

import type { MessageResponse } from '../../api';

const usageSchema = z.object({
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  cacheCreationInputTokens: z.number().int().min(0),
  cacheReadInputTokens: z.number().int().min(0),
});

export const storedAnswerSchema = z.object({
  /** `synthetic`: written by hand. `recorded`: a real answer from the API. */
  origin: z.enum(['synthetic', 'recorded']),
  note: z.string().optional(),
  promptVersion: z.string().optional(),
  recordedAt: z.string().optional(),
  response: z.object({
    model: z.string(),
    stopReason: z.string().nullable(),
    refusalCategory: z.string().nullable(),
    fallbackUsed: z.boolean(),
    usage: usageSchema,
    /** The cards of the answer, as the model wrote them. */
    cards: z.array(z.looseObject({})),
  }),
});

export type StoredAnswer = z.infer<typeof storedAnswerSchema>;

export function toMessageResponse(stored: StoredAnswer): MessageResponse {
  const { cards, ...rest } = stored.response;
  return { ...rest, text: JSON.stringify({ cards }) };
}

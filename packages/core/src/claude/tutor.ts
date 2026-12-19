// The tutor (MVP 2): after a wrong answer, one request that explains why the chosen option is
// wrong and may draft a contrast card. The card is only offered: the user decides to add it.
import { z } from 'zod';

import type { CancelSignal } from '../ports';
import { cardContentSchema, type Card, type CardContent } from '../schema/card';
import { LIMITS } from '../schema/common';
import { generationProfileSchema, type GenerationProfile } from '../schema/profile';
import type { ClaudeApi, MessageRequest, MessageUsage } from './api';
import { cardRuleProblems } from './check';
import { DEFAULT_DRAFT_MODEL } from './draft';
import { ClaudeError } from './errors';
import {
  buildTutorContent,
  buildTutorSystem,
  TUTOR_JSON_SCHEMA,
  TUTOR_PROMPT_VERSION,
} from './prompts/tutor-v1';

export interface TutorInput {
  card: Card;
  /** The options the user chose. At least one of them is wrong. */
  chosenOptionIds: readonly string[];
  /** The generation profile of the card's collection. It goes in every request (F4). */
  profile: GenerationProfile;
  /** A model id of the provider that `api` reaches. Without it, the default Claude model. */
  model?: string;
  signal?: CancelSignal;
}

export interface TutorResult {
  promptVersion: string;
  model: string;
  explanation: string;
  /**
   * A card that tests the difference, with the source of the card it came from, or null when the
   * answer had none or it broke a rule of a card.
   */
  contrast: CardContent | null;
  usage: MessageUsage;
}

const answerSchema = z.object({
  explanation: z.string(),
  contrastCards: z.array(z.looseObject({})),
});

export function buildTutorRequest(input: TutorInput): MessageRequest {
  const profile = generationProfileSchema.parse(input.profile);
  return {
    model: input.model ?? DEFAULT_DRAFT_MODEL,
    max_tokens: 8_000,
    system: buildTutorSystem(profile),
    messages: [{ role: 'user', content: buildTutorContent(input.card, input.chosenOptionIds) }],
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: TUTOR_JSON_SCHEMA },
    },
    fallbacks: 'default',
  };
}

/** The contrast card as a card of the collection, or null when it breaks a rule of a card. */
function contrastOf(raw: unknown, original: Card): CardContent | null {
  const parsed = cardContentSchema.safeParse({
    ...(raw as object),
    // It comes from the same source as the card it contrasts with.
    source: original.source,
  });
  if (!parsed.success) return null;
  const card = parsed.data;
  const problems = cardRuleProblems(card, {
    optionsPerCard: original.options.length,
    answers: 1,
  });
  if (problems.length > 0) return null;
  return {
    ...card,
    question: card.question.trim(),
    explanation: card.explanation.trim(),
    options: card.options.map((option) => ({ id: option.id, text: option.text.trim() })),
    tags: [...new Set(card.tags.map((tag) => tag.trim().toLowerCase()))].slice(0, LIMITS.maxTags),
  };
}

/** Asks the tutor about a wrong answer. Throws a `ClaudeError` when there is no usable answer. */
export async function askTutor(api: ClaudeApi, input: TutorInput): Promise<TutorResult> {
  const response = await api.createMessage(buildTutorRequest(input), { signal: input.signal });
  if (response.stopReason === 'refusal') {
    throw new ClaudeError('refusal', { refusalCategory: response.refusalCategory ?? undefined });
  }
  if (response.stopReason === 'max_tokens') throw new ClaudeError('truncated');
  let json: unknown;
  try {
    json = JSON.parse(response.text);
  } catch {
    throw new ClaudeError('invalid-response');
  }
  const parsed = answerSchema.safeParse(json);
  const explanation = parsed.success ? parsed.data.explanation.trim() : '';
  if (!parsed.success || explanation === '') throw new ClaudeError('invalid-response');
  const first = parsed.data.contrastCards[0];
  return {
    promptVersion: TUTOR_PROMPT_VERSION,
    model: response.model,
    explanation,
    contrast: first === undefined ? null : contrastOf(first, input.card),
    usage: response.usage,
  };
}

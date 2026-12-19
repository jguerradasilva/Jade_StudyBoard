// The quality check of drafts (MVP 2): one request per capture that judges its drafts against the
// page and the generation profile, and returns a verdict for each. The verdicts are advice: the
// user still keeps or discards every draft.
import { z } from 'zod';

import type { CapturedPage } from '../capture/capture';
import type { CancelSignal } from '../ports';
import type { DraftCard, DraftQuality } from '../schema/card';
import { generationProfileSchema, type GenerationProfile } from '../schema/profile';
import type { ClaudeApi, MessageRequest, MessageUsage } from './api';
import { DEFAULT_DRAFT_MODEL } from './draft';
import { ClaudeError } from './errors';
import {
  buildQualityContent,
  buildQualitySystem,
  QUALITY_JSON_SCHEMA,
  QUALITY_PROMPT_VERSION,
} from './prompts/quality-v1';

export interface QualityInput {
  capture: CapturedPage;
  /** The generation profile of the collection. It goes in every request (F4). */
  profile: GenerationProfile;
  drafts: readonly DraftCard[];
  /** A model id of the provider that `api` reaches. Without it, the default Claude model. */
  model?: string;
  signal?: CancelSignal;
}

export interface QualityResult {
  promptVersion: string;
  model: string;
  /** One per draft, in the order given. Null for a draft the answer left out. */
  verdicts: (DraftQuality | null)[];
  usage: MessageUsage;
}

const answerSchema = z.object({
  reviews: z.array(
    z.looseObject({
      number: z.number().int(),
      verdict: z.enum(['ok', 'weak']),
      problems: z.array(z.string()),
    }),
  ),
});

/** Room for a short review of each draft plus the model's own reasoning. */
function maxTokensFor(draftCount: number): number {
  return Math.min(32_000, 4_000 + draftCount * 600);
}

export function buildQualityRequest(input: QualityInput): MessageRequest {
  const profile = generationProfileSchema.parse(input.profile);
  return {
    model: input.model ?? DEFAULT_DRAFT_MODEL,
    max_tokens: maxTokensFor(input.drafts.length),
    system: buildQualitySystem(profile),
    messages: [
      {
        role: 'user',
        content: buildQualityContent({ capture: input.capture, drafts: input.drafts }),
      },
    ],
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: QUALITY_JSON_SCHEMA },
    },
    fallbacks: 'default',
  };
}

/** Cuts a problem to one tidy line the user can read. */
function tidyProblem(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 300 ? `${line.slice(0, 297)}...` : line;
}

/**
 * Judges the drafts of a capture. Throws a `ClaudeError` when there is no usable answer.
 */
export async function checkDraftsQuality(
  api: ClaudeApi,
  input: QualityInput,
): Promise<QualityResult> {
  if (input.drafts.length === 0) {
    throw new ClaudeError('nothing-to-draft');
  }
  const response = await api.createMessage(buildQualityRequest(input), { signal: input.signal });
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
  if (!parsed.success) throw new ClaudeError('invalid-response');

  const verdicts: (DraftQuality | null)[] = input.drafts.map(() => null);
  for (const review of parsed.data.reviews) {
    const index = review.number - 1;
    if (index < 0 || index >= verdicts.length || verdicts[index] !== null) continue;
    const problems = review.problems.map(tidyProblem).filter((text) => text !== '');
    // A "weak" without a reason says nothing the user can act on.
    const weak = review.verdict === 'weak' && problems.length > 0;
    verdicts[index] = {
      verdict: weak ? 'weak' : 'ok',
      problems: weak ? problems.slice(0, 3) : [],
      promptVersion: QUALITY_PROMPT_VERSION,
    };
  }
  return {
    promptVersion: QUALITY_PROMPT_VERSION,
    model: response.model,
    verdicts,
    usage: response.usage,
  };
}

import type { CapturedPage } from '../capture/capture';
import type { CancelSignal } from '../ports';
import type { DraftCard } from '../schema/card';
import {
  draftSettingsSchema,
  generationProfileSchema,
  type DraftSettings,
  type GenerationProfile,
} from '../schema/profile';
import type { ClaudeApi, Effort, MessageRequest, MessageUsage } from './api';
import { checkDraftCard, parseAnswer } from './check';
import { ClaudeError } from './errors';
import {
  buildSystem,
  buildUserContent,
  OUTPUT_JSON_SCHEMA,
  PROMPT_VERSION,
  type DraftImage,
  type DraftScreenshot,
} from './prompts/index';

/** The models the user can choose in Settings. The first is the default (brief: stack). */
export const DRAFT_MODELS = ['claude-sonnet-5-5', 'claude-opus-5-5'] as const;
export type DraftModel = (typeof DRAFT_MODELS)[number];
export const DEFAULT_DRAFT_MODEL: DraftModel = 'claude-sonnet-5-5';
/** How Settings names each model. */
export const DRAFT_MODEL_LABELS: Record<DraftModel, string> = {
  'claude-sonnet-5-5': 'Claude Sonnet 5.5',
  'claude-opus-5-5': 'Claude Opus 5.5',
};
export const DEFAULT_DRAFT_EFFORT: Effort = 'medium';

/** Images sent with one request, at most. */
export const MAX_DRAFT_IMAGES = 20;
/** Screenshot parts sent with one request, at most. A longer page is cut at this many. */
export const MAX_DRAFT_SCREENSHOTS = 8;

/** A capture with less text than this and no image has nothing to draft from. */
const MIN_PAGE_CHARS = 200;

export interface DraftInput {
  capture: CapturedPage;
  /** The generation profile of the collection. It goes in every request (F4). */
  profile: GenerationProfile;
  settings: DraftSettings;
  /** Images of the capture to send, already fetched and sized by the app. */
  images?: readonly DraftImage[];
  /** Screenshots of the page (F7), in page order, already sized by the app. */
  screenshots?: readonly DraftScreenshot[];
  /** A model id of the provider that `api` reaches. Without it, the default Claude model. */
  model?: string;
  effort?: Effort;
  /** Also send navigation, footer and other page furniture. Off by default. */
  includeChrome?: boolean;
  signal?: CancelSignal;
}

export interface DraftedCard {
  card: DraftCard;
  /** False when the quoted excerpt is not in the captured text: worth a look before keeping. */
  excerptFound: boolean;
}

export interface RejectedCard {
  /** Position of the card in the answer, from 0. */
  index: number;
  reasons: string[];
}

export interface DraftResult {
  promptVersion: string;
  /** The model that wrote the cards. */
  model: string;
  /** True when the chosen model declined and another one answered. */
  fallbackUsed: boolean;
  cards: DraftedCard[];
  /** Cards the model returned that failed a check, with the reason. They are not shown as drafts. */
  rejected: RejectedCard[];
  usage: MessageUsage;
}

/** Room for the cards plus the model's own reasoning, which counts against the same limit. */
function maxTokensFor(settings: DraftSettings): number {
  const perCard = 500 + settings.optionsPerCard * 120;
  return Math.min(48_000, 6_000 + settings.cardCount * perCard * 2);
}

/** Builds the request for a draft. Exported so tests and tools can look at what would be sent. */
export function buildDraftRequest(input: DraftInput): {
  request: MessageRequest;
  pageText: string;
} {
  const profile = generationProfileSchema.parse(input.profile);
  const settings = draftSettingsSchema.parse(input.settings);
  const { content, pageText } = buildUserContent({
    capture: input.capture,
    images: (input.images ?? []).slice(0, MAX_DRAFT_IMAGES),
    screenshots: (input.screenshots ?? []).slice(0, MAX_DRAFT_SCREENSHOTS),
    settings,
    includeChrome: input.includeChrome,
  });
  return {
    pageText,
    request: {
      model: input.model ?? DEFAULT_DRAFT_MODEL,
      max_tokens: maxTokensFor(settings),
      system: buildSystem(profile),
      messages: [{ role: 'user', content }],
      output_config: {
        effort: input.effort ?? DEFAULT_DRAFT_EFFORT,
        format: { type: 'json_schema', schema: OUTPUT_JSON_SCHEMA },
      },
      fallbacks: 'default',
    },
  };
}

/**
 * Drafts cards from a capture (F10). Returns the cards that pass every check and reports the
 * others with the reason. Throws a `ClaudeError` when there is no usable answer.
 */
export async function draftCards(api: ClaudeApi, input: DraftInput): Promise<DraftResult> {
  const { request, pageText } = buildDraftRequest(input);
  const hasImages = request.messages[0].content.some((block) => block.type === 'image');
  if (pageText.length < MIN_PAGE_CHARS && !hasImages) throw new ClaudeError('nothing-to-draft');

  const response = await api.createMessage(request, { signal: input.signal });
  if (response.stopReason === 'refusal') {
    throw new ClaudeError('refusal', { refusalCategory: response.refusalCategory ?? undefined });
  }
  if (response.stopReason === 'max_tokens') throw new ClaudeError('truncated');
  const rawCards = parseAnswer(response.text);
  if (!rawCards) throw new ClaudeError('invalid-response');

  const cards: DraftedCard[] = [];
  const rejected: RejectedCard[] = [];
  rawCards.forEach((raw, index) => {
    const check = checkDraftCard(raw, {
      optionsPerCard: input.settings.optionsPerCard,
      capturedText: pageText,
    });
    if (!check.ok) rejected.push({ index, reasons: check.reasons });
    // More cards than were asked for are dropped without a report.
    else if (cards.length < input.settings.cardCount) {
      cards.push({ card: check.card, excerptFound: check.excerptFound });
    }
  });
  return {
    promptVersion: PROMPT_VERSION,
    model: response.model,
    fallbackUsed: response.fallbackUsed,
    cards,
    rejected,
    usage: response.usage,
  };
}

export type KeyCheck = { ok: true } | { ok: false; error: ClaudeError };

/**
 * Checks an API key without spending tokens (F1). A key the API refuses and a failure to reach
 * the API are told apart by `error.kind`.
 */
export async function validateApiKey(
  api: ClaudeApi,
  options: { signal?: CancelSignal } = {},
): Promise<KeyCheck> {
  try {
    await api.checkKey(options);
    return { ok: true };
  } catch (error) {
    if (error instanceof ClaudeError) return { ok: false, error };
    return { ok: false, error: new ClaudeError('network') };
  }
}

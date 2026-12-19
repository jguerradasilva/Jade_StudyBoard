// Drafting cards from a capture (F4, F9, F10, F20), without any screen or platform: one request at
// a time, with the generation profile of the collection and the model chosen on this device, and
// the capture and its drafts stored once the answer is in. The apps hand in the key, the client
// and the images; both apps draft through this.
import { isChrome } from '../capture/linearize';
import type { CapturedPage } from '../capture/capture';
import {
  draftCards,
  MAX_DRAFT_IMAGES,
  MAX_DRAFT_SCREENSHOTS,
  type DraftResult,
} from '../claude/draft';
import type { ClaudeApi } from '../claude/api';
import { createChatClaudeApi, type ChatRelay } from '../claude/chat';
import { CHAT_MODELS, PROVIDER_NAMES, type Provider } from '../claude/providers';
import { checkDraftsQuality, type QualityResult } from '../claude/quality';
import { ClaudeError, type ClaudeErrorKind } from '../claude/errors';
import type { DraftImage, DraftScreenshot } from '../claude/prompts/index';
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { getCollection } from '../db/repositories/collections';
import {
  addDrafts,
  deleteCapture,
  type StoredDraft,
  getCapture,
  listDrafts,
  saveCapture,
  setDraftQuality,
} from '../db/repositories/drafts';
import { LIMITS } from '../schema/common';
import type { DraftSettings } from '../schema/profile';
import { createDraftTriage } from './draft-triage';
import { activeModel, getDevicePreferences } from './preferences';
import { coreMessages } from '../i18n/index';

/**
 * Why no drafts were stored. Besides the kinds of the Claude client: `missing-key`: no API key on
 * this device; `stale-capture`: the capture is not waiting any more; `busy`: a request is already
 * running; `no-cards`: the answer had no card that passed the checks.
 */
export type DraftFailureKind =
  ClaudeErrorKind | 'missing-key' | 'stale-capture' | 'busy' | 'no-cards';

export interface DraftFailure {
  ok: false;
  kind: DraftFailureKind;
  message: string;
}

export interface DraftJob {
  collectionId: string;
  /** What to draft from: already cut down to what the user kept. */
  capture: CapturedPage;
  images: readonly DraftImage[];
  screenshots: readonly DraftScreenshot[];
  includeChrome: boolean;
  settings: DraftSettings;
}

export type DraftRun = { ok: true; result: DraftResult } | DraftFailure;
export type QualityRun = { ok: true; result: QualityResult } | DraftFailure;

export interface Drafter {
  /** Runs a request. Throws `RecordNotFoundError` when the collection is gone. */
  run: (job: DraftJob) => Promise<DraftRun>;
  /**
   * Runs the quality check of a stored capture's drafts (MVP 2), one request at a time with the
   * drafting requests. Throws `RecordNotFoundError` when the capture or its collection is gone.
   */
  review: (captureId: string, drafts: readonly StoredDraft[]) => Promise<QualityRun>;
  /**
   * Runs any other request with the key from the vault and the model chosen in Settings, one at
   * a time with the others (the tutor uses it).
   */
  ask: <T>(
    request: (api: ClaudeApi, options: { signal: AbortSignal; model: string }) => Promise<T>,
  ) => Promise<{ ok: true; result: T } | DraftFailure>;
  /** Stops the request that is running, if any. */
  cancel: () => void;
}

const fail = (kind: DraftFailureKind, message: string): DraftFailure => ({
  ok: false,
  kind,
  message,
});

export function createDrafter(services: {
  context: DbContext;
  /** The API key of a provider from the system vault of the device. Null: there is none. */
  readKey: (provider: Provider) => Promise<string | null>;
  /** A client for one use of a key, for the provider chosen on this device (ADR 028). */
  createClaudeApi: (apiKey: string, provider: Provider) => ClaudeApi;
  /**
   * The chat mode of this device (ADR 022): `relay` carries each prompt to the user, `cancel`
   * gives up the one waiting. Without it, the device drafts with its API key only.
   */
  chat?: { relay: ChatRelay; cancel: () => void };
}): Drafter {
  const { context, readKey, createClaudeApi, chat } = services;
  const inChat = () => chat !== undefined && getDevicePreferences(context).draftVia === 'chat';
  let running: AbortController | null = null;

  /**
   * Runs one request with the provider chosen on this device, unless another one is running.
   * `model` is that provider's model; the chat mode ignores it.
   */
  async function withKey<T>(
    request: (api: ClaudeApi, signal: AbortSignal, model: string) => Promise<T>,
  ): Promise<{ ok: true; result: T } | DraftFailure> {
    if (running) return fail('busy', coreMessages().drafting.busy);
    const controller = new AbortController();
    running = controller;
    try {
      const preferences = getDevicePreferences(context);
      const { provider } = preferences;
      const names = PROVIDER_NAMES[provider];
      if (chat && inChat()) {
        const model = CHAT_MODELS[provider];
        return {
          ok: true,
          result: await request(
            createChatClaudeApi(chat.relay, model),
            controller.signal,
            // A request names a model; through the chat nobody reads it.
            activeModel(preferences) ?? model,
          ),
        };
      }
      const key = await readKey(provider);
      if (key === null) {
        return fail(
          'missing-key',
          coreMessages().drafting.noKeyFor(names.company, names.assistant),
        );
      }
      const model = activeModel(preferences);
      // The key is there but no model was picked from the provider's list: Settings has it.
      if (model === null) {
        return fail('missing-key', coreMessages().drafting.noModelFor(names.company));
      }
      return {
        ok: true,
        result: await request(createClaudeApi(key, provider), controller.signal, model),
      };
    } catch (error) {
      if (error instanceof ClaudeError) return fail(error.kind, error.message);
      throw error;
    } finally {
      running = null;
    }
  }

  return {
    ask: (request) => withKey((api, signal, model) => request(api, { signal, model })),
    review: async (captureId, drafts) => {
      const capture = getCapture(context, captureId);
      if (!capture) throw new RecordNotFoundError('captures', captureId);
      const collection = getCollection(context, capture.collectionId);
      if (!collection) throw new RecordNotFoundError('collections', capture.collectionId);
      return withKey((api, signal, model) =>
        checkDraftsQuality(api, {
          capture: capture.payload,
          // The generation profile of the collection goes in every request (F4).
          profile: collection.generationProfile,
          drafts: drafts.map((draft) => draft.card),
          model,
          signal,
        }),
      );
    },
    cancel: () => {
      running?.abort();
      chat?.cancel();
    },
    run: async (job) => {
      const collection = getCollection(context, job.collectionId);
      if (!collection) throw new RecordNotFoundError('collections', job.collectionId);
      const run = await withKey((api, signal, model) =>
        draftCards(api, {
          capture: job.capture,
          // The generation profile of the collection goes in every request (F4).
          profile: collection.generationProfile,
          settings: job.settings,
          // The model chosen in Settings on this device (F1).
          model,
          // The chat mode carries text only: a capture of images alone has nothing to draft from.
          images: inChat() ? [] : job.images.slice(0, MAX_DRAFT_IMAGES),
          screenshots: inChat() ? [] : job.screenshots.slice(0, MAX_DRAFT_SCREENSHOTS),
          includeChrome: job.includeChrome,
          signal,
        }),
      );
      if (run.ok && run.result.cards.length === 0) {
        return fail('no-cards', coreMessages().drafting.noUsableCards);
      }
      return run;
    },
  };
}

export type DraftCreateResult =
  | {
      ok: true;
      /** The stored capture the drafts belong to. */
      captureId: string;
      draftCount: number;
      /** Cards of the answer that failed a check and were left out. */
      rejectedCount: number;
      /** Drafts whose quoted excerpt was not found in the captured text. */
      unverifiedCount: number;
      /** Another model answered because the chosen one declined. */
      fallbackUsed: boolean;
    }
  | DraftFailure;

/**
 * Drafts from what the user kept of a capture and stores the capture with its drafts for the
 * triage. Only what the user kept is stored: it is what the cards were drafted from.
 */
export async function draftFromCapture(
  context: DbContext,
  drafter: Drafter,
  job: DraftJob,
): Promise<DraftCreateResult> {
  const run = await drafter.run(job);
  if (!run.ok) return run;
  const { result } = run;
  const stored = saveCapture(context, { collectionId: job.collectionId, capture: job.capture });
  try {
    addDrafts(
      context,
      stored.id,
      result.cards.map((drafted) => drafted.card),
    );
  } catch (error) {
    deleteCapture(context, stored.id);
    throw error;
  }
  return {
    ok: true,
    captureId: stored.id,
    draftCount: result.cards.length,
    rejectedCount: result.rejected.length,
    unverifiedCount: result.cards.filter((drafted) => !drafted.excerptFound).length,
    fallbackUsed: result.fallbackUsed,
  };
}

export type RegenerateResult =
  { ok: true; rejectedCount: number; fallbackUsed: boolean } | DraftFailure;

/**
 * Drafts again from a stored capture (F20), as many cards with as many options as the drafts it
 * replaces, with the user's adjustment. The new drafts take the place of the old ones.
 */
export async function regenerateDrafts(
  context: DbContext,
  drafter: Drafter,
  input: {
    captureId: string;
    adjustment: string;
    images?: readonly DraftImage[];
    screenshots?: readonly DraftScreenshot[];
  },
): Promise<RegenerateResult> {
  const stored = getCapture(context, input.captureId);
  const drafts = listDrafts(context, input.captureId);
  const first = drafts[0];
  if (!stored || !first) throw new RecordNotFoundError('captures', input.captureId);
  const adjustment = input.adjustment.trim();
  const run = await drafter.run({
    collectionId: stored.collectionId,
    capture: stored.payload,
    images: input.images ?? [],
    screenshots: input.screenshots ?? [],
    // The stored capture holds only what the user kept: furniture is there if they kept it.
    includeChrome: stored.payload.frames.some((frame) =>
      frame.blocks.some((block) => isChrome(block.role)),
    ),
    settings: {
      cardCount: Math.min(drafts.length, LIMITS.maxCardsPerImport),
      optionsPerCard: first.card.options.length,
      ...(adjustment === '' ? {} : { adjustment }),
    },
  });
  if (!run.ok) return run;
  createDraftTriage({ context, captureId: input.captureId }).replaceAll(
    run.result.cards.map((drafted) => drafted.card),
  );
  return {
    ok: true,
    rejectedCount: run.result.rejected.length,
    fallbackUsed: run.result.fallbackUsed,
  };
}

export type QualityCheckResult =
  | {
      ok: true;
      /** Drafts that got a verdict. */
      checkedCount: number;
      weakCount: number;
    }
  | DraftFailure;

/**
 * Runs the quality check on the drafts of a capture that are not discarded, and stores each
 * verdict with its draft (MVP 2). The verdicts are advice; nothing is kept or discarded.
 */
export async function checkCaptureQuality(
  context: DbContext,
  drafter: Drafter,
  captureId: string,
): Promise<QualityCheckResult> {
  const drafts = listDrafts(context, captureId).filter((draft) => draft.decision !== 'discard');
  if (drafts.length === 0) return fail('no-cards', coreMessages().drafting.noDraftsToCheck);
  const run = await drafter.review(captureId, drafts);
  if (!run.ok) return run;
  // A draft edited while the check ran is not the one that was judged.
  const now = new Map(listDrafts(context, captureId).map((draft) => [draft.id, draft]));
  let checkedCount = 0;
  let weakCount = 0;
  drafts.forEach((draft, index) => {
    const verdict = run.result.verdicts[index];
    const current = now.get(draft.id);
    if (!verdict || !current || JSON.stringify(current.card) !== JSON.stringify(draft.card)) return;
    setDraftQuality(context, draft.id, verdict);
    checkedCount += 1;
    if (verdict.verdict === 'weak') weakCount += 1;
  });
  return { ok: true, checkedCount, weakCount };
}

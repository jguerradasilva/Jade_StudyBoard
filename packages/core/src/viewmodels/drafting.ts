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
import { ClaudeError, type ClaudeErrorKind } from '../claude/errors';
import type { DraftImage, DraftScreenshot } from '../claude/prompts/index';
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { getCollection } from '../db/repositories/collections';
import {
  addDrafts,
  deleteCapture,
  getCapture,
  listDrafts,
  saveCapture,
} from '../db/repositories/drafts';
import { LIMITS } from '../schema/common';
import type { DraftSettings } from '../schema/profile';
import { createDraftTriage } from './draft-triage';
import { getDevicePreferences } from './preferences';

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

export interface Drafter {
  /** Runs a request. Throws `RecordNotFoundError` when the collection is gone. */
  run: (job: DraftJob) => Promise<DraftRun>;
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
  /** The API key from the system vault of the device. Null: there is none. */
  readKey: () => Promise<string | null>;
  createClaudeApi: (apiKey: string) => ClaudeApi;
}): Drafter {
  const { context, readKey, createClaudeApi } = services;
  let running: AbortController | null = null;

  return {
    cancel: () => {
      running?.abort();
    },
    run: async (job) => {
      if (running) return fail('busy', 'A draft request is already running.');
      const collection = getCollection(context, job.collectionId);
      if (!collection) throw new RecordNotFoundError('collections', job.collectionId);
      const controller = new AbortController();
      running = controller;
      try {
        const key = await readKey();
        if (key === null) {
          return fail('missing-key', 'Add your Anthropic API key in Settings first.');
        }
        const result = await draftCards(createClaudeApi(key), {
          capture: job.capture,
          // The generation profile of the collection goes in every request (F4).
          profile: collection.generationProfile,
          settings: job.settings,
          // The model chosen in Settings on this device (F1).
          model: getDevicePreferences(context).draftModel,
          images: job.images.slice(0, MAX_DRAFT_IMAGES),
          screenshots: job.screenshots.slice(0, MAX_DRAFT_SCREENSHOTS),
          includeChrome: job.includeChrome,
          signal: controller.signal,
        });
        if (result.cards.length === 0) {
          return fail('no-cards', 'The answer had no usable cards. Try again.');
        }
        return { ok: true, result };
      } catch (error) {
        if (error instanceof ClaudeError) return fail(error.kind, error.message);
        throw error;
      } finally {
        running = null;
      }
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

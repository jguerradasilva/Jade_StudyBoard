// One draft request at a time, from the main process: the API key is read from the vault here,
// the generation profile is read from the database here, and neither comes from the renderer.
// No Electron in this file.
import {
  ClaudeError,
  draftCards,
  getCollection,
  getDevicePreferences,
  MAX_DRAFT_IMAGES,
  MAX_DRAFT_SCREENSHOTS,
  RecordNotFoundError,
  type CapturedPage,
  type ClaudeApi,
  type DbContext,
  type DraftResult,
  type DraftSettings,
} from '@jade/core';

import type { DraftFailureKind } from '../shared/capture';
import type { StoredImage } from './capture/service';
import type { KeyVault } from './key-vault';

export interface DraftJob {
  collectionId: string;
  /** What to draft from: already cut down to what the user kept. */
  capture: CapturedPage;
  images: readonly { id: number; image: StoredImage }[];
  screenshots: readonly StoredImage[];
  includeChrome: boolean;
  settings: DraftSettings;
}

export type DraftRun =
  { ok: true; result: DraftResult } | { ok: false; kind: DraftFailureKind; message: string };

export interface Drafter {
  /** Runs a request. Throws `RecordNotFoundError` when the collection is gone. */
  run: (job: DraftJob) => Promise<DraftRun>;
  /** Stops the request that is running, if any. */
  cancel: () => void;
}

const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

export function createDrafter(services: {
  context: DbContext;
  keyVault: KeyVault;
  createClaudeApi: (apiKey: string) => ClaudeApi;
}): Drafter {
  const { context, keyVault, createClaudeApi } = services;
  let running: AbortController | null = null;
  const fail = (kind: DraftFailureKind, message: string): DraftRun => ({
    ok: false,
    kind,
    message,
  });

  return {
    cancel: () => {
      running?.abort();
    },
    run: async (job) => {
      if (running) return fail('busy', 'A draft request is already running.');
      const collection = getCollection(context, job.collectionId);
      if (!collection) throw new RecordNotFoundError('collections', job.collectionId);
      const key = await keyVault.read();
      if (key === null) return fail('missing-key', 'Add your Anthropic API key in Settings first.');

      const controller = new AbortController();
      running = controller;
      try {
        const result = await draftCards(createClaudeApi(key), {
          capture: job.capture,
          // The generation profile of the collection goes in every request (F4).
          profile: collection.generationProfile,
          settings: job.settings,
          // The model chosen in Settings on this device (F1).
          model: getDevicePreferences(context).draftModel,
          images: job.images.slice(0, MAX_DRAFT_IMAGES).map(({ id, image }) => ({
            id,
            mediaType: image.mediaType,
            base64: toBase64(image.bytes),
          })),
          screenshots: job.screenshots.slice(0, MAX_DRAFT_SCREENSHOTS).map((image) => ({
            mediaType: image.mediaType,
            base64: toBase64(image.bytes),
          })),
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

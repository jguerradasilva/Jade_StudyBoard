// The main-process side of the contract in src/shared/ipc.ts. Every call is checked twice before
// it runs: where it came from (`isTrustedSender`) and what it carries (a schema per channel).
// This file does not import Electron, so the checks are tested without launching the app.
import { randomUUID } from 'node:crypto';

import {
  addDrafts,
  CAPTURE_LIMITS,
  captureFromText,
  checkRobots,
  ClaudeError,
  confirmDomainConsent,
  createCollection,
  DEFAULT_CARDS_PER_IMPORT,
  deleteCapture,
  describeRobots,
  domainOf,
  draftCards,
  endOfLocalDay,
  getCollection,
  getSetting,
  getWorkspaceSummary,
  LIMITS,
  listCaptureParts,
  MAX_DRAFT_IMAGES,
  MAX_DRAFT_SCREENSHOTS,
  needsDomainConsent,
  parseApiKey,
  RecordNotFoundError,
  saveCapture,
  selectCaptureParts,
  setSetting,
  validateApiKey,
  type CaptureExtras,
  type ClaudeApi,
  type DbContext,
  type RobotsInfo,
} from '@jade/core';
import { z } from 'zod';

import {
  EXTERNAL_LINKS,
  IPC_CHANNELS,
  isIpcChannel,
  type ApiKeyCheck,
  type AppInfo,
  type ExternalLink,
  type IpcChannel,
  type IpcInput,
  type IpcOutput,
  type IpcResult,
} from '../shared/ipc';
import type { CaptureOutcome, DraftCreateResult, DraftFailureKind } from '../shared/capture';
import type { CaptureFiles } from './capture/files';
import type { CaptureBrowser, PageCapture, StoredImage } from './capture/service';
import { toWebUrl } from './capture/web-url';
import type { KeyVault } from './key-vault';

interface Handler<C extends IpcChannel> {
  input: z.ZodType<IpcInput<C>>;
  run: (input: IpcInput<C>) => IpcOutput<C> | Promise<IpcOutput<C>>;
}

export type IpcHandlers = { [C in IpcChannel]: Handler<C> };

export interface IpcServices {
  context: DbContext;
  appInfo: AppInfo;
  keyVault: KeyVault;
  /** A client for one use of this key. The key goes no further than this function. */
  createClaudeApi: (apiKey: string) => ClaudeApi;
  /** Opens a page in the system browser. */
  openExternal: (url: string) => Promise<void>;
  captureBrowser: CaptureBrowser;
  /** Where the images of a stored capture are kept. */
  captureFiles: CaptureFiles;
  /** A small picture of an image as a `data:` address. Null when it cannot be shown. */
  thumbnailOf: (image: StoredImage) => string | null;
  /** For a failure that does not stop the call. The details stay in the main process. */
  reportError: (what: string, error: unknown) => void;
}

/** A capture waiting in the main process for the user to keep or drop it. */
interface PendingCapture {
  id: string;
  capture: PageCapture;
  /** The screenshot that was asked for with the capture. Null: none. */
  screenshotMode: 'visible' | 'full' | null;
}

/** The bytes of an image of a capture. An image with the address of another shares its bytes. */
function bytesOf(held: PageCapture, imageId: number): StoredImage | null {
  const info = held.images.find((entry) => entry.id === imageId);
  if (!info) return null;
  return held.imageData.get(info.duplicateOf ?? info.id) ?? null;
}

/** What the main process holds besides the text: only that can be offered as a part. */
function extrasOf(pending: PendingCapture): CaptureExtras {
  const held = pending.capture;
  return {
    availableImageIds: held.images
      .filter((info) => bytesOf(held, info.id) !== null)
      .map((info) => info.id),
    screenshot:
      pending.screenshotMode === null
        ? null
        : { mode: pending.screenshotMode, count: held.screenshotData.length },
  };
}

/** What the renderer gets of a waiting capture: its description, never the bytes. */
function outcomeOf(pending: PendingCapture): CaptureOutcome {
  const held = pending.capture;
  return {
    pendingId: pending.id,
    capture: held.capture,
    parts: listCaptureParts(held.capture, extrasOf(pending)),
    images: held.images,
    screenshots: held.screenshots,
    screenshotsComplete: held.screenshotsComplete,
    durationMs: held.durationMs,
  };
}

const toBase64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

function draftFailure(kind: DraftFailureKind, message: string): DraftCreateResult {
  return { ok: false, kind, message };
}

const noInput = z.null();

/** Local to this device: not part of the sync file. */
const KEY_SETUP_POSTPONED = 'desktop.apiKeySetupPostponed';

/** Longer than any key, short enough that nothing large crosses the bridge. */
const MAX_KEY_INPUT_LENGTH = 2048;

const LINK_NAMES = Object.keys(EXTERNAL_LINKS) as [ExternalLink, ...ExternalLink[]];

/** Longer than any id of the app (a prefix and a ULID, or a UUID). */
const MAX_ID_LENGTH = 64;
/** More parts than a capture can have: a few text parts, frames and images. */
const MAX_KEPT_PARTS = 1000;

/** Longer than any address a browser accepts in practice. */
const MAX_ADDRESS_LENGTH = 4096;
/** A window is never this large; the main process clamps the rectangle to the window anyway. */
const MAX_COORDINATE = 100_000;
const coordinate = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);

export function createIpcHandlers(services: IpcServices): IpcHandlers {
  const { context, appInfo, keyVault, createClaudeApi, openExternal, captureBrowser } = services;
  const { captureFiles, thumbnailOf, reportError } = services;

  // The last capture, with its image bytes, until the user keeps or discards it. One at a time:
  // a new capture replaces the one before.
  let pending: PendingCapture | null = null;
  // The draft request that is running, so it can be cancelled. One at a time.
  let drafting: AbortController | null = null;
  // What robots.txt said when the user was last asked about a site, to store with the answer.
  let asked: { domain: string; robots: RobotsInfo } | null = null;

  const check = async (key: string): Promise<ApiKeyCheck> => {
    const result = await validateApiKey(createClaudeApi(key));
    return result.ok
      ? { ok: true }
      : { ok: false, kind: result.error.kind, message: result.error.message };
  };

  return {
    'app:info': {
      input: noInput,
      run: () => appInfo,
    },
    'workspace:summary': {
      input: noInput,
      run: () => getWorkspaceSummary(context, { dayEnd: endOfLocalDay(context.clock.now()) }),
    },
    'collections:create': {
      // The rules for a name live in core; this only bounds what crosses the bridge.
      input: z.strictObject({ name: z.string().max(LIMITS.maxCollectionNameLength * 4) }),
      run: ({ name }) => {
        const collection = createCollection(context, { name });
        return { id: collection.id, name: collection.name };
      },
    },
    'collections:get': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH) }),
      run: ({ id }) => {
        const collection = getCollection(context, id);
        if (!collection) throw new RecordNotFoundError('collections', id);
        return { id: collection.id, name: collection.name, profile: collection.generationProfile };
      },
    },
    'apiKey:status': {
      input: noInput,
      run: async () => ({
        hasKey: await keyVault.has(),
        storage: await keyVault.storage(),
        setupPostponed: getSetting(context, KEY_SETUP_POSTPONED, z.boolean()) ?? false,
      }),
    },
    'apiKey:save': {
      input: z.strictObject({ key: z.string().max(MAX_KEY_INPUT_LENGTH) }),
      run: async ({ key }) => {
        const parsed = parseApiKey(key);
        if (!parsed.ok) return { ok: false, kind: 'format', message: parsed.message };
        const result = await check(parsed.key);
        // Only a key the API accepted is stored; a key that could not be checked is not.
        if (result.ok) await keyVault.store(parsed.key);
        return result;
      },
    },
    'apiKey:test': {
      input: noInput,
      run: async () => {
        const key = await keyVault.read();
        if (key === null) {
          return { ok: false, kind: 'missing', message: 'There is no API key on this computer.' };
        }
        return check(key);
      },
    },
    'apiKey:postponeSetup': {
      input: noInput,
      run: () => {
        setSetting(context, KEY_SETUP_POSTPONED, true);
        return null;
      },
    },
    'links:open': {
      input: z.strictObject({ link: z.enum(LINK_NAMES) }),
      run: async ({ link }) => {
        await openExternal(EXTERNAL_LINKS[link]);
        return null;
      },
    },
    'capture:show': {
      input: z.strictObject({
        bounds: z.strictObject({
          x: coordinate,
          y: coordinate,
          width: coordinate,
          height: coordinate,
        }),
      }),
      run: ({ bounds }) => {
        captureBrowser.show(bounds);
        return null;
      },
    },
    'capture:hide': {
      input: noInput,
      run: () => {
        captureBrowser.hide();
        return null;
      },
    },
    'capture:navigate': {
      input: z.strictObject({ address: z.string().max(MAX_ADDRESS_LENGTH) }),
      run: ({ address }) => {
        // Only the web: never a file, a page of the app or a script.
        const url = toWebUrl(address);
        if (url === null) {
          return { ok: false, message: 'Enter a web address, for example example.com/lesson.' };
        }
        captureBrowser.load(url);
        return { ok: true, url };
      },
    },
    'capture:history': {
      input: z.strictObject({ action: z.enum(['back', 'forward', 'reload', 'stop']) }),
      run: ({ action }) => {
        captureBrowser.history(action);
        return null;
      },
    },
    'capture:state': {
      input: noInput,
      run: () => captureBrowser.state(),
    },
    'capture:run': {
      input: z.strictObject({ screenshot: z.enum(['none', 'visible', 'full']) }),
      run: async ({ screenshot }) => {
        const url = captureBrowser.currentUrl();
        const domain = url === null ? null : domainOf(url);
        if (url === null || domain === null) {
          return { ok: false, reason: 'failed', message: 'Open a web page first.' };
        }
        // Checked here, in the main process: the interface cannot skip the question (F23).
        if (needsDomainConsent(context, url)) {
          const robots = await checkRobots(captureBrowser.getText, url, context.clock);
          asked = { domain, robots };
          return {
            ok: false,
            reason: 'consent-needed',
            domain,
            robots,
            robotsText: describeRobots(robots),
          };
        }
        const result = await captureBrowser.capture(screenshot);
        if (!result.ok) return { ok: false, reason: 'failed', message: result.message };
        // The page may have moved to another site while it was read (a redirect by script).
        if (needsDomainConsent(context, result.capture.url)) {
          return {
            ok: false,
            reason: 'failed',
            message: 'The page changed while it was being captured. Try again.',
          };
        }
        pending = {
          id: randomUUID(),
          capture: result,
          screenshotMode: screenshot === 'none' ? null : screenshot,
        };
        return { ok: true, ...outcomeOf(pending) };
      },
    },
    'capture:confirmConsent': {
      input: z.strictObject({ domain: z.string().min(1).max(255) }),
      run: ({ domain }) => {
        // The answer counts only for the site that is on show now: the one the user was asked
        // about. The interface cannot confirm a site by name.
        const url = captureBrowser.currentUrl();
        if (url === null || domainOf(url) !== domain) return { confirmed: false };
        confirmDomainConsent(context, {
          url,
          robots: asked?.domain === domain ? asked.robots : null,
        });
        asked = null;
        return { confirmed: true };
      },
    },
    'capture:discard': {
      input: z.strictObject({ pendingId: z.string().max(MAX_ID_LENGTH) }),
      run: ({ pendingId }) => {
        if (pending?.id === pendingId) pending = null;
        return null;
      },
    },
    'capture:paste': {
      input: z.strictObject({ text: z.string().max(CAPTURE_LIMITS.maxCharsPerFrame * 2) }),
      run: ({ text }) => {
        const result = captureFromText({ text, capturedAt: context.clock.now().toISOString() });
        if (!result.ok) {
          const reason = result.error.charAt(0).toUpperCase() + result.error.slice(1);
          return { ok: false, message: `${reason}.` };
        }
        pending = {
          id: randomUUID(),
          capture: {
            capture: result.capture,
            images: [],
            imageData: new Map(),
            screenshots: [],
            screenshotData: [],
            screenshotsComplete: true,
            durationMs: 0,
          },
          screenshotMode: null,
        };
        return { ok: true, ...outcomeOf(pending) };
      },
    },
    'capture:preview': {
      input: z.strictObject({
        pendingId: z.string().max(MAX_ID_LENGTH),
        partId: z.string().max(MAX_ID_LENGTH),
      }),
      run: ({ pendingId, partId }) => {
        if (pending?.id !== pendingId) return { dataUrl: null };
        const held = pending.capture;
        const imageId = /^image:(\d{1,6})$/.exec(partId)?.[1];
        const image =
          partId === 'screenshot'
            ? (held.screenshotData[0] ?? null)
            : imageId === undefined
              ? null
              : bytesOf(held, Number(imageId));
        return { dataUrl: image ? thumbnailOf(image) : null };
      },
    },
    'drafts:options': {
      input: noInput,
      run: () => ({
        defaultCardCount: DEFAULT_CARDS_PER_IMPORT,
        cardCount: { min: LIMITS.minCardsPerImport, max: LIMITS.maxCardsPerImport },
        optionsPerCard: { min: LIMITS.minOptions, max: LIMITS.maxOptions },
        maxFocusLength: LIMITS.maxFocusLength,
        maxImages: MAX_DRAFT_IMAGES,
        maxScreenshots: MAX_DRAFT_SCREENSHOTS,
      }),
    },
    'drafts:create': {
      input: z.strictObject({
        pendingId: z.string().max(MAX_ID_LENGTH),
        collectionId: z.string().max(MAX_ID_LENGTH),
        keptParts: z.array(z.string().max(MAX_ID_LENGTH)).max(MAX_KEPT_PARTS),
        // The ranges are core's (draftSettingsSchema); this only bounds what crosses the bridge.
        settings: z.strictObject({
          cardCount: z.number().int(),
          optionsPerCard: z.number().int(),
          focus: z.string().max(LIMITS.maxFocusLength),
        }),
      }),
      run: async ({ pendingId, collectionId, keptParts, settings }) => {
        if (drafting) return draftFailure('busy', 'A draft request is already running.');
        const waiting = pending;
        if (waiting?.id !== pendingId) {
          return draftFailure(
            'stale-capture',
            'This capture is not available any more. Capture the page again.',
          );
        }
        const collection = getCollection(context, collectionId);
        if (!collection) throw new RecordNotFoundError('collections', collectionId);
        const key = await keyVault.read();
        if (key === null) {
          return draftFailure('missing-key', 'Add your Anthropic API key in Settings first.');
        }

        const held = waiting.capture;
        const selection = selectCaptureParts(held.capture, keptParts, extrasOf(waiting));
        const images = selection.imageIds.flatMap((id) => {
          const image = bytesOf(held, id);
          return image ? [{ id, image }] : [];
        });
        const screenshots = selection.includeScreenshot ? held.screenshotData : [];
        const focus = settings.focus.trim();

        const controller = new AbortController();
        drafting = controller;
        try {
          const result = await draftCards(createClaudeApi(key), {
            capture: selection.capture,
            // The generation profile of the collection goes in every request (F4).
            profile: collection.generationProfile,
            settings: {
              cardCount: settings.cardCount,
              optionsPerCard: settings.optionsPerCard,
              ...(focus === '' ? {} : { focus }),
            },
            images: images.slice(0, MAX_DRAFT_IMAGES).map(({ id, image }) => ({
              id,
              mediaType: image.mediaType,
              base64: toBase64(image.bytes),
            })),
            screenshots: screenshots.slice(0, MAX_DRAFT_SCREENSHOTS).map((image) => ({
              mediaType: image.mediaType,
              base64: toBase64(image.bytes),
            })),
            includeChrome: selection.includeChrome,
            signal: controller.signal,
          });
          if (result.cards.length === 0) {
            return draftFailure(
              'no-cards',
              'The answer had no usable cards. Try again, or keep more of the page.',
            );
          }
          // Only what the user kept is stored: the capture is what the cards were drafted from.
          const stored = saveCapture(context, { collectionId, capture: selection.capture });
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
          try {
            await captureFiles.save(stored.id, { images, screenshots });
          } catch (error) {
            // The drafts are stored and paid for; without the files only drafting again from
            // this capture loses its images.
            reportError('saving the images of a capture', error);
          }
          if (pending?.id === pendingId) pending = null;
          return {
            ok: true,
            captureId: stored.id,
            draftCount: result.cards.length,
            rejectedCount: result.rejected.length,
            unverifiedCount: result.cards.filter((drafted) => !drafted.excerptFound).length,
            fallbackUsed: result.fallbackUsed,
          };
        } catch (error) {
          if (error instanceof ClaudeError) return draftFailure(error.kind, error.message);
          throw error;
        } finally {
          drafting = null;
        }
      },
    },
    'drafts:cancel': {
      input: noInput,
      run: () => {
        drafting?.abort();
        return null;
      },
    },
  };
}

/** The first problem of a value that broke a rule of core, as a sentence. */
function firstIssue(error: z.ZodError): string {
  const message = error.issues[0]?.message.trim() ?? '';
  if (message === '') return 'The value is not valid.';
  const sentence = message.charAt(0).toUpperCase() + message.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export type IpcDispatcher = (channel: unknown, input: unknown) => Promise<IpcResult<unknown>>;

/**
 * Turns the handlers into one function that never throws: a failure becomes a result the renderer
 * can show. What an unexpected error says stays here, because it can contain paths or SQL.
 * The input of a call is never passed on to `onInternalError`: it can be the API key.
 */
export function createIpcDispatcher(
  handlers: IpcHandlers,
  onInternalError: (channel: IpcChannel, error: unknown) => void = () => undefined,
): IpcDispatcher {
  const call = async <C extends IpcChannel>(
    channel: C,
    raw: unknown,
  ): Promise<IpcResult<IpcOutput<C>>> => {
    const handler: Handler<C> = handlers[channel];
    const input = handler.input.safeParse(raw);
    if (!input.success) {
      return { ok: false, code: 'invalid-input', message: 'The call does not match the contract.' };
    }
    try {
      return { ok: true, value: await handler.run(input.data) };
    } catch (error) {
      if (error instanceof z.ZodError) {
        return { ok: false, code: 'invalid-input', message: firstIssue(error) };
      }
      if (error instanceof RecordNotFoundError) {
        return { ok: false, code: 'not-found', message: 'This item does not exist any more.' };
      }
      onInternalError(channel, error);
      return { ok: false, code: 'internal', message: 'Something went wrong. Please try again.' };
    }
  };
  return (channel, input) => {
    if (!isIpcChannel(channel)) {
      return Promise.resolve({ ok: false, code: 'forbidden', message: 'Unknown call.' });
    }
    return call(channel, input);
  };
}

/** The part of Electron's `ipcMain` that is used here. */
export interface IpcRegistrar<Event> {
  handle: (channel: string, listener: (event: Event, input: unknown) => unknown) => void;
}

/** Registers one listener per channel of the contract. A call from anywhere else is refused. */
export function registerIpc<Event>(
  ipc: IpcRegistrar<Event>,
  dispatch: IpcDispatcher,
  isTrustedSender: (event: Event) => boolean,
): void {
  for (const channel of IPC_CHANNELS) {
    ipc.handle(channel, (event, input): Promise<IpcResult<unknown>> => {
      if (!isTrustedSender(event)) {
        return Promise.resolve({
          ok: false,
          code: 'forbidden',
          message: 'This call is not allowed.',
        });
      }
      return dispatch(channel, input);
    });
  }
}

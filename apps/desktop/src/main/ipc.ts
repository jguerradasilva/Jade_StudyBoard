// The main-process side of the contract in src/shared/ipc.ts. Every call is checked twice before
// it runs: where it came from (`isTrustedSender`) and what it carries (a schema per channel).
// This file does not import Electron, so the checks are tested without launching the app.
import { randomUUID } from 'node:crypto';

import {
  COURSE_LIMITS,
  createCourseRun,
  OUTLINE_ITEM_KINDS,
  OUTLINE_LIMITS,
  previousCourseProfile,
  readOutline,
  restoreCourseProfile,
  saveClearCourseDrafts,
  type CourseOutline,
  CAPTURE_LIMITS,
  captureFromText,
  coreMessages,
  getPlaylist,
  listPlaylists,
  MAX_MUSIC_ADDRESS_LENGTH,
  MAX_PLAYLIST_TITLE_LENGTH,
  removePlaylist,
  savePlaylist,
  YOUTUBE_MUSIC_HOME,
  type SavedPlaylist,
  checkRobots,
  confirmDomainConsent,
  createDraftTriage,
  createReviewSession,
  createExamSession,
  ExamHasNoCardsError,
  getExamSetup,
  listExamResults,
  STUDY_LIMITS,
  type ExamSession,
  createNote,
  deleteNote,
  listNotes,
  moveNote,
  updateNote,
  NOTE_COLORS,
  MAX_NOTE_LENGTH,
  currentMonth,
  getCalendarMonth,
  readEventForm,
  createEvent,
  updateEvent,
  deleteEvent,
  EVENT_KINDS,
  pomodoroSettingsSchema,
  type PomodoroTimer,
  deleteCard,
  createCollection,
  DEFAULT_CARDS_PER_IMPORT,
  describeRobots,
  DIFFICULTIES,
  DRAFT_MODEL_LABELS,
  DRAFT_MODELS,
  domainOf,
  DRAFT_DECISIONS,
  createDrafter,
  type ChatRelayQueue,
  DRAFT_VIA,
  setDraftVia,
  getBoardToday,
  adoptSuggestedModel,
  setProvider,
  setProviderModel,
  suggestModel,
  ClaudeError,
  MODEL_ID_PATTERN,
  PROVIDER_NAMES,
  PROVIDERS,
  draftFromCapture,
  editCard,
  regenerateDrafts,
  checkCaptureQuality,
  explainWrongAnswer,
  addContrastCard,
  type CardContent,
  removeCollection,
  exportCollection,
  editGenerationProfile,
  endOfLocalDay,
  EXPLANATION_LENGTHS,
  FSRS_STATES,
  getCard,
  getCollection,
  getCollectionCards,
  getDevicePreferences,
  getSetting,
  getWorkspaceSummary,
  importCollectionFile,
  attachCardMedia,
  linkPlayerOf,
  MEDIA_LIMITS,
  saveCardMedia,
  writeCollectionPackage,
  type CardMediaResult as CoreCardMediaResult,
  type MediaStore,
  LIMITS,
  listCaptureParts,
  listCapturesWithDrafts,
  MAX_DRAFT_IMAGES,
  MAX_DRAFT_SCREENSHOTS,
  needsDomainConsent,
  parseApiKey,
  QUESTION_LENGTHS,
  QUESTION_STYLES,
  RATINGS,
  RecordNotFoundError,
  renameCollection,
  selectCaptureParts,
  setDraftModel,
  setAnswerSounds,
  setReminder,
  setSyncFolder,
  getStudyStats,
  dismissSourceAlert,
  checkSourcesAgainstCapture,
  getCollectionReadiness,
  setSetting,
  validateApiKey,
  type CaptureExtras,
  type ClaudeApi,
  type ListedProvider,
  type Provider,
  type Collection,
  type DbContext,
  type FolderSyncer,
  type RandomSource,
  type ReviewSession,
  type RobotsInfo,
  draftViaLabels,
  getLocale,
  interfaceLanguage,
  LOCALE_NAMES,
  LOCALES,
  setLanguage,
  setLocale,
  createPage,
  deletePage,
  getPage,
  listPages,
  MAX_PAGE_TEXT_LENGTH,
  savePage,
  strokeSchema,
} from '@jade/core';
import { z } from 'zod';

import {
  EXTERNAL_LINKS,
  IPC_CHANNELS,
  isIpcChannel,
  POMODORO_ACTIONS,
  type ApiKeyCheck,
  type AppInfo,
  type CardMediaResult,
  type ExternalLink,
  ASSISTANT_SITES,
  type AssistantSite,
  type IpcChannel,
  type PreferencesView,
  type IpcInput,
  type IpcOutput,
  type IpcResult,
} from '../shared/ipc';
import { WEB_PANES, type CaptureOutcome, type CollectionDetails } from '../shared/capture';
import type { CourseView } from '../shared/course';
import type { DraftsState } from '../shared/drafts';
import type { CaptureFiles } from './capture/files';
import type { LinkPlayerWindow } from './media-player';
import type { UserFiles } from './user-files';
import type {
  CaptureBrowser,
  MusicBrowser,
  PageCapture,
  StoredImage,
  WebPaneBrowser,
} from './capture/service';
import { isWebUrl, toWebUrl } from '@jade/core';
import type { KeyVault } from './key-vault';
import { mainMessages } from './messages';

interface Handler<C extends IpcChannel> {
  input: z.ZodType<IpcInput<C>>;
  run: (input: IpcInput<C>) => IpcOutput<C> | Promise<IpcOutput<C>>;
}

export type IpcHandlers = { [C in IpcChannel]: Handler<C> };

export interface IpcServices {
  context: DbContext;
  appInfo: AppInfo;
  /** One vault per provider (ADR 028): each key in a file of its own. */
  keyVaults: Record<Provider, KeyVault>;
  /** A client for one use of this key. The key goes no further than this function. */
  createClaudeApi: (apiKey: string, provider: Provider) => ClaudeApi;
  /** The models OpenAI or Gemini lists for a key. It doubles as the check of that key. */
  listModels: (apiKey: string, provider: ListedProvider) => Promise<string[]>;
  /** Opens a page in the system browser. */
  openExternal: (url: string) => Promise<void>;
  /** The save and open dialogs of the system, for export and import (F17). */
  userFiles: UserFiles;
  captureBrowser: CaptureBrowser;
  /** The second pane of the study browser (ADR 024). */
  assistantBrowser: WebPaneBrowser;
  /** The pane of YouTube Music (ADR 031). */
  musicBrowser: MusicBrowser;
  /** True when an app of this computer opens addresses of this kind (`spotify:…`). */
  hasAppFor: (address: string) => boolean;
  /** Where the images of a stored capture are kept. */
  captureFiles: CaptureFiles;
  /** A small picture of an image as a `data:` address. Null when it cannot be shown. */
  thumbnailOf: (image: StoredImage) => string | null;
  /** For a failure that does not stop the call. The details stay in the main process. */
  reportError: (what: string, error: unknown) => void;
  /** The id of this device, recorded on every review (ADR 003). */
  deviceId: string;
  /** Where the shuffle of a card's options gets its randomness. */
  random: RandomSource;
  /** Syncs with the folder of this computer (F25). */
  syncer: FolderSyncer;
  /** Asks for a folder with the system dialog. Null when the user cancelled. */
  pickFolder: () => Promise<string | null>;
  /** The prompt waiting for the Claude chat, in the chat mode (ADR 022). */
  chat: ChatRelayQueue;
  /** Puts a text on the system clipboard. */
  writeClipboard: (text: string) => void;
  /** The language tag of the system, for the interface when the user chose none (ADR 023). */
  systemLocale: string;
  /** The Pomodoro timer of this computer (ADR 025). It outlives the window. */
  pomodoro: PomodoroTimer;
  /** Where the video and audio files of the cards are kept (ADR 030). */
  mediaStore: MediaStore;
  /** The window that plays a media link, apart from the app. */
  linkPlayer: LinkPlayerWindow;
  /** Waits this long: the pause between two pages of a course run (ADR 034). */
  wait: (ms: number) => Promise<void>;
  /** A course run moved on. For the window, which is not asked. */
  courseChanged: (view: CourseView) => void;
}

/** A capture waiting in the main process for the user to keep or drop it. */
interface PendingCapture {
  id: string;
  capture: PageCapture;
  /** The screenshot that was asked for with the capture. Null: none. */
  screenshotMode: 'visible' | 'full' | null;
  /** Saved cards from this page whose excerpt was not on it (ADR 020). */
  sourceChangedCount: number;
}

/** The bytes of an image of a capture. An image with the address of another shares its bytes. */
/** An image as a draft request carries it. */
function encodeImage(image: StoredImage) {
  return { mediaType: image.mediaType, base64: Buffer.from(image.bytes).toString('base64') };
}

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
    sourceChangedCount: pending.sourceChangedCount,
  };
}

const noInput = z.null();

/**
 * What an editor sends for a card. The rules of a card are core's and come back as issues in
 * words; this only bounds the sizes of what crosses the bridge.
 */
const cardInput = z.strictObject({
  question: z.string().max(LIMITS.maxQuestionLength * 2),
  options: z
    .array(
      z.strictObject({
        id: z.string().max(8),
        text: z.string().max(LIMITS.maxOptionLength * 2),
      }),
    )
    .max(LIMITS.maxOptions * 2),
  correctOptionIds: z.array(z.string().max(8)).max(LIMITS.maxOptions * 2),
  explanation: z.string().max(LIMITS.maxExplanationLength * 2),
  source: z.strictObject({
    section: z.string().max(LIMITS.maxSectionLength * 2),
    excerpt: z.string().max(LIMITS.maxExcerptLength * 2),
  }),
  tags: z.array(z.string().max(LIMITS.maxTagLength * 2)).max(LIMITS.maxTags * 2),
});

/** A generation profile from the editor. Bounds only: core checks the rules. */
const profileInput = z.strictObject({
  styleInstructions: z.string().max(LIMITS.maxStyleInstructionsLength * 2),
  referenceQuestions: z
    .array(z.string().max(LIMITS.maxReferenceQuestionLength * 2))
    .max(LIMITS.maxReferenceQuestions * 2),
  questionLanguage: z.string().max(40),
  questionLength: z.enum(QUESTION_LENGTHS),
  difficulty: z.enum(DIFFICULTIES),
  explanationLength: z.enum(EXPLANATION_LENGTHS),
  defaultOptionsPerCard: z.number().int().min(0).max(100),
  examDomains: z
    .array(z.string().max(LIMITS.maxTagLength * 2))
    .max(LIMITS.maxExamDomains * 2)
    .optional(),
  questionStyle: z.enum(QUESTION_STYLES).optional(),
});

/** Local to this device: not part of the sync file. */
const KEY_SETUP_POSTPONED = 'desktop.apiKeySetupPostponed';

/** Longer than any key, short enough that nothing large crosses the bridge. */
const MAX_KEY_INPUT_LENGTH = 2048;

const LINK_NAMES = Object.keys(EXTERNAL_LINKS) as [ExternalLink, ...ExternalLink[]];
const ASSISTANT_SITE_NAMES = Object.keys(ASSISTANT_SITES) as [AssistantSite, ...AssistantSite[]];

/** Longer than any id of the app (a prefix and a ULID, or a UUID). */
const MAX_ID_LENGTH = 64;
/** More parts than a capture can have: a few text parts, frames and images. */
const MAX_KEPT_PARTS = 1000;
const captureId = z.string().max(MAX_ID_LENGTH);
const recordId = z.string().min(1).max(MAX_ID_LENGTH);
const mediaSide = z.enum(['question', 'explanation']);

/** Longer than any address a browser accepts in practice. */
const MAX_ADDRESS_LENGTH = 4096;
/** A window is never this large; the main process clamps the rectangle to the window anyway. */
const MAX_COORDINATE = 100_000;
const coordinate = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);

/** Far more than an answer of the most cards a request asks for, in pretty-printed JSON. */
const MAX_CHAT_ANSWER_LENGTH = 1_000_000;
/** Room for a prompt with the longest page a capture keeps. */
const MAX_CLIPBOARD_LENGTH = 4_000_000;

export function createIpcHandlers(services: IpcServices): IpcHandlers {
  const { context, appInfo, keyVaults, createClaudeApi, openExternal, captureBrowser } = services;
  const { listModels } = services;
  const { assistantBrowser, musicBrowser, hasAppFor } = services;
  const { captureFiles, thumbnailOf, reportError, deviceId, random, userFiles } = services;
  const { syncer, pickFolder, chat, writeClipboard, systemLocale, pomodoro } = services;
  const { mediaStore, linkPlayer, wait, courseChanged } = services;
  setLocale(interfaceLanguage(context, systemLocale));

  /**
   * Hands a saved playlist to the system (ADR 031): one of Spotify to the Spotify app when the
   * computer has it, anything else to the browser. Both addresses were built by core from the
   * ids of the saved entry, never from text of the renderer.
   */
  const openMusicOutside = (playlist: SavedPlaylist): Promise<void> =>
    openExternal(
      playlist.appUri !== null && hasAppFor(playlist.appUri) ? playlist.appUri : playlist.url,
    );

  // The last capture, with its image bytes, until the user keeps or discards it. One at a time:
  // a new capture replaces the one before.
  let pending: PendingCapture | null = null;
  const drafter = createDrafter({
    context,
    readKey: (provider) => keyVaults[provider].read(),
    createClaudeApi,
    chat,
  });

  // One course run at a time (ADR 034). It opens and reads pages through the capture browser
  // and asks through the drafter above, so a run and a draft request never overlap.
  const courseRun = createCourseRun({
    context,
    drafter,
    browser: { open: captureBrowser.open, read: captureBrowser.readText },
    wait,
  });
  /** The outline read last. A run only takes pages of it. */
  let outline: CourseOutline | null = null;
  const courseView = (): CourseView => {
    const run = courseRun.getState();
    return {
      run,
      canRestoreProfile:
        run.collectionId !== null && previousCourseProfile(context, run.collectionId) !== null,
    };
  };
  courseRun.subscribe(() => {
    courseChanged(courseView());
  });

  // One review at a time. The session holds the card on show and the order of its options; the
  // interface gets the answer and the explanation only in the state that follows an answer.
  let review: ReviewSession | null = null;
  /** A change of media is a change of the card: a review that shows it starts again. */
  const mediaSaved = (result: CoreCardMediaResult): CardMediaResult => {
    if (!result.ok) return { status: 'refused', message: result.message };
    review = null;
    return { status: 'saved', card: result.card };
  };
  const startReview = (collectionId: string | null): ReviewSession => {
    review = createReviewSession({
      context,
      random,
      deviceId,
      ...(collectionId === null ? {} : { collectionId }),
      dayEnd: () => endOfLocalDay(context.clock.now()),
    });
    return review;
  };
  const reviewNow = (): ReviewSession => review ?? startReview(null);
  // One exam simulation at a time (ADR 027). Its questions carry no answers until it ends.
  let exam: ExamSession | null = null;
  /** The contrast card the tutor offered, for the card it was offered for. */
  let contrastOffer: { cardId: string; contrast: CardContent } | null = null;

  /** The drafts of a capture as the Drafts screen shows them. */
  const draftsOf = (captureId: string): DraftsState => {
    // Without `savedCards`: the screen asks the collection for its cards when it needs them.
    const all = createDraftTriage({ context, captureId }).getState();
    return {
      status: all.status,
      captureId: all.captureId,
      collectionId: all.collectionId,
      title: all.title,
      url: all.url,
      drafts: all.drafts,
      keptCount: all.keptCount,
      undecidedCount: all.undecidedCount,
      discardedCount: all.discardedCount,
      canSave: all.canSave,
    };
  };
  /** The files of a capture that is finished are not needed any more. */
  const removeFiles = async (captureId: string) => {
    try {
      await captureFiles.remove(captureId);
    } catch (error) {
      reportError('removing the images of a capture', error);
    }
  };
  // What robots.txt said when the user was last asked about a site, to store with the answer.
  let asked: { domain: string; robots: RobotsInfo } | null = null;

  const providerNow = (): Provider => getDevicePreferences(context).provider;
  const failed = (error: unknown) => {
    const known = error instanceof ClaudeError ? error : new ClaudeError('network');
    return { ok: false as const, kind: known.kind, message: known.message };
  };
  /**
   * Asks the provider whether it takes the key. For OpenAI and Gemini the answer is the list of
   * models, and the first key that works also picks the model to start with.
   */
  const check = async (key: string, provider: Provider): Promise<ApiKeyCheck> => {
    if (provider === 'anthropic') {
      const result = await validateApiKey(createClaudeApi(key, provider));
      return result.ok ? { ok: true } : failed(result.error);
    }
    try {
      const models = await listModels(key, provider);
      adoptSuggestedModel(context, provider, models);
      return { ok: true };
    } catch (error) {
      return failed(error);
    }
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
        return detailsOf(collection);
      },
    },
    'apiKey:status': {
      input: noInput,
      run: async () => ({
        provider: providerNow(),
        hasKey: await keyVaults[providerNow()].has(),
        storage: await keyVaults[providerNow()].storage(),
        setupPostponed: getSetting(context, KEY_SETUP_POSTPONED, z.boolean()) ?? false,
        draftVia: getDevicePreferences(context).draftVia,
      }),
    },
    'apiKey:save': {
      input: z.strictObject({ key: z.string().max(MAX_KEY_INPUT_LENGTH) }),
      run: async ({ key }) => {
        const parsed = parseApiKey(key);
        if (!parsed.ok) return { ok: false, kind: 'format', message: parsed.message };
        // The key belongs to the provider chosen when the call arrived, whatever happens next.
        const provider = providerNow();
        const result = await check(parsed.key, provider);
        // Only a key the API accepted is stored; a key that could not be checked is not.
        if (result.ok) await keyVaults[provider].store(parsed.key);
        return result;
      },
    },
    'apiKey:test': {
      input: noInput,
      run: async () => {
        const provider = providerNow();
        const key = await keyVaults[provider].read();
        if (key === null) {
          return { ok: false, kind: 'missing', message: mainMessages().noKey };
        }
        return check(key, provider);
      },
    },
    'apiKey:postponeSetup': {
      input: noInput,
      run: () => {
        setSetting(context, KEY_SETUP_POSTPONED, true);
        return null;
      },
    },
    'preferences:get': {
      input: noInput,
      run: () => preferencesOf(context),
    },
    'preferences:setModel': {
      input: z.strictObject({ model: z.enum(DRAFT_MODELS) }),
      run: ({ model }) => {
        setDraftModel(context, model);
        return preferencesOf(context);
      },
    },
    'preferences:setReminder': {
      input: z.strictObject({
        enabled: z.boolean(),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      }),
      run: (reminder) => {
        setReminder(context, reminder);
        return preferencesOf(context);
      },
    },
    'preferences:setAnswerSounds': {
      input: z.strictObject({ enabled: z.boolean() }),
      run: ({ enabled }) => {
        setAnswerSounds(context, enabled);
        return preferencesOf(context);
      },
    },
    'preferences:setDraftVia': {
      input: z.strictObject({ via: z.enum(DRAFT_VIA) }),
      run: ({ via }) => {
        setDraftVia(context, via);
        return preferencesOf(context);
      },
    },
    'preferences:setProvider': {
      input: z.strictObject({ provider: z.enum(PROVIDERS) }),
      run: ({ provider }) => {
        setProvider(context, provider);
        return preferencesOf(context);
      },
    },
    'preferences:listModels': {
      input: noInput,
      run: async () => {
        const provider = providerNow();
        // Claude's models are the tested list: there is nothing to ask.
        if (provider === 'anthropic') return { ok: true, models: [], suggested: null };
        const key = await keyVaults[provider].read();
        if (key === null) {
          return { ok: false, kind: 'missing', message: mainMessages().noKey };
        }
        try {
          const models = await listModels(key, provider);
          return { ok: true, models, suggested: suggestModel(provider, models) };
        } catch (error) {
          return failed(error);
        }
      },
    },
    'preferences:setProviderModel': {
      input: z.strictObject({ model: z.string().regex(MODEL_ID_PATTERN) }),
      run: ({ model }) => {
        const provider = providerNow();
        // Claude's model is one of the tested list, set with `preferences:setModel`.
        if (provider !== 'anthropic') setProviderModel(context, provider, model);
        return preferencesOf(context);
      },
    },
    'preferences:setLanguage': {
      input: z.strictObject({ language: z.enum(LOCALES).nullable() }),
      run: ({ language }) => {
        setLanguage(context, language);
        setLocale(interfaceLanguage(context, systemLocale));
        return preferencesOf(context);
      },
    },
    'chat:answer': {
      input: z.strictObject({ text: z.string().max(MAX_CHAT_ANSWER_LENGTH) }),
      run: ({ text }) => chat.answer(text),
    },
    'chat:pending': {
      input: noInput,
      run: () => {
        const { pending } = chat.getState();
        return pending && { ...pending, provider: providerNow() };
      },
    },
    'clipboard:write': {
      input: z.strictObject({ text: z.string().max(MAX_CLIPBOARD_LENGTH) }),
      run: ({ text }) => {
        writeClipboard(text);
        return null;
      },
    },
    'stats:get': {
      input: z.strictObject({ collectionId: z.string().max(MAX_ID_LENGTH).nullable() }),
      run: ({ collectionId }) => getStudyStats(context, { collectionId }),
    },
    'stats:readiness': {
      input: z.strictObject({ collectionId: z.string().max(MAX_ID_LENGTH) }),
      run: ({ collectionId }) => getCollectionReadiness(context, collectionId),
    },
    'sync:status': {
      input: noInput,
      run: () => syncer.status(),
    },
    'sync:now': {
      input: noInput,
      run: () => syncer.run(),
    },
    'sync:chooseFolder': {
      input: noInput,
      run: async () => {
        const folder = await pickFolder();
        if (folder === null) return syncer.status();
        setSyncFolder(context, folder);
        return syncer.run();
      },
    },
    'sync:stop': {
      input: noInput,
      run: () => {
        setSyncFolder(context, null);
        return syncer.status();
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
          return { ok: false, message: mainMessages().enterAddress };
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
    'assistant:show': {
      input: z.strictObject({
        bounds: z.strictObject({
          x: coordinate,
          y: coordinate,
          width: coordinate,
          height: coordinate,
        }),
      }),
      run: ({ bounds }) => {
        assistantBrowser.show(bounds);
        return null;
      },
    },
    'assistant:hide': {
      input: noInput,
      run: () => {
        assistantBrowser.hide();
        return null;
      },
    },
    'assistant:navigate': {
      input: z.strictObject({ address: z.string().max(MAX_ADDRESS_LENGTH) }),
      run: ({ address }) => {
        const url = toWebUrl(address);
        if (url === null) {
          return { ok: false, message: mainMessages().enterAddress };
        }
        assistantBrowser.load(url);
        return { ok: true, url };
      },
    },
    'assistant:open': {
      input: z.strictObject({ site: z.enum(ASSISTANT_SITE_NAMES) }),
      run: ({ site }) => {
        assistantBrowser.load(ASSISTANT_SITES[site]);
        return null;
      },
    },
    'assistant:history': {
      input: z.strictObject({ action: z.enum(['back', 'forward', 'reload', 'stop']) }),
      run: ({ action }) => {
        assistantBrowser.history(action);
        return null;
      },
    },
    'assistant:state': {
      input: noInput,
      run: () => assistantBrowser.state(),
    },
    'web:openOutside': {
      input: z.strictObject({ pane: z.enum(WEB_PANES) }),
      run: async ({ pane }) => {
        const panes = { capture: captureBrowser, assistant: assistantBrowser, music: musicBrowser };
        // The address is the pane's own, never text of the renderer; only the web leaves the app.
        const url = panes[pane].outsideUrl();
        if (url === null || !isWebUrl(url)) return { opened: false };
        await openExternal(url);
        return { opened: true };
      },
    },
    'music:list': {
      input: noInput,
      run: () => listPlaylists(context),
    },
    'music:save': {
      input: z.strictObject({
        address: z.string().max(MAX_MUSIC_ADDRESS_LENGTH),
        title: z.string().max(MAX_PLAYLIST_TITLE_LENGTH),
      }),
      run: ({ address, title }) => savePlaylist(context, { address, title }),
    },
    'music:remove': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH) }),
      run: ({ id }) => ({ removed: removePlaylist(context, id) }),
    },
    'music:play': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH).nullable() }),
      run: async ({ id }) => {
        if (id === null) {
          musicBrowser.load(YOUTUBE_MUSIC_HOME);
          return { ok: true, where: 'here' };
        }
        const playlist = getPlaylist(context, id);
        if (playlist === null) return { ok: false, message: coreMessages().music.gone };
        if (playlist.service === 'youtubeMusic') {
          musicBrowser.load(playlist.url);
          return { ok: true, where: 'here' };
        }
        await openMusicOutside(playlist);
        return { ok: true, where: 'outside' };
      },
    },
    'music:openOutside': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH) }),
      run: async ({ id }) => {
        const playlist = getPlaylist(context, id);
        if (playlist === null) return { ok: false, message: coreMessages().music.gone };
        await openMusicOutside(playlist);
        return { ok: true, where: 'outside' };
      },
    },
    'music:show': {
      input: z.strictObject({
        bounds: z.strictObject({
          x: coordinate,
          y: coordinate,
          width: coordinate,
          height: coordinate,
        }),
      }),
      run: ({ bounds }) => {
        musicBrowser.show(bounds);
        return null;
      },
    },
    'music:hide': {
      input: noInput,
      run: () => {
        musicBrowser.hide();
        return null;
      },
    },
    'music:history': {
      input: z.strictObject({ action: z.enum(['back', 'forward', 'reload', 'stop']) }),
      run: ({ action }) => {
        musicBrowser.history(action);
        return null;
      },
    },
    'music:state': {
      input: noInput,
      run: () => musicBrowser.state(),
    },
    'music:stop': {
      input: noInput,
      run: () => {
        musicBrowser.close();
        return null;
      },
    },
    'capture:run': {
      input: z.strictObject({ screenshot: z.enum(['none', 'visible', 'full']) }),
      run: async ({ screenshot }) => {
        const url = captureBrowser.currentUrl();
        const domain = url === null ? null : domainOf(url);
        if (url === null || domain === null) {
          return { ok: false, reason: 'failed', message: mainMessages().openPageFirst };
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
            message: mainMessages().pageChanged,
          };
        }
        pending = {
          id: randomUUID(),
          capture: result,
          screenshotMode: screenshot === 'none' ? null : screenshot,
          // The saved cards of this page are checked now, before any draft request (ADR 020).
          sourceChangedCount: checkSourcesAgainstCapture(context, result.capture).changed,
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
    'course:outline': {
      input: noInput,
      run: async () => {
        const url = captureBrowser.currentUrl();
        const domain = url === null ? null : domainOf(url);
        if (url === null || domain === null) {
          return { ok: false, reason: 'failed', message: mainMessages().openPageFirst };
        }
        // The same question as for a capture, before anything of the site is read (F23).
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
        const read = await captureBrowser.outline();
        if (!read.ok) return { ok: false, reason: 'failed', message: read.message };
        const result = readOutline(read.raw, read.url);
        if (!result.ok) {
          return {
            ok: false,
            reason: 'failed',
            message: mainMessages().courseOutlineFailed(result.error),
          };
        }
        // The page may have moved to another site while it was read.
        if (needsDomainConsent(context, result.outline.url)) {
          return { ok: false, reason: 'failed', message: mainMessages().pageChanged };
        }
        if (result.outline.items.length === 0) {
          return { ok: false, reason: 'failed', message: mainMessages().courseNoLinks };
        }
        outline = result.outline;
        return { ok: true, outline };
      },
    },
    'course:start': {
      input: z.strictObject({
        collectionId: recordId,
        pages: z
          .array(
            z.strictObject({
              url: z.string().min(1).max(OUTLINE_LIMITS.maxHrefLength),
              kind: z.enum(OUTLINE_ITEM_KINDS),
            }),
          )
          .max(OUTLINE_LIMITS.maxItems),
        cardsPerLesson: z
          .number()
          .int()
          .min(COURSE_LIMITS.minCardsPerLesson)
          .max(COURSE_LIMITS.maxCardsPerLesson),
        checkQuality: z.boolean(),
      }),
      run: ({ collectionId, pages, cardsPerLesson, checkQuality }) => {
        const read = outline;
        if (!read) return { ok: false, message: mainMessages().courseOutlineFirst };
        // Only pages of the outline, in the order of the course, with the names it read: the
        // window says which of them and of what kind, never an address of its own.
        const ticked = new Map(pages.map((page) => [page.url, page.kind]));
        const items = read.items.flatMap((item) => {
          const kind = ticked.get(item.url);
          return kind === undefined
            ? []
            : [{ url: item.url, title: item.title, group: item.group, kind }];
        });
        const started = courseRun.start({
          collectionId,
          courseUrl: read.url,
          courseTitle: read.title,
          items,
          cardsPerLesson,
          checkQuality,
        });
        return started.ok ? { ok: true, view: courseView() } : started;
      },
    },
    'course:readPage': {
      input: z.strictObject({
        collectionId: recordId,
        kind: z.enum(OUTLINE_ITEM_KINDS),
        cardsPerLesson: z
          .number()
          .int()
          .min(COURSE_LIMITS.minCardsPerLesson)
          .max(COURSE_LIMITS.maxCardsPerLesson),
        checkQuality: z.boolean(),
        focus: z.string().max(LIMITS.maxFocusLength),
      }),
      run: async ({ collectionId, kind, cardsPerLesson, checkQuality, focus }) => {
        // The page is the one on show: the window says what kind it is, never its address.
        const url = captureBrowser.currentUrl();
        const domain = url === null ? null : domainOf(url);
        if (url === null || domain === null) {
          return { ok: false, reason: 'failed', message: mainMessages().openPageFirst };
        }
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
        const title = captureBrowser.state().title.trim() || url;
        const started = courseRun.start({
          collectionId,
          courseUrl: url,
          courseTitle: title,
          items: [{ url, title, group: null, kind }],
          cardsPerLesson,
          checkQuality,
          readAsShown: true,
          focus,
        });
        return started.ok
          ? { ok: true, view: courseView() }
          : { ok: false, reason: 'failed', message: started.message };
      },
    },
    'course:stop': {
      input: noInput,
      run: () => {
        courseRun.stop();
        return courseView();
      },
    },
    'course:state': {
      input: noInput,
      run: () => {
        // The user may have saved or discarded drafts of the run on the Drafts screen.
        courseRun.refresh();
        return courseView();
      },
    },
    'course:saveClear': {
      input: noInput,
      run: () => {
        const saved = saveClearCourseDrafts(context, courseRun.getState().summary.captureIds);
        courseRun.refresh();
        return { ...saved, view: courseView() };
      },
    },
    'course:restoreProfile': {
      input: noInput,
      run: () => {
        const { collectionId } = courseRun.getState();
        const restored = collectionId !== null && restoreCourseProfile(context, collectionId);
        return { restored, view: courseView() };
      },
    },
    'course:clear': {
      input: noInput,
      run: () => {
        courseRun.clear();
        return courseView();
      },
    },
    'capture:discard': {
      input: z.strictObject({ pendingId: z.string().max(MAX_ID_LENGTH) }),
      run: ({ pendingId }) => {
        if (pending?.id === pendingId) pending = null;
        return null;
      },
    },
    'capture:parts': {
      input: z.strictObject({ pendingId: z.string().max(MAX_ID_LENGTH) }),
      run: ({ pendingId }) =>
        pending?.id === pendingId
          ? listCaptureParts(pending.capture.capture, extrasOf(pending))
          : null,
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
          // Pasted text has no address: there is no page to compare.
          sourceChangedCount: 0,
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
        const waiting = pending;
        if (waiting?.id !== pendingId) {
          return {
            ok: false,
            kind: 'stale-capture',
            message: mainMessages().captureGone,
          };
        }
        const held = waiting.capture;
        const selection = selectCaptureParts(held.capture, keptParts, extrasOf(waiting));
        const images = selection.imageIds.flatMap((id) => {
          const image = bytesOf(held, id);
          return image ? [{ id, image }] : [];
        });
        const screenshots = selection.includeScreenshot ? held.screenshotData : [];
        const focus = settings.focus.trim();

        const result = await draftFromCapture(context, drafter, {
          collectionId,
          capture: selection.capture,
          images: images.map(({ id, image }) => ({ id, ...encodeImage(image) })),
          screenshots: screenshots.map(encodeImage),
          includeChrome: selection.includeChrome,
          settings: {
            cardCount: settings.cardCount,
            optionsPerCard: settings.optionsPerCard,
            ...(focus === '' ? {} : { focus }),
          },
        });
        if (!result.ok) return result;
        try {
          await captureFiles.save(result.captureId, { images, screenshots });
        } catch (error) {
          // The drafts are stored and paid for; without the files only drafting again from
          // this capture loses its images.
          reportError('saving the images of a capture', error);
        }
        if (pending?.id === pendingId) pending = null;
        return result;
      },
    },
    'drafts:cancel': {
      input: noInput,
      run: () => {
        drafter.cancel();
        return null;
      },
    },
    'drafts:list': {
      input: noInput,
      run: () => listCapturesWithDrafts(context),
    },
    'drafts:open': {
      input: z.strictObject({ captureId }),
      run: (input) => draftsOf(input.captureId),
    },
    'drafts:decide': {
      input: z.strictObject({
        captureId,
        draftId: z.string().max(MAX_ID_LENGTH),
        decision: z.enum(DRAFT_DECISIONS),
      }),
      run: (input) => {
        const triage = createDraftTriage({ context, captureId: input.captureId });
        if (input.decision === 'keep') triage.keep(input.draftId);
        else if (input.decision === 'discard') triage.discard(input.draftId);
        else triage.reset(input.draftId);
        return draftsOf(input.captureId);
      },
    },
    'drafts:edit': {
      input: z.strictObject({
        captureId,
        draftId: z.string().max(MAX_ID_LENGTH),
        card: cardInput,
      }),
      run: (input) => {
        const triage = createDraftTriage({ context, captureId: input.captureId });
        const result = triage.edit(input.draftId, input.card);
        return result.ok ? { ok: true, state: draftsOf(input.captureId) } : result;
      },
    },
    'drafts:save': {
      input: z.strictObject({ captureId }),
      run: async (input) => {
        const triage = createDraftTriage({ context, captureId: input.captureId });
        const { collectionId } = triage.getState();
        // On this screen a draft is kept unless the user unticked it.
        triage.keepAllUndecided();
        const saved = triage.save();
        if (saved.length > 0) await removeFiles(input.captureId);
        return { savedCount: saved.length, collectionId };
      },
    },
    'drafts:discardAll': {
      input: z.strictObject({ captureId }),
      run: async (input) => {
        createDraftTriage({ context, captureId: input.captureId }).discardAll();
        await removeFiles(input.captureId);
        return null;
      },
    },
    'drafts:checkQuality': {
      input: z.strictObject({ captureId }),
      run: async ({ captureId: id }) => {
        const result = await checkCaptureQuality(context, drafter, id);
        if (!result.ok) return result;
        return { ...result, state: draftsOf(id) };
      },
    },
    'drafts:regenerate': {
      input: z.strictObject({ captureId, adjustment: z.string().max(LIMITS.maxFocusLength) }),
      run: async (input) => {
        let files = { images: [], screenshots: [] } as Awaited<
          ReturnType<typeof captureFiles.load>
        >;
        try {
          files = await captureFiles.load(input.captureId);
        } catch (error) {
          reportError('reading the images of a capture', error);
        }
        const result = await regenerateDrafts(context, drafter, {
          captureId: input.captureId,
          adjustment: input.adjustment,
          images: files.images.map(({ id, image }) => ({ id, ...encodeImage(image) })),
          screenshots: files.screenshots.map(encodeImage),
        });
        if (!result.ok) return result;
        return { ...result, state: draftsOf(input.captureId) };
      },
    },
    'collections:rename': {
      input: z.strictObject({
        id: z.string().max(MAX_ID_LENGTH),
        name: z.string().max(LIMITS.maxCollectionNameLength * 4),
      }),
      run: ({ id, name }) => detailsOf(renameCollection(context, id, name)),
    },
    'collections:delete': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH) }),
      run: async ({ id }) => {
        const orphans = removeCollection(context, id);
        review = null;
        for (const captureId of orphans) await removeFiles(captureId);
        return null;
      },
    },
    'collections:updateProfile': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH), profile: profileInput }),
      run: ({ id, profile }) => {
        const result = editGenerationProfile(context, id, profile);
        return result.ok ? { ok: true, collection: detailsOf(result.collection) } : result;
      },
    },
    'collections:export': {
      input: z.strictObject({ id: z.string().max(MAX_ID_LENGTH), includeScheduling: z.boolean() }),
      run: async ({ id, includeScheduling }) => {
        const exported = exportCollection(context, { collectionId: id, includeScheduling });
        let missingMedia = 0;
        const saved =
          exported.mediaFiles.length === 0
            ? await userFiles.save(exported.fileName, exported.text)
            : await userFiles.savePackage(exported.fileName, async (sink) => {
                const written = await writeCollectionPackage({
                  text: exported.text,
                  files: exported.mediaFiles,
                  store: mediaStore,
                  sink,
                });
                missingMedia = written.missing;
              });
        return saved
          ? {
              saved: true,
              fileName: exported.fileName,
              cardCount: exported.cardCount,
              reviewCount: exported.reviewCount,
              mediaCount: exported.mediaFiles.length,
              missingMedia,
            }
          : { saved: false };
      },
    },
    'collections:import': {
      input: noInput,
      run: async () => {
        const opened = await userFiles.openImport();
        if (opened === null) return { status: 'cancelled' };
        let result;
        try {
          result = await importCollectionFile(context, {
            source: opened.source,
            store: mediaStore,
          });
        } finally {
          await opened.close();
        }
        if (!result.ok) return { status: 'refused', issues: result.issues };
        review = null;
        return {
          status: 'imported',
          collectionId: result.collectionId,
          name: result.name,
          cardCount: result.cardCount,
          reviewCount: result.reviewCount,
          mediaCount: result.mediaFiles.length,
          missingMedia: result.missingMedia,
        };
      },
    },
    'cards:list': {
      input: z.strictObject({
        collectionId: z.string().max(MAX_ID_LENGTH),
        query: z.string().max(200),
        state: z.enum(FSRS_STATES).nullable(),
        sourceKey: z.string().max(LIMITS.maxUrlLength).nullable(),
        sourceChanged: z.boolean(),
      }),
      run: ({ collectionId, query, state, sourceKey, sourceChanged }) => {
        const view = getCollectionCards(context, {
          collectionId,
          dayEnd: endOfLocalDay(context.clock.now()),
          filter: { query, state, sourceKey, sourceChanged },
        });
        if (!view) throw new RecordNotFoundError('collections', collectionId);
        return view;
      },
    },
    'cards:dismissSourceAlert': {
      input: z.strictObject({ cardId: z.string().max(MAX_ID_LENGTH) }),
      run: ({ cardId }) => {
        dismissSourceAlert(context, cardId);
        return null;
      },
    },
    'cards:update': {
      input: z.strictObject({ cardId: z.string().max(MAX_ID_LENGTH), content: cardInput }),
      run: ({ cardId, content }) => {
        const result = editCard(context, cardId, content);
        // A review that had this card on show would go on with the old text.
        if (result.ok) review = null;
        return result;
      },
    },
    'cards:delete': {
      input: z.strictObject({ cardId: z.string().max(MAX_ID_LENGTH) }),
      run: ({ cardId }) => {
        deleteCard(context, cardId);
        review = null;
        return null;
      },
    },
    'cards:attachMedia': {
      input: z.strictObject({ cardId: recordId, side: mediaSide }),
      run: async ({ cardId, side }) => {
        if (!getCard(context, cardId)) throw new RecordNotFoundError('cards', cardId);
        const picked = await userFiles.openMedia(MEDIA_LIMITS.maxFileBytes);
        if (picked === null) return { status: 'cancelled' };
        return mediaSaved(await attachCardMedia(context, mediaStore, { cardId, side, picked }));
      },
    },
    'cards:setMediaLink': {
      input: z.strictObject({
        cardId: recordId,
        side: mediaSide,
        url: z.string().max(MAX_ADDRESS_LENGTH),
      }),
      run: async ({ cardId, side, url }) =>
        mediaSaved(
          await saveCardMedia(context, mediaStore, {
            cardId,
            side,
            media: { kind: 'link', url: url.trim() },
          }),
        ),
    },
    'cards:removeMedia': {
      input: z.strictObject({ cardId: recordId, side: mediaSide }),
      run: async ({ cardId, side }) =>
        mediaSaved(await saveCardMedia(context, mediaStore, { cardId, side, media: null })),
    },
    'media:play': {
      input: z.strictObject({ url: z.string().max(MAX_ADDRESS_LENGTH) }),
      run: ({ url }) => {
        // Only what a card could hold is played: a YouTube video or a media file over HTTPS.
        const player = linkPlayerOf(url);
        if (!player) return { opened: false };
        linkPlayer.play(
          player.player === 'youtube'
            ? { kind: 'youtube', url: player.embedUrl }
            : { kind: 'remote', url: player.url },
        );
        return { opened: true };
      },
    },
    'media:openInBrowser': {
      input: z.strictObject({ url: z.string().max(MAX_ADDRESS_LENGTH) }),
      run: async ({ url }) => {
        if (!linkPlayerOf(url)) return { opened: false };
        await openExternal(url);
        return { opened: true };
      },
    },
    'media:stop': {
      input: noInput,
      run: () => {
        linkPlayer.close();
        return null;
      },
    },
    'cards:openSource': {
      input: z.strictObject({ cardId: z.string().max(MAX_ID_LENGTH) }),
      run: async ({ cardId }) => {
        const url = getCard(context, cardId)?.source.url ?? null;
        if (url === null || !isWebUrl(url)) return { opened: false };
        await openExternal(url);
        return { opened: true };
      },
    },
    'review:start': {
      input: z.strictObject({ collectionId: z.string().max(MAX_ID_LENGTH).nullable() }),
      run: ({ collectionId }) => startReview(collectionId).getState(),
    },
    'review:answer': {
      input: z.strictObject({ optionId: z.string().max(8) }),
      run: ({ optionId }) => {
        const session = reviewNow();
        session.selectOption(optionId);
        return session.getState();
      },
    },
    'review:check': {
      input: noInput,
      run: () => {
        const session = reviewNow();
        session.check();
        return session.getState();
      },
    },
    'review:reveal': {
      input: noInput,
      run: () => {
        const session = reviewNow();
        session.reveal();
        return session.getState();
      },
    },
    'review:tutor': {
      input: noInput,
      run: async () => {
        const state = reviewNow().getState();
        if (state.phase !== 'answered' || !state.card || state.wasCorrect !== false) {
          return { ok: false, kind: 'no-cards', message: mainMessages().tutorAfterWrong };
        }
        const cardId = state.card.id;
        contrastOffer = null;
        const answer = await explainWrongAnswer(context, drafter, {
          cardId,
          chosenOptionIds: state.selectedOptionIds,
        });
        if (answer.ok && answer.contrast) contrastOffer = { cardId, contrast: answer.contrast };
        return answer;
      },
    },
    'review:addContrast': {
      input: noInput,
      run: () => {
        const offer = contrastOffer;
        // Only for the card still on show, and only once.
        if (!offer || reviewNow().getState().card?.id !== offer.cardId) return { added: false };
        contrastOffer = null;
        addContrastCard(context, offer);
        return { added: true };
      },
    },
    'review:rate': {
      input: z.strictObject({ rating: z.enum(RATINGS) }),
      run: ({ rating }) => {
        const session = reviewNow();
        session.rate(rating);
        return session.getState();
      },
    },
    'exam:setup': {
      input: noInput,
      run: () => ({
        collections: getExamSetup(context).collections,
        history: listExamResults(context),
        current: exam?.getState() ?? null,
      }),
    },
    'exam:start': {
      input: z.strictObject({
        collectionIds: z.array(z.string().max(MAX_ID_LENGTH)).min(1).max(100),
        questionCount: z.number().int().min(1).max(STUDY_LIMITS.maxExamQuestions),
        timeLimitMinutes: z.number().int().min(1).max(STUDY_LIMITS.maxExamMinutes).nullable(),
        passPercent: z.number().int().min(1).max(100).nullable(),
      }),
      run: (settings) => {
        try {
          exam = createExamSession({ context, random, deviceId, settings });
        } catch (error) {
          if (!(error instanceof ExamHasNoCardsError)) throw error;
          exam = null;
        }
        return exam?.getState() ?? null;
      },
    },
    'exam:act': {
      input: z.discriminatedUnion('type', [
        z.strictObject({ type: z.literal('select'), optionId: z.string().max(8) }),
        z.strictObject({ type: z.literal('flag') }),
        z.strictObject({ type: z.literal('next') }),
        z.strictObject({ type: z.literal('previous') }),
        z.strictObject({ type: z.literal('goTo'), index: z.number().int().min(0).max(1000) }),
        z.strictObject({ type: z.literal('overview'), open: z.boolean() }),
        z.strictObject({ type: z.literal('tick') }),
        z.strictObject({ type: z.literal('finish') }),
      ]),
      run: (action) => {
        if (!exam) return null;
        if (action.type === 'select') exam.selectOption(action.optionId);
        else if (action.type === 'flag') exam.toggleFlag();
        else if (action.type === 'next') exam.next();
        else if (action.type === 'previous') exam.previous();
        else if (action.type === 'goTo') exam.goTo(action.index);
        else if (action.type === 'overview' && action.open) exam.openOverview();
        else if (action.type === 'overview') exam.closeOverview();
        else if (action.type === 'tick') exam.tick();
        else exam.finish();
        return exam.getState();
      },
    },
    'exam:close': {
      input: noInput,
      run: () => {
        exam = null;
        return null;
      },
    },
    'pomodoro:state': {
      input: noInput,
      run: () => {
        pomodoro.tick();
        return pomodoro.getState();
      },
    },
    'pomodoro:act': {
      input: z.strictObject({ type: z.enum(POMODORO_ACTIONS) }),
      run: ({ type }) => {
        pomodoro[type]();
        return pomodoro.getState();
      },
    },
    'pomodoro:saveSettings': {
      input: pomodoroSettingsSchema,
      run: (settings) => {
        pomodoro.saveSettings(settings);
        return pomodoro.getState();
      },
    },
    'notes:list': { input: noInput, run: () => listNotes(context) },
    'notes:create': {
      input: z.strictObject({ color: z.enum(NOTE_COLORS) }),
      run: ({ color }) => {
        const { id } = createNote(context, { color });
        return { id, notes: listNotes(context) };
      },
    },
    'notes:update': {
      input: z.strictObject({
        id: recordId,
        text: z.string().max(MAX_NOTE_LENGTH).optional(),
        color: z.enum(NOTE_COLORS).optional(),
      }),
      run: ({ id, text, color }) => {
        updateNote(context, id, {
          ...(text === undefined ? {} : { text }),
          ...(color === undefined ? {} : { color }),
        });
        return listNotes(context);
      },
    },
    'notes:move': {
      input: z.strictObject({ id: recordId, toIndex: z.number().int().min(0).max(100_000) }),
      run: ({ id, toIndex }) => moveNote(context, id, toIndex),
    },
    'notes:delete': {
      input: z.strictObject({ id: recordId }),
      run: ({ id }) => {
        deleteNote(context, id);
        return listNotes(context);
      },
    },
    'board:today': {
      input: noInput,
      run: () => getBoardToday(context),
    },
    'calendar:month': {
      input: z
        .strictObject({
          year: z.number().int().min(1970).max(2200),
          month: z.number().int().min(1).max(12),
        })
        .nullable(),
      run: (month) => getCalendarMonth(context, month ?? currentMonth(context)),
    },
    'calendar:saveEvent': {
      input: z.strictObject({
        id: recordId.nullable(),
        // Text as typed: core reads it and says what is wrong with each field.
        form: z.strictObject({
          title: z.string().max(1000),
          date: z.string().max(20),
          time: z.string().max(20),
          duration: z.string().max(20),
          kind: z.enum(EVENT_KINDS),
          notes: z.string().max(10_000),
          collectionId: recordId.nullable(),
        }),
      }),
      run: ({ id, form }) => {
        const read = readEventForm(form);
        if (!read.ok) return read;
        return {
          ok: true as const,
          event:
            id === null ? createEvent(context, read.data) : updateEvent(context, id, read.data),
        };
      },
    },
    'calendar:deleteEvent': {
      input: z.strictObject({ id: recordId }),
      run: ({ id }) => {
        deleteEvent(context, id);
        return null;
      },
    },
    'notebook:list': { input: noInput, run: () => listPages(context) },
    'notebook:get': {
      input: z.strictObject({ id: recordId }),
      run: ({ id }) => getPage(context, id),
    },
    'notebook:create': {
      input: noInput,
      run: () => {
        const page = createPage(context);
        return { page, pages: listPages(context) };
      },
    },
    'notebook:save': {
      input: z.strictObject({
        id: recordId,
        // The core trims the title and checks its length.
        title: z.string().max(1000).optional(),
        text: z.string().max(MAX_PAGE_TEXT_LENGTH).optional(),
        strokes: z.array(strokeSchema).max(STUDY_LIMITS.maxStrokesPerPage).optional(),
      }),
      run: ({ id, title, text, strokes }) => {
        const page = savePage(context, id, {
          ...(title === undefined ? {} : { title }),
          ...(text === undefined ? {} : { text }),
          ...(strokes === undefined ? {} : { strokes }),
        });
        return { page, pages: listPages(context) };
      },
    },
    'notebook:delete': {
      input: z.strictObject({ id: recordId }),
      run: ({ id }) => {
        deletePage(context, id);
        return listPages(context);
      },
    },
    'review:openSource': {
      input: noInput,
      run: async () => {
        // Only the stored address of the card on show, and only once its answer is on show.
        const state = review?.getState();
        const url = state?.phase === 'answered' ? (state.source?.url ?? null) : null;
        if (url === null || !isWebUrl(url)) return { opened: false };
        await openExternal(url);
        return { opened: true };
      },
    },
  };
}

function preferencesOf(context: DbContext): PreferencesView {
  const preferences = getDevicePreferences(context);
  const { draftModel, draftVia, reminder, language, provider, answerSounds } = preferences;
  const vias = draftViaLabels(provider);
  return {
    provider,
    providers: PROVIDERS.map((id) => ({
      id,
      company: PROVIDER_NAMES[id].company,
      assistant: PROVIDER_NAMES[id].assistant,
    })),
    providerModel: provider === 'anthropic' ? null : preferences.providerModels[provider],
    draftModel,
    draftVia,
    vias: DRAFT_VIA.map((id) => ({ id, label: vias[id] })),
    models: DRAFT_MODELS.map((id) => ({ id, label: DRAFT_MODEL_LABELS[id] })),
    reminder,
    answerSounds,
    language,
    locale: getLocale(),
    languages: LOCALES.map((id) => ({ id, label: LOCALE_NAMES[id] })),
  };
}

function detailsOf(collection: Collection): CollectionDetails {
  return { id: collection.id, name: collection.name, profile: collection.generationProfile };
}

/** The first problem of a value that broke a rule of core, as a sentence. */
function firstIssue(error: z.ZodError): string {
  const message = error.issues[0]?.message.trim() ?? '';
  if (message === '') return mainMessages().invalidValue;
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
      return { ok: false, code: 'invalid-input', message: mainMessages().badCall };
    }
    try {
      return { ok: true, value: await handler.run(input.data) };
    } catch (error) {
      if (error instanceof z.ZodError) {
        return { ok: false, code: 'invalid-input', message: firstIssue(error) };
      }
      if (error instanceof RecordNotFoundError) {
        return { ok: false, code: 'not-found', message: mainMessages().itemGone };
      }
      onInternalError(channel, error);
      return { ok: false, code: 'internal', message: mainMessages().internal };
    }
  };
  return (channel, input) => {
    if (!isIpcChannel(channel)) {
      return Promise.resolve({ ok: false, code: 'forbidden', message: mainMessages().unknownCall });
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
          message: mainMessages().forbiddenCall,
        });
      }
      return dispatch(channel, input);
    });
  }
}

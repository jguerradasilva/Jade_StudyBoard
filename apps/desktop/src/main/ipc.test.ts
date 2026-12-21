import {
  addDrafts,
  createChatRelayQueue,
  createPomodoroTimer,
  listStudyLogs,
  type BoardToday,
  type CalendarMonth,
  type PomodoroState,
  type NotebookPage,
  type PageSummary,
  type PlaylistResult,
  type StickyNote,
  captureFromText,
  confirmDomainConsent,
  COURSE_LIMITS,
  ClaudeError,
  createCards,
  createCollection,
  getCapture,
  getCard,
  listCards,
  getCollection,
  getDomainConsent,
  getWorkspaceSummary,
  listCapturesWithDrafts,
  listDrafts,
  listReviewLogs,
  RecordNotFoundError,
  saveCapture,
  updateCard,
  updateGenerationProfile,
  type CapturedPage,
  type CardEditResult,
  createFolderSyncer,
  createMemoryMediaStore,
  MAX_IMPORT_FILE_BYTES,
  type ClaudeApi,
  type CollectionCardsView,
  type ExamState,
  type MessageResponse,
  type ReviewState,
  setLocale,
} from '@jade/core';
import { createFakeClaudeApi, makeResponse } from '@jade/core/testing/fake-claude';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { CaptureOutcome, DraftCreateResult, ViewBounds } from '../shared/capture';
import type { CourseOutlineResult, CourseSaveResult, CourseView } from '../shared/course';
import type { DraftEditResult, DraftsState, RegenerateResult } from '../shared/drafts';
import {
  ASSISTANT_SITES,
  EXTERNAL_LINKS,
  IPC_CHANNELS,
  type CardListInput,
  type ExamSetupView,
  type ProfileSaveResult,
} from '../shared/ipc';
import type { CaptureFileSet } from './capture/files';
import type { CaptureBrowser, PageCaptureResult } from './capture/service';
import { openDatabase, systemRandom, type OpenDatabase } from './database';
import { createIpcDispatcher, createIpcHandlers, registerIpc, type IpcRegistrar } from './ipc';
import type { KeyStorage, KeyVault } from './key-vault';

const APP_INFO = { name: 'Jade StudyBoard', version: '0.0.0', platform: 'linux' };
const KEY = 'sk-ant-api03-test-key-0123456789';
const DEVICE_ID = 'dev_01JF0000000000000000000001';

let database: OpenDatabase | null = null;

afterEach(() => {
  database?.close();
  database = null;
});

function memoryVault(storage: KeyStorage = 'vault') {
  const state: { key: string | null } = { key: null };
  const vault: KeyVault = {
    storage: () => Promise.resolve(storage),
    has: () => Promise.resolve(state.key !== null),
    read: () => Promise.resolve(state.key),
    store: (key) => {
      state.key = key;
      return Promise.resolve();
    },
  };
  return { vault, state };
}

const IMAGE_BYTES = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);

const LESSON_TEXT = [
  'The mitochondrion is the powerhouse of the cell.',
  'It produces most of the ATP a cell uses, through oxidative phosphorylation on its inner membrane.',
  'Mitochondria have their own circular DNA and divide on their own, independently of the nucleus.',
].join('\n\n');

/** A capture of `url`, as the pipeline gives it: one image, with its bytes, and one screenshot. */
function pageCapture(url: string): PageCaptureResult {
  const text = captureFromText({
    text: LESSON_TEXT,
    capturedAt: '2026-12-18T10:00:00.000Z',
    kind: 'share',
    title: 'Lesson 1',
    url,
  });
  if (!text.ok) throw new Error(text.error);
  return {
    ok: true,
    capture: {
      ...text.capture,
      kind: 'page',
      images: [
        {
          id: 1,
          frame: 0,
          kind: 'img',
          alt: 'Diagram of a mitochondrion',
          sourceUrl: 'https://www.example.com/course/diagram.png',
          hidden: false,
          role: 'main',
          heading: null,
          afterBlock: 1,
          lazy: false,
        },
      ],
    },
    images: [
      {
        id: 1,
        mediaType: 'image/png',
        width: 2,
        height: 2,
        byteLength: IMAGE_BYTES.length,
        method: 'fetch',
        partial: false,
        duplicateOf: null,
        problem: null,
      },
    ],
    imageData: new Map([[1, { mediaType: 'image/png', bytes: IMAGE_BYTES, width: 2, height: 2 }]]),
    screenshots: [{ index: 1, width: 4, height: 4, byteLength: 8, pageY: null, pageRows: null }],
    screenshotData: [{ mediaType: 'image/jpeg', bytes: IMAGE_BYTES, width: 4, height: 4 }],
    screenshotsComplete: true,
    durationMs: 12,
  };
}

/** A stand-in for the capture browser that records what it was asked to do. */
function fakeCaptureBrowser() {
  const state = {
    url: null as string | null,
    /** The address the page has when the capture ends; the same page when null. */
    urlAfterCapture: null as string | null,
    /** What the pane hands to the system browser when it is not the page on show. */
    outside: null as string | null,
    robotsTxt: 'User-agent: *\nDisallow: /private/\n' as string | null,
    shown: [] as ViewBounds[],
    hidden: 0,
    loaded: [] as string[],
    history: [] as string[],
    captures: [] as string[],
    textRequests: [] as string[],
    /** What the outline script returns on the page on show. */
    outlineRaw: null as unknown,
    /** The pages a course run can open: their text, or the address they end on. */
    pages: {} as Record<string, { text: string } | { endsOn: string }>,
    opened: [] as string[],
    /** False: the browser is not on show, so nothing can be opened. */
    onShow: true,
  };
  const browser: CaptureBrowser = {
    open: (url) => {
      state.opened.push(url);
      if (!state.onShow) {
        return Promise.resolve({ ok: false, stop: true, message: 'The browser left the screen.' });
      }
      const page = state.pages[url];
      if (!page) return Promise.resolve({ ok: false, message: 'This page could not be loaded.' });
      state.url = 'endsOn' in page ? page.endsOn : url;
      return Promise.resolve({ ok: true, url: state.url });
    },
    readText: () => {
      const page = state.url === null ? undefined : state.pages[state.url];
      if (state.url === null || !page || !('text' in page)) {
        return Promise.resolve({ ok: false, message: 'Open a web page first.' });
      }
      const read = captureFromText({ text: page.text, capturedAt: '2026-12-21T09:00:00.000Z' });
      if (!read.ok) return Promise.resolve({ ok: false, message: read.error });
      return Promise.resolve({
        ok: true,
        capture: { ...read.capture, kind: 'page', url: state.url },
      });
    },
    outline: () =>
      Promise.resolve(
        state.url === null
          ? { ok: false, message: 'Open a web page first.' }
          : { ok: true, url: state.url, raw: state.outlineRaw },
      ),
    show: (bounds) => {
      state.shown.push(bounds);
    },
    hide: () => {
      state.hidden += 1;
    },
    load: (url) => {
      state.loaded.push(url);
      state.url = url;
    },
    history: (action) => {
      state.history.push(action);
    },
    state: () => ({
      url: state.url ?? '',
      title: state.url === null ? '' : 'Lesson 1',
      loading: false,
      canGoBack: false,
      canGoForward: false,
      loadError: null,
      capturing: false,
      signInRefused: false,
    }),
    currentUrl: () => state.url,
    outsideUrl: () => state.outside ?? state.url,
    capture: (screenshot) => {
      state.captures.push(screenshot);
      if (state.url === null)
        return Promise.resolve({ ok: false, message: 'Open a web page first.' });
      return Promise.resolve(pageCapture(state.urlAfterCapture ?? state.url));
    },
    getText: (url) => {
      state.textRequests.push(url);
      if (state.robotsTxt === null) return Promise.reject(new Error('unreachable'));
      return Promise.resolve({ status: 200, text: state.robotsTxt });
    },
  };
  return { browser, state };
}

/** The handlers over an empty database, with a Claude API that gives `answers` to key checks. */
function setup(
  answers: (MessageResponse | Error)[] = [],
  storage: KeyStorage = 'vault',
  api?: ClaudeApi,
) {
  database = openDatabase(':memory:');
  const capture = fakeCaptureBrowser();
  const assistant = fakeCaptureBrowser();
  const music = fakeCaptureBrowser();
  /** The music pane, and the apps of the computer that open an address of their own kind. */
  const musicState = { closed: 0, apps: [] as string[] };
  const { vault, state } = memoryVault(storage);
  const others = { openai: memoryVault(storage), gemini: memoryVault(storage) };
  /** What OpenAI or Gemini lists for a key. An error: the provider refuses the key. */
  const listed: { models: string[] | Error; asked: [string, string][] } = {
    models: ['gpt-5.2-mini', 'gpt-5.2', 'gemini-2.5-pro'],
    asked: [],
  };
  const providersUsed: string[] = [];
  const fake = createFakeClaudeApi(answers);
  const keysUsed: string[] = [];
  const opened: string[] = [];
  /** The dialogs: what the user would pick, and what was written. */
  const userFiles = {
    /** The file the user picks to import, as text or bytes. Null: the dialog is cancelled. */
    toOpen: null as string | Uint8Array | null,
    tooLarge: false,
    cancelSave: false,
    written: [] as { name: string; text: string }[],
    /** The packages written (ADR 030). */
    packages: [] as { name: string; bytes: Uint8Array }[],
    /** How many opened files were closed again. */
    closed: 0,
    /** The video or audio file the user picks for a card. Null: the dialog is cancelled. */
    media: null as { name: string; bytes: Uint8Array } | null,
  };
  const mediaStore = createMemoryMediaStore();
  const player = { played: [] as { kind: string; url: string }[], closed: 0 };
  /** The sync folders on disk, by path, and what the folder dialog answers. */
  const syncFolders = Object.assign(new Map<string, Map<string, string>>(), {
    picked: null as string | null,
  });
  const chat = createChatRelayQueue();
  const clipboard: string[] = [];
  /** What a course run told the window, and the pauses it took. */
  const course = {
    views: [] as CourseView[],
    waits: [] as number[],
    /** The pause between two pages lasts until this resolves. Null: no pause at all. */
    hold: null as Promise<void> | null,
  };
  const files = {
    saved: new Map<string, CaptureFileSet>(),
    failWith: null as Error | null,
    problems: [] as string[],
  };
  const handlers = createIpcHandlers({
    context: database.context,
    appInfo: APP_INFO,
    keyVaults: { anthropic: vault, openai: others.openai.vault, gemini: others.gemini.vault },
    createClaudeApi: (apiKey, provider): ClaudeApi => {
      keysUsed.push(apiKey);
      providersUsed.push(provider);
      return api ?? fake.api;
    },
    listModels: (apiKey, provider) => {
      listed.asked.push([provider, apiKey]);
      if (listed.models instanceof Error) return Promise.reject(listed.models);
      const prefix = provider === 'openai' ? 'gpt' : 'gemini';
      return Promise.resolve(listed.models.filter((id) => id.startsWith(prefix)));
    },
    openExternal: (url) => {
      opened.push(url);
      return Promise.resolve();
    },
    captureBrowser: capture.browser,
    wait: (ms) => {
      course.waits.push(ms);
      return course.hold ?? Promise.resolve();
    },
    courseChanged: (view) => {
      course.views.push(view);
    },
    assistantBrowser: assistant.browser,
    musicBrowser: {
      ...music.browser,
      state: () => ({
        ...music.browser.state(),
        open: music.state.url !== null,
        audible: false,
      }),
      close: () => {
        musicState.closed += 1;
        music.state.url = null;
      },
    },
    hasAppFor: (address) => musicState.apps.some((scheme) => address.startsWith(scheme)),
    userFiles: {
      save: (name, text) => {
        if (userFiles.cancelSave) return Promise.resolve(false);
        userFiles.written.push({ name, text });
        return Promise.resolve(true);
      },
      savePackage: async (name, write) => {
        if (userFiles.cancelSave) return false;
        const chunks: Uint8Array[] = [];
        await write((chunk) => {
          chunks.push(chunk.slice());
          return Promise.resolve();
        });
        userFiles.packages.push({ name, bytes: Buffer.concat(chunks) });
        return true;
      },
      openImport: () => {
        const picked = userFiles.toOpen;
        if (picked === null) return Promise.resolve(null);
        const bytes = typeof picked === 'string' ? new TextEncoder().encode(picked) : picked;
        const size = userFiles.tooLarge ? MAX_IMPORT_FILE_BYTES + 1 : bytes.length;
        return Promise.resolve({
          source: {
            size,
            read: (offset: number, length: number) =>
              Promise.resolve(bytes.subarray(offset, offset + length)),
          },
          close: () => {
            userFiles.closed += 1;
            return Promise.resolve();
          },
        });
      },
      openMedia: (maxBytes) => {
        const picked = userFiles.media;
        if (picked === null) return Promise.resolve(null);
        if (picked.bytes.length > maxBytes || userFiles.tooLarge) {
          return Promise.resolve({ ok: false, reason: 'too-large' });
        }
        return Promise.resolve({ ok: true, ...picked });
      },
    },
    mediaStore,
    linkPlayer: {
      play: (target) => {
        player.played.push(target);
      },
      close: () => {
        player.closed += 1;
      },
    },
    captureFiles: {
      save: (captureId, set) => {
        if (files.failWith) return Promise.reject(files.failWith);
        files.saved.set(captureId, set);
        return Promise.resolve();
      },
      load: (captureId) =>
        files.failWith
          ? Promise.reject(files.failWith)
          : Promise.resolve(files.saved.get(captureId) ?? { images: [], screenshots: [] }),
      remove: (captureId) => {
        files.saved.delete(captureId);
        return Promise.resolve();
      },
    },
    thumbnailOf: (image) => `data:${image.mediaType};thumbnail,${String(image.bytes.length)}`,
    reportError: (what) => {
      files.problems.push(what);
    },
    deviceId: DEVICE_ID,
    random: systemRandom,
    syncer: createFolderSyncer({
      context: database.context,
      device: { id: DEVICE_ID, name: 'Test PC', platform: 'desktop' },
      access: {
        list: (folder) =>
          Promise.resolve(
            [...(syncFolders.get(folder) ?? new Map<string, string>())].map(([name, text]) => ({
              name,
              text,
            })),
          ),
        write: (folder, name, text) => {
          const files = syncFolders.get(folder) ?? new Map<string, string>();
          files.set(name, text);
          syncFolders.set(folder, files);
          return Promise.resolve();
        },
      },
      describeError: () => 'The sync folder could not be read or written.',
    }),
    pickFolder: () => Promise.resolve(syncFolders.picked),
    chat,
    systemLocale: 'en-US',
    writeClipboard: (text) => {
      clipboard.push(text);
    },
    pomodoro: createPomodoroTimer({ context: database.context, deviceId: DEVICE_ID }),
  });
  return {
    chat,
    clipboard,
    syncFolders,
    handlers,
    files,
    userFiles,
    mediaStore,
    player,
    vault: state,
    otherVaults: { openai: others.openai.state, gemini: others.gemini.state },
    listed,
    providersUsed,
    fake,
    keysUsed,
    opened,
    capture: capture.state,
    assistant: assistant.state,
    music: music.state,
    musicPane: musicState,
    course,
    context: database.context,
  };
}

describe('IPC dispatcher', () => {
  it('answers the calls of the contract', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);

    expect(await dispatch('app:info', null)).toEqual({ ok: true, value: APP_INFO });
    expect(await dispatch('workspace:summary', null)).toEqual({
      ok: true,
      value: { collections: [], reviewCount: 0, draftCount: 0 },
    });

    const created = await dispatch('collections:create', { name: 'Claude Associate' });
    expect(created).toMatchObject({ ok: true, value: { name: 'Claude Associate' } });
    expect(await dispatch('workspace:summary', null)).toMatchObject({
      ok: true,
      value: { collections: [{ name: 'Claude Associate', cardCount: 0 }] },
    });
  });

  it('refuses a channel that is not in the contract', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    for (const channel of ['fs:readFile', 'apiKey:read', 'toString', '__proto__', '', 7, null]) {
      expect(await dispatch(channel, null), String(channel)).toMatchObject({
        ok: false,
        code: 'forbidden',
      });
    }
  });

  it('refuses input that does not match the contract, before the handler runs', async () => {
    const { handlers, fake, opened } = setup();
    const dispatch = createIpcDispatcher(handlers);
    for (const input of [
      undefined,
      null,
      'Claude Associate',
      {},
      { name: 7 },
      { name: 'A', id: 'col_1' },
      { name: 'x'.repeat(5000) },
    ]) {
      expect(await dispatch('collections:create', input)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    for (const [channel, input] of [
      ['workspace:summary', { dayEnd: 'never' }],
      ['apiKey:save', { key: 7 }],
      ['apiKey:save', { key: 'k'.repeat(5000) }],
      ['apiKey:save', { key: KEY, store: false }],
      ['apiKey:test', { key: KEY }],
      ['links:open', { link: 'https://example.com/' }],
      ['links:open', { link: 'create-api-key', url: 'https://example.com/' }],
    ] as const) {
      expect(await dispatch(channel, input), channel).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(fake.keyChecks()).toBe(0);
    expect(opened).toEqual([]);
    expect(await dispatch('workspace:summary', null)).toMatchObject({
      value: { collections: [] },
    });
  });

  it('turns a broken rule of core into a message for the user', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    expect(await dispatch('collections:create', { name: '   ' })).toEqual({
      ok: false,
      code: 'invalid-input',
      message: 'Must not be blank.',
    });
  });

  it('reports a missing record and keeps the details of other errors to itself', async () => {
    const seen: unknown[] = [];
    const dispatch = createIpcDispatcher(
      {
        ...setup().handlers,
        'app:info': {
          input: z.null(),
          run: () => {
            throw new RecordNotFoundError('collections', 'col_1');
          },
        },
        'workspace:summary': {
          input: z.null(),
          run: () => Promise.reject(new Error('SQLITE_ERROR: no such table at /home/x/jade.db')),
        },
      },
      (channel, error) => seen.push([channel, error]),
    );

    expect(await dispatch('app:info', null)).toMatchObject({ ok: false, code: 'not-found' });
    expect(await dispatch('workspace:summary', null)).toEqual({
      ok: false,
      code: 'internal',
      message: 'Something went wrong. Please try again.',
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject(['workspace:summary', { message: /SQLITE_ERROR/ }]);
  });
});

describe('API key calls', () => {
  it('starts with no key and no decision', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    expect(await dispatch('apiKey:status', null)).toEqual({
      ok: true,
      value: {
        provider: 'anthropic',
        hasKey: false,
        storage: 'vault',
        setupPostponed: false,
        draftVia: 'api',
      },
    });
  });

  it('checks a new key with the API and stores it only when the API accepts it', async () => {
    const { handlers, vault, fake, keysUsed } = setup();
    const dispatch = createIpcDispatcher(handlers);

    const saved = await dispatch('apiKey:save', { key: `  ${KEY}\n` });
    expect(saved).toEqual({ ok: true, value: { ok: true } });
    expect(fake.keyChecks()).toBe(1);
    expect(keysUsed).toEqual([KEY]);
    expect(vault.key).toBe(KEY);
    expect(await dispatch('apiKey:status', null)).toMatchObject({ value: { hasKey: true } });
  });

  it('never gives the key back: no result of any call contains it', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    const results = [
      await dispatch('apiKey:save', { key: KEY }),
      await dispatch('apiKey:status', null),
      await dispatch('apiKey:test', null),
      await dispatch('app:info', null),
      await dispatch('workspace:summary', null),
    ];
    expect(JSON.stringify(results)).not.toContain('sk-ant');
  });

  it('does not store a key the API refuses, and keeps the key that was there', async () => {
    const { handlers, vault } = setup([new ClaudeError('invalid-key', { status: 401 })]);
    vault.key = KEY;
    const dispatch = createIpcDispatcher(handlers);

    const result = await dispatch('apiKey:save', { key: 'sk-ant-api03-wrong-key-000000' });
    expect(result).toEqual({
      ok: true,
      value: {
        ok: false,
        kind: 'invalid-key',
        message: 'The API key was not accepted. Check the key in Settings.',
      },
    });
    expect(vault.key).toBe(KEY);
  });

  it('does not store a key it could not check', async () => {
    const { handlers, vault } = setup([new ClaudeError('network')]);
    const dispatch = createIpcDispatcher(handlers);

    expect(await dispatch('apiKey:save', { key: KEY })).toMatchObject({
      value: { ok: false, kind: 'network' },
    });
    expect(vault.key).toBeNull();
  });

  it('refuses text that cannot be a key without calling the API', async () => {
    const { handlers, vault, fake } = setup();
    const dispatch = createIpcDispatcher(handlers);

    expect(await dispatch('apiKey:save', { key: '   ' })).toEqual({
      ok: true,
      value: { ok: false, kind: 'format', message: 'Enter your API key.' },
    });
    expect(await dispatch('apiKey:save', { key: 'two words' })).toMatchObject({
      value: { ok: false, kind: 'format' },
    });
    expect(fake.keyChecks()).toBe(0);
    expect(vault.key).toBeNull();
  });

  it('tests the stored key, and says so when there is none', async () => {
    const { handlers, vault, fake, keysUsed } = setup([new ClaudeError('invalid-key')]);
    const dispatch = createIpcDispatcher(handlers);

    expect(await dispatch('apiKey:test', null)).toMatchObject({
      value: { ok: false, kind: 'missing' },
    });
    expect(fake.keyChecks()).toBe(0);

    vault.key = KEY;
    expect(await dispatch('apiKey:test', null)).toMatchObject({
      value: { ok: false, kind: 'invalid-key' },
    });
    expect(await dispatch('apiKey:test', null)).toEqual({ ok: true, value: { ok: true } });
    expect(keysUsed).toEqual([KEY, KEY]);
    // A failed test does not throw the key away: the user decides whether to replace it.
    expect(vault.key).toBe(KEY);
  });

  it('remembers that the user chose to set the key up later', async () => {
    const dispatch = createIpcDispatcher(setup([], 'session').handlers);
    expect(await dispatch('apiKey:postponeSetup', null)).toEqual({ ok: true, value: null });
    expect(await dispatch('apiKey:status', null)).toEqual({
      ok: true,
      value: {
        provider: 'anthropic',
        hasKey: false,
        storage: 'session',
        setupPostponed: true,
        draftVia: 'api',
      },
    });
  });

  it('opens only the pages it knows by name', async () => {
    const { handlers, opened } = setup();
    const dispatch = createIpcDispatcher(handlers);
    expect(await dispatch('links:open', { link: 'create-api-key' })).toEqual({
      ok: true,
      value: null,
    });
    expect(opened).toEqual([EXTERNAL_LINKS['create-api-key']]);
    for (const url of Object.values(EXTERNAL_LINKS)) expect(url).toMatch(/^https:\/\//);
  });
});

describe('preference calls', () => {
  it('switches the interface language, its own messages included (ADR 023)', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    try {
      expect(await dispatch('preferences:setLanguage', { language: 'pt-BR' })).toMatchObject({
        ok: true,
        value: { language: 'pt-BR', locale: 'pt-BR' },
      });
      expect(await dispatch('preferences:get', null)).toMatchObject({
        value: { vias: [{ id: 'api', label: 'Chave de API (Anthropic)' }, { id: 'chat' }] },
      });
      expect(await dispatch('no:such-call', null)).toMatchObject({
        ok: false,
        message: 'Chamada desconhecida.',
      });
      expect(await dispatch('preferences:setLanguage', { language: 'fr' })).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
      expect(await dispatch('preferences:setLanguage', { language: null })).toMatchObject({
        value: { language: null, locale: 'en' },
      });
    } finally {
      setLocale('en');
    }
  });

  it('gives the tested models, Sonnet first, and keeps a choice', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    expect(await dispatch('preferences:get', null)).toEqual({
      ok: true,
      value: {
        answerSounds: true,
        provider: 'anthropic',
        providers: [
          { id: 'anthropic', company: 'Anthropic', assistant: 'Claude' },
          { id: 'openai', company: 'OpenAI', assistant: 'ChatGPT' },
          { id: 'gemini', company: 'Google', assistant: 'Gemini' },
        ],
        providerModel: null,
        draftModel: 'claude-sonnet-5-5',
        models: [
          { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
          { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
        ],
        draftVia: 'api',
        vias: [
          { id: 'api', label: 'Anthropic API key' },
          { id: 'chat', label: 'Claude chat (copy and paste)' },
        ],
        reminder: { enabled: false, time: '09:00' },
        language: null,
        locale: 'en',
        languages: [
          { id: 'en', label: 'English' },
          { id: 'pt-BR', label: 'Português (Brasil)' },
        ],
      },
    });
    expect(await dispatch('preferences:setModel', { model: 'claude-opus-5-5' })).toMatchObject({
      ok: true,
      value: { draftModel: 'claude-opus-5-5' },
    });
    expect(await dispatch('preferences:setModel', { model: 'claude-haiku-5-5' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(await dispatch('preferences:get', null)).toMatchObject({
      value: { draftModel: 'claude-opus-5-5' },
    });
  });

  it('switches the provider: its own key, its own model, its own names (ADR 028)', async () => {
    const { handlers, vault, otherVaults, listed, fake, keysUsed } = setup();
    const dispatch = createIpcDispatcher(handlers);
    const openAiKey = `sk-proj-${'aB3'.repeat(16)}`;
    await dispatch('apiKey:save', { key: KEY });
    expect(vault.key).toBe(KEY);

    expect(await dispatch('preferences:setProvider', { provider: 'openai' })).toMatchObject({
      ok: true,
      value: {
        provider: 'openai',
        providerModel: null,
        vias: [
          { id: 'api', label: 'OpenAI API key' },
          { id: 'chat', label: 'ChatGPT chat (copy and paste)' },
        ],
      },
    });
    // The key of Claude is not the key of OpenAI.
    expect(await dispatch('apiKey:status', null)).toMatchObject({
      value: { provider: 'openai', hasKey: false },
    });
    expect(await dispatch('preferences:listModels', null)).toMatchObject({
      value: { ok: false, kind: 'missing' },
    });

    // The first key that works also picks the model to start with.
    expect(await dispatch('apiKey:save', { key: openAiKey })).toEqual({
      ok: true,
      value: { ok: true },
    });
    expect(otherVaults.openai.key).toBe(openAiKey);
    expect(vault.key).toBe(KEY);
    expect(listed.asked).toEqual([['openai', openAiKey]]);
    // The Claude API was asked once, for its own key, and never saw the other one.
    expect(keysUsed).toEqual([KEY]);
    expect(fake.keyChecks()).toBe(1);
    expect(await dispatch('preferences:get', null)).toMatchObject({
      value: { provider: 'openai', providerModel: 'gpt-5.2' },
    });
    expect(await dispatch('preferences:listModels', null)).toEqual({
      ok: true,
      value: { ok: true, models: ['gpt-5.2-mini', 'gpt-5.2'], suggested: 'gpt-5.2' },
    });
    expect(await dispatch('preferences:setProviderModel', { model: 'gpt-5.2-mini' })).toMatchObject(
      { value: { providerModel: 'gpt-5.2-mini' } },
    );
    // A later check of the key leaves the chosen model alone.
    expect(await dispatch('apiKey:test', null)).toEqual({ ok: true, value: { ok: true } });
    expect(await dispatch('preferences:get', null)).toMatchObject({
      value: { providerModel: 'gpt-5.2-mini' },
    });

    for (const [channel, input] of [
      ['preferences:setProvider', { provider: 'somebody-else' }],
      ['preferences:setProviderModel', { model: '../models?key=1' }],
      ['preferences:setProviderModel', { model: 'gpt-5.2', provider: 'gemini' }],
      ['preferences:listModels', { provider: 'openai' }],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }

    // Back to Claude: its key and its model are as they were.
    expect(await dispatch('preferences:setProvider', { provider: 'anthropic' })).toMatchObject({
      value: { provider: 'anthropic', providerModel: null, draftModel: 'claude-sonnet-5-5' },
    });
    expect(await dispatch('apiKey:status', null)).toMatchObject({
      value: { provider: 'anthropic', hasKey: true },
    });
    expect(await dispatch('preferences:setProviderModel', { model: 'gpt-5.2' })).toMatchObject({
      value: { providerModel: null },
    });
    expect(await dispatch('preferences:listModels', null)).toMatchObject({
      value: { ok: true, models: [] },
    });
  });

  it('does not store a key the provider refuses, and says whose key it was', async () => {
    const { handlers, otherVaults, listed } = setup();
    const dispatch = createIpcDispatcher(handlers);
    await dispatch('preferences:setProvider', { provider: 'gemini' });
    listed.models = new ClaudeError('invalid-key', { provider: 'gemini' });
    const refused = await dispatch('apiKey:save', { key: `AIza${'Sy9_'.repeat(9)}` });
    expect(refused).toMatchObject({ ok: true, value: { ok: false, kind: 'invalid-key' } });
    expect(JSON.stringify(refused)).toContain('Google');
    expect(otherVaults.gemini.key).toBeNull();
    expect(await dispatch('preferences:get', null)).toMatchObject({
      value: { providerModel: null },
    });
  });

  it('says whose chat a waiting prompt is for', async () => {
    const { handlers, chat } = setup();
    const dispatch = createIpcDispatcher(handlers);
    await dispatch('preferences:setProvider', { provider: 'gemini' });
    const waiting = chat
      .relay({ text: 'The prompt', leftOutImages: 0, answerSchema: {} }, {})
      .catch(() => null);
    expect(await dispatch('chat:pending', null)).toMatchObject({
      value: { text: 'The prompt', provider: 'gemini' },
    });
    chat.cancel();
    await waiting;
  });

  it('keeps the daily reminder and refuses a time that is not HH:MM (F21)', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    expect(
      await dispatch('preferences:setReminder', { enabled: true, time: '07:45' }),
    ).toMatchObject({ ok: true, value: { reminder: { enabled: true, time: '07:45' } } });
    expect(await dispatch('preferences:get', null)).toMatchObject({
      value: { answerSounds: true },
    });
    expect(await dispatch('preferences:setAnswerSounds', { enabled: false })).toMatchObject({
      ok: true,
      value: { answerSounds: false, reminder: { enabled: true, time: '07:45' } },
    });
    expect(await dispatch('preferences:setAnswerSounds', { enabled: 'no' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    for (const input of [
      { enabled: true, time: '7:45' },
      { enabled: true, time: '25:00' },
      { enabled: 'yes', time: '07:45' },
      { enabled: true, time: '07:45', extra: 1 },
    ]) {
      expect(await dispatch('preferences:setReminder', input)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
  });
});

describe('capture calls', () => {
  const LESSON = 'https://www.example.com/course/lesson-1';

  it('loads web addresses only, and completes one typed without https', async () => {
    const { handlers, capture } = setup();
    const dispatch = createIpcDispatcher(handlers);

    expect(await dispatch('capture:navigate', { address: ' example.com/lesson ' })).toEqual({
      ok: true,
      value: { ok: true, url: 'https://example.com/lesson' },
    });
    for (const address of [
      'file:///etc/passwd',
      'jade://app/index.html',
      'javascript:alert(1)',
      'data:text/html,<p>hi</p>',
      'chrome://settings',
      'about:blank',
      'what is a mitochondrion',
      '',
    ]) {
      expect(await dispatch('capture:navigate', { address }), address).toMatchObject({
        ok: true,
        value: { ok: false },
      });
    }
    expect(capture.loaded).toEqual(['https://example.com/lesson']);
  });

  it('hands the page of a pane to the system browser, by the name of the pane (ADR 032)', async () => {
    const { handlers, capture, assistant, music, opened } = setup();
    const dispatch = createIpcDispatcher(handlers);
    // No page, nothing to open.
    expect(await dispatch('web:openOutside', { pane: 'assistant' })).toEqual({
      ok: true,
      value: { opened: false },
    });
    await dispatch('assistant:open', { site: 'claude' });
    await dispatch('capture:navigate', { address: 'https://example.com/lesson' });
    expect(await dispatch('web:openOutside', { pane: 'assistant' })).toEqual({
      ok: true,
      value: { opened: true },
    });
    expect(await dispatch('web:openOutside', { pane: 'capture' })).toMatchObject({
      value: { opened: true },
    });
    // On Google's sign-in the pane names the page before it; that is what opens.
    assistant.url = 'https://accounts.google.com/v3/signin/rejected';
    assistant.outside = 'https://claude.ai/login';
    await dispatch('web:openOutside', { pane: 'assistant' });
    // Only the web leaves the app, and the renderer never names an address.
    music.url = 'https://music.youtube.com/';
    music.outside = 'file:///etc/passwd';
    expect(await dispatch('web:openOutside', { pane: 'music' })).toEqual({
      ok: true,
      value: { opened: false },
    });
    for (const input of [
      { pane: 'https://evil.example/' },
      { pane: 'assistant', url: 'https://evil.example/' },
      null,
    ]) {
      expect(await dispatch('web:openOutside', input)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(opened).toEqual([
      ASSISTANT_SITES.claude,
      'https://example.com/lesson',
      'https://claude.ai/login',
    ]);
    expect(capture.loaded).toEqual(['https://example.com/lesson']);
  });

  it('navigates the assistant pane to a named chat or a web address, apart from the lesson', async () => {
    const { handlers, capture, assistant } = setup();
    const dispatch = createIpcDispatcher(handlers);
    const bounds = { x: 700, y: 96, width: 500, height: 600 };

    expect(await dispatch('assistant:open', { site: 'claude' })).toEqual({ ok: true, value: null });
    expect(await dispatch('assistant:open', { site: 'gemini' })).toEqual({ ok: true, value: null });
    expect(await dispatch('assistant:navigate', { address: 'chatgpt.com' })).toEqual({
      ok: true,
      value: { ok: true, url: 'https://chatgpt.com/' },
    });
    expect(await dispatch('assistant:navigate', { address: 'file:///etc/passwd' })).toMatchObject({
      ok: true,
      value: { ok: false },
    });
    expect(await dispatch('assistant:open', { site: 'https://evil.example/' })).toMatchObject({
      ok: false,
    });
    expect(await dispatch('assistant:show', { bounds })).toEqual({ ok: true, value: null });
    expect(await dispatch('assistant:history', { action: 'reload' })).toEqual({
      ok: true,
      value: null,
    });
    expect(await dispatch('assistant:hide', null)).toEqual({ ok: true, value: null });

    expect(assistant.loaded).toEqual([
      'https://claude.ai/new',
      'https://gemini.google.com/app',
      'https://chatgpt.com/',
    ]);
    expect(assistant.shown).toEqual([bounds]);
    expect(assistant.history).toEqual(['reload']);
    expect(assistant.hidden).toBe(1);
    expect(await dispatch('assistant:state', null)).toMatchObject({
      ok: true,
      value: { url: 'https://chatgpt.com/' },
    });
    // Nothing of it reaches the lesson pane, the one a capture reads.
    expect(capture.loaded).toEqual([]);
    expect(capture.shown).toEqual([]);
  });

  it('keeps playlists and plays them: YouTube Music in its pane, Spotify outside', async () => {
    const { handlers, music, musicPane, opened, capture, assistant } = setup();
    const dispatch = createIpcDispatcher(handlers);
    const save = async (address: string, title = '') => {
      const result = await dispatch('music:save', { address, title });
      const value = (result.ok ? result.value : null) as PlaylistResult | null;
      if (!value?.ok) throw new Error('the playlist was not saved');
      return value.playlist;
    };

    expect(await dispatch('music:save', { address: 'https://evil.example/x', title: '' })).toEqual({
      ok: true,
      value: { ok: false, message: expect.any(String) as string },
    });
    const lofi = await save(
      'https://music.youtube.com/playlist?list=PLabcdefghijklmnop&si=tracking',
      'Lo-fi',
    );
    const focus = await save('spotify:playlist:37i9dQZF1DX8NTLI2TtZa6');
    expect(lofi).toMatchObject({
      title: 'Lo-fi',
      url: 'https://music.youtube.com/playlist?list=PLabcdefghijklmnop',
    });
    expect(focus).toMatchObject({ title: 'Spotify playlist', service: 'spotify' });
    expect(await dispatch('music:list', null)).toMatchObject({
      ok: true,
      value: [{ id: focus.id }, { id: lofi.id }],
    });

    // YouTube Music plays in the pane; nothing leaves the app.
    expect(await dispatch('music:play', { id: lofi.id })).toEqual({
      ok: true,
      value: { ok: true, where: 'here' },
    });
    expect(music.loaded).toEqual([lofi.url]);
    expect(opened).toEqual([]);
    expect(await dispatch('music:state', null)).toMatchObject({
      ok: true,
      value: { url: lofi.url, open: true },
    });

    // Spotify goes to the browser, or to the Spotify app when the computer has it.
    expect(await dispatch('music:play', { id: focus.id })).toEqual({
      ok: true,
      value: { ok: true, where: 'outside' },
    });
    musicPane.apps.push('spotify:');
    await dispatch('music:play', { id: focus.id });
    await dispatch('music:openOutside', { id: lofi.id });
    expect(opened).toEqual([
      'https://open.spotify.com/playlist/37i9dQZF1DX8NTLI2TtZa6',
      'spotify:playlist:37i9dQZF1DX8NTLI2TtZa6',
      lofi.url,
    ]);
    expect(music.loaded).toEqual([lofi.url]);

    // The start page, the pane's rectangle and Stop.
    const bounds = { x: 420, y: 96, width: 700, height: 600 };
    await dispatch('music:play', { id: null });
    expect(music.loaded).toEqual([lofi.url, 'https://music.youtube.com/']);
    expect(await dispatch('music:show', { bounds })).toEqual({ ok: true, value: null });
    expect(await dispatch('music:hide', null)).toEqual({ ok: true, value: null });
    expect(await dispatch('music:history', { action: 'back' })).toEqual({ ok: true, value: null });
    expect(music.shown).toEqual([bounds]);
    expect(music.history).toEqual(['back']);
    expect(await dispatch('music:stop', null)).toEqual({ ok: true, value: null });
    expect(musicPane.closed).toBe(1);
    expect(await dispatch('music:state', null)).toMatchObject({ ok: true, value: { open: false } });

    // A removed entry is not played, and an address is never taken from the call itself.
    expect(await dispatch('music:remove', { id: focus.id })).toEqual({
      ok: true,
      value: { removed: true },
    });
    expect(await dispatch('music:play', { id: focus.id })).toMatchObject({
      ok: true,
      value: { ok: false },
    });
    expect(await dispatch('music:play', { url: 'https://evil.example/' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    // The panes of the study browser are not involved.
    expect(capture.loaded).toEqual([]);
    expect(assistant.loaded).toEqual([]);
  });

  it('passes the rectangle, the history actions and the state through', async () => {
    const { handlers, capture } = setup();
    const dispatch = createIpcDispatcher(handlers);
    const bounds = { x: 280, y: 96, width: 800, height: 600 };

    expect(await dispatch('capture:show', { bounds })).toEqual({ ok: true, value: null });
    expect(await dispatch('capture:hide', null)).toEqual({ ok: true, value: null });
    for (const action of ['back', 'forward', 'reload', 'stop']) {
      expect(await dispatch('capture:history', { action })).toEqual({ ok: true, value: null });
    }
    expect(capture.shown).toEqual([bounds]);
    expect(capture.hidden).toBe(1);
    expect(capture.history).toEqual(['back', 'forward', 'reload', 'stop']);
    expect(await dispatch('capture:state', null)).toMatchObject({
      ok: true,
      value: { url: '', capturing: false },
    });
  });

  it('refuses capture input that does not match the contract', async () => {
    const { handlers, capture } = setup();
    const dispatch = createIpcDispatcher(handlers);
    for (const [channel, input] of [
      ['capture:show', { bounds: { x: 0, y: 0, width: 10 } }],
      ['capture:show', { bounds: { x: 0, y: 0, width: Number.NaN, height: 10 } }],
      ['capture:show', { bounds: { x: 0, y: 0, width: Infinity, height: 10 } }],
      ['capture:show', { bounds: { x: '0', y: 0, width: 10, height: 10 } }],
      ['capture:show', { bounds: { x: 0, y: 0, width: 10, height: 10 }, window: 2 }],
      ['capture:navigate', { address: 7 }],
      ['capture:navigate', { address: 'x'.repeat(5000) }],
      ['capture:navigate', { url: 'https://example.com/' }],
      ['capture:history', { action: 'close' }],
      ['capture:run', { screenshot: 'all' }],
      ['capture:run', { screenshot: 'none', url: 'https://example.com/' }],
      ['capture:run', null],
      ['capture:confirmConsent', { domain: '' }],
      ['capture:confirmConsent', { url: 'https://example.com/' }],
      ['capture:discard', { pendingId: 7 }],
    ] as const) {
      expect(await dispatch(channel, input), channel).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(capture.shown).toEqual([]);
    expect(capture.loaded).toEqual([]);
    expect(capture.captures).toEqual([]);
  });

  it('does not capture when no web page is open', async () => {
    const { handlers, capture } = setup();
    const dispatch = createIpcDispatcher(handlers);
    expect(await dispatch('capture:run', { screenshot: 'none' })).toEqual({
      ok: true,
      value: { ok: false, reason: 'failed', message: 'Open a web page first.' },
    });
    expect(capture.captures).toEqual([]);
  });

  it('asks for the confirmation of a new site before reading anything from it', async () => {
    const { handlers, capture, context } = setup();
    const dispatch = createIpcDispatcher(handlers);
    capture.url = LESSON;

    const first = await dispatch('capture:run', { screenshot: 'visible' });
    expect(first).toMatchObject({
      ok: true,
      value: {
        ok: false,
        reason: 'consent-needed',
        domain: 'example.com',
        robots: { status: 'no-rule', rule: null },
        robotsText: "The site's robots.txt has no rule for this page.",
      },
    });
    expect(capture.textRequests).toEqual(['https://www.example.com/robots.txt']);
    // Asking again changes nothing: the page is still not read.
    await dispatch('capture:run', { screenshot: 'visible' });
    expect(capture.captures).toEqual([]);
    expect(getDomainConsent(context, 'example.com')).toBeNull();
  });

  it('says what robots.txt has for the page, and stores it with the confirmation', async () => {
    const { handlers, capture, context } = setup();
    const dispatch = createIpcDispatcher(handlers);
    capture.url = 'https://example.com/private/lesson';

    expect(await dispatch('capture:run', { screenshot: 'none' })).toMatchObject({
      value: {
        reason: 'consent-needed',
        robots: { status: 'disallowed', rule: 'Disallow: /private/' },
      },
    });
    expect(await dispatch('capture:confirmConsent', { domain: 'example.com' })).toEqual({
      ok: true,
      value: { confirmed: true },
    });
    expect(getDomainConsent(context, 'example.com')).toMatchObject({
      domain: 'example.com',
      robots: { status: 'disallowed', rule: 'Disallow: /private/' },
    });

    capture.robotsTxt = null;
    capture.url = 'https://other.example.org/lesson';
    expect(await dispatch('capture:run', { screenshot: 'none' })).toMatchObject({
      value: {
        reason: 'consent-needed',
        domain: 'other.example.org',
        robots: { status: 'unreachable' },
      },
    });
  });

  it('confirms only the site that is on show', async () => {
    const { handlers, capture, context } = setup();
    const dispatch = createIpcDispatcher(handlers);
    capture.url = LESSON;
    await dispatch('capture:run', { screenshot: 'none' });

    // The interface cannot confirm a site by naming it.
    expect(await dispatch('capture:confirmConsent', { domain: 'bank.example.net' })).toEqual({
      ok: true,
      value: { confirmed: false },
    });
    // The user went elsewhere before answering: the answer was for another site.
    capture.url = 'https://elsewhere.example.org/';
    expect(await dispatch('capture:confirmConsent', { domain: 'example.com' })).toEqual({
      ok: true,
      value: { confirmed: false },
    });
    expect(getDomainConsent(context, 'example.com')).toBeNull();
    expect(getDomainConsent(context, 'bank.example.net')).toBeNull();
    expect(getDomainConsent(context, 'elsewhere.example.org')).toBeNull();
    expect(capture.captures).toEqual([]);
  });

  it('captures a confirmed site and keeps the image bytes in the main process', async () => {
    const { handlers, capture } = setup();
    const dispatch = createIpcDispatcher(handlers);
    capture.url = LESSON;
    await dispatch('capture:run', { screenshot: 'full' });
    await dispatch('capture:confirmConsent', { domain: 'example.com' });

    const result = await dispatch('capture:run', { screenshot: 'full' });

    expect(capture.captures).toEqual(['full']);
    expect(result).toMatchObject({
      ok: true,
      value: {
        ok: true,
        capture: { kind: 'page', url: LESSON, title: 'Lesson 1' },
        images: [{ id: 1, mediaType: 'image/png', byteLength: IMAGE_BYTES.length }],
        screenshots: [{ index: 1 }],
        screenshotsComplete: true,
      },
    });
    if (!result.ok) throw new Error('expected a result');
    const value = result.value as Record<string, unknown>;
    expect(Object.keys(value).sort()).toEqual([
      'capture',
      'durationMs',
      'images',
      'ok',
      'parts',
      'pendingId',
      'screenshots',
      'screenshotsComplete',
      'sourceChangedCount',
    ]);
    // No card was saved from this page before: nothing to mark.
    expect(value['sourceChangedCount']).toBe(0);
    // The parts the user can keep or cut: only what the main process really holds.
    expect((value['parts'] as { id: string }[]).map((part) => part.id)).toEqual([
      'text',
      'image:1',
      'screenshot',
    ]);
    expect(JSON.stringify(value)).not.toContain(Buffer.from(IMAGE_BYTES).toString('base64'));
    expect(typeof value['pendingId']).toBe('string');
    // After a change of language the parts are described again, for the capture still waiting.
    try {
      setLocale('pt-BR');
      const again = await dispatch('capture:parts', { pendingId: value['pendingId'] as string });
      if (!again.ok || again.value === null) throw new Error('expected the parts');
      const parts = again.value as { id: string; label: string }[];
      expect(parts.map((part) => part.id)).toEqual(['text', 'image:1', 'screenshot']);
      expect(parts[0]?.label).not.toBe((value['parts'] as { label: string }[])[0]?.label);
    } finally {
      setLocale('en');
    }
    // The other pages of a confirmed site need no new question.
    capture.url = 'https://example.com/course/lesson-2';
    expect(await dispatch('capture:run', { screenshot: 'none' })).toMatchObject({
      value: { ok: true },
    });
    expect(await dispatch('capture:discard', { pendingId: value['pendingId'] as string })).toEqual({
      ok: true,
      value: null,
    });
    expect(await dispatch('capture:parts', { pendingId: value['pendingId'] as string })).toEqual({
      ok: true,
      value: null,
    });
  });

  it('drops a capture of a page that moved to a site the user has not confirmed', async () => {
    const { handlers, capture } = setup();
    const dispatch = createIpcDispatcher(handlers);
    capture.url = LESSON;
    await dispatch('capture:run', { screenshot: 'none' });
    await dispatch('capture:confirmConsent', { domain: 'example.com' });
    capture.urlAfterCapture = 'https://tracker.example.net/landing';

    expect(await dispatch('capture:run', { screenshot: 'none' })).toEqual({
      ok: true,
      value: {
        ok: false,
        reason: 'failed',
        message: 'The page changed while it was being captured. Try again.',
      },
    });
  });
});

describe('draft calls', () => {
  const LESSON = 'https://www.example.com/course/lesson-1';
  const IN_PAGE = 'The mitochondrion is the powerhouse of the cell.';

  function card(excerpt: string, overrides: Record<string, unknown> = {}) {
    return {
      question: 'What is the mitochondrion called?',
      options: [
        { id: 'a', text: 'The powerhouse of the cell' },
        { id: 'b', text: 'The control centre of the cell' },
        { id: 'c', text: 'The recycling plant of the cell' },
      ],
      correctOptionIds: ['a'],
      explanation: 'It produces most of the ATP the cell uses.',
      source: { section: '', excerpt },
      tags: ['cell biology'],
      ...overrides,
    };
  }
  const answer = (cards: unknown[]) => makeResponse({ text: JSON.stringify({ cards }) });

  type Setup = ReturnType<typeof setup>;

  /** A collection with a profile of its own, a stored key and a capture of the lesson waiting. */
  async function ready(test: Setup, screenshot: 'none' | 'visible' | 'full' = 'full') {
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Biology' });
    updateGenerationProfile(test.context, collection.id, {
      ...collection.generationProfile,
      styleInstructions: 'Scenario questions in the style of the entrance exam.',
      defaultOptionsPerCard: 3,
    });
    test.vault.key = KEY;
    test.capture.url = LESSON;
    await dispatch('capture:run', { screenshot });
    await dispatch('capture:confirmConsent', { domain: 'example.com' });
    const run = await dispatch('capture:run', { screenshot });
    if (!run.ok) throw new Error('expected a capture');
    const outcome = run.value as CaptureOutcome;
    const create = async (overrides: Record<string, unknown> = {}) => {
      const result = await dispatch('drafts:create', {
        pendingId: outcome.pendingId,
        collectionId: collection.id,
        keptParts: outcome.parts.map((part) => part.id),
        settings: { cardCount: 5, optionsPerCard: 3, focus: '' },
        ...overrides,
      });
      if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
      return result.value as DraftCreateResult;
    };
    return { dispatch, collection, outcome, create };
  }

  const imagesIn = (request: { messages: { content: { type: string }[] }[] }) =>
    request.messages[0]?.content.filter((block) => block.type === 'image').length;

  it('drafts with the model chosen in Settings on this device (F1)', async () => {
    const test = setup([answer([card(IN_PAGE)]), answer([card(IN_PAGE)])]);
    const first = await ready(test);
    await first.create();
    expect(test.fake.requests[0]?.model).toBe('claude-sonnet-5-5');

    await first.dispatch('preferences:setModel', { model: 'claude-opus-5-5' });
    const second = await ready(test);
    await second.create();
    expect(test.fake.requests[1]?.model).toBe('claude-opus-5-5');
  });

  it('drafts through the Claude chat without a key, with the answer pasted back (ADR 022)', async () => {
    const test = setup();
    const { dispatch, create } = await ready(test);
    test.vault.key = null;
    await dispatch('preferences:setDraftVia', { via: 'chat' });
    const drafting = create();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const pending = test.chat.getState().pending;
    expect(pending?.text).toContain('Scenario questions in the style of the entrance exam.');
    // The chat mode carries text only.
    expect(pending?.leftOutImages).toBe(0);
    // A window that opens now finds the prompt waiting.
    expect(await dispatch('chat:pending', null)).toEqual({
      ok: true,
      value: { ...pending, provider: 'anthropic' },
    });
    expect(await dispatch('clipboard:write', { text: pending?.text ?? '' })).toEqual({
      ok: true,
      value: null,
    });
    expect(test.clipboard).toEqual([pending?.text]);
    expect(await dispatch('chat:answer', { text: 'Which topic?' })).toMatchObject({
      ok: true,
      value: { ok: false },
    });
    const pasted = '```json\n' + JSON.stringify({ cards: [card(IN_PAGE)] }) + '\n```';
    expect(await dispatch('chat:answer', { text: pasted })).toEqual({
      ok: true,
      value: { ok: true },
    });
    expect(await drafting).toMatchObject({ ok: true, draftCount: 1 });
    expect(test.fake.requests).toHaveLength(0);
    expect(test.keysUsed).toEqual([]);
  });

  it('cancels a prompt waiting for the Claude chat', async () => {
    const test = setup();
    const { dispatch, create } = await ready(test);
    await dispatch('preferences:setDraftVia', { via: 'chat' });
    const drafting = create();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(test.chat.getState().pending).not.toBeNull();
    await dispatch('drafts:cancel', null);
    expect(await drafting).toMatchObject({ ok: false, kind: 'cancelled' });
    expect(test.chat.getState().pending).toBeNull();
  });

  it('gives the ranges and defaults of an import from core', async () => {
    const dispatch = createIpcDispatcher(setup().handlers);
    expect(await dispatch('drafts:options', null)).toEqual({
      ok: true,
      value: {
        defaultCardCount: 10,
        cardCount: { min: 1, max: 30 },
        optionsPerCard: { min: 2, max: 5 },
        maxFocusLength: 500,
        maxImages: 20,
        maxScreenshots: 8,
      },
    });
  });

  it('gives the name and the generation profile of a collection', async () => {
    const test = setup();
    const { dispatch, collection } = await ready(test);
    expect(await dispatch('collections:get', { id: collection.id })).toMatchObject({
      ok: true,
      value: {
        id: collection.id,
        name: 'Biology',
        profile: {
          styleInstructions: 'Scenario questions in the style of the entrance exam.',
          defaultOptionsPerCard: 3,
        },
      },
    });
    expect(await dispatch('collections:get', { id: 'col_missing' })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
  });

  it('drafts with the profile of the collection and stores the capture, drafts and files', async () => {
    const test = setup([
      answer([card(IN_PAGE), card('This sentence is not in the page.'), { question: 'Broken' }]),
    ]);
    const { collection, create } = await ready(test);

    const result = await create({ settings: { cardCount: 5, optionsPerCard: 3, focus: ' ATP ' } });

    expect(result).toMatchObject({
      ok: true,
      draftCount: 2,
      rejectedCount: 1,
      unverifiedCount: 1,
      fallbackUsed: false,
    });
    if (!result.ok) throw new Error('expected drafts');
    // The key went to the client and nowhere else.
    expect(test.keysUsed).toEqual([KEY]);
    expect(JSON.stringify(result)).not.toContain(KEY);

    const request = test.fake.requests[0];
    if (!request) throw new Error('expected a request');
    // F4: the generation profile is in the system instruction of the request.
    expect(JSON.stringify(request.system)).toContain(
      'Scenario questions in the style of the entrance exam.',
    );
    // One image and one screenshot were kept.
    expect(imagesIn(request)).toBe(2);
    const sent = JSON.stringify(request.messages);
    expect(sent).toContain(Buffer.from(IMAGE_BYTES).toString('base64'));
    expect(sent).toContain('ATP');
    expect(JSON.stringify(request)).not.toContain(KEY);

    expect(listCapturesWithDrafts(test.context)).toMatchObject([
      { id: result.captureId, collectionId: collection.id, title: 'Lesson 1', draftCount: 2 },
    ]);
    expect(listDrafts(test.context, result.captureId).map((draft) => draft.decision)).toEqual([
      'undecided',
      'undecided',
    ]);
    const files = test.files.saved.get(result.captureId);
    expect(files?.images.map((entry) => entry.id)).toEqual([1]);
    expect(files?.screenshots).toHaveLength(1);
  });

  it('stops holding the capture once its drafts are stored', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { create, dispatch, outcome } = await ready(test);
    expect(await create()).toMatchObject({ ok: true });

    expect(await create()).toMatchObject({ ok: false, kind: 'stale-capture' });
    expect(
      await dispatch('capture:preview', { pendingId: outcome.pendingId, partId: 'image:1' }),
    ).toEqual({ ok: true, value: { dataUrl: null } });
    expect(test.fake.requests).toHaveLength(1);
  });

  it('drafts only from the capture that is waiting now, not from one it replaced', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { create, dispatch, collection } = await ready(test);
    // A second capture takes the place of the first.
    const again = await dispatch('capture:run', { screenshot: 'none' });
    if (!again.ok) throw new Error('expected a capture');
    const second = again.value as CaptureOutcome;

    expect(await create()).toMatchObject({ ok: false, kind: 'stale-capture' });
    expect(test.fake.requests).toEqual([]);

    expect(
      await dispatch('drafts:create', {
        pendingId: second.pendingId,
        collectionId: collection.id,
        keptParts: ['text'],
        settings: { cardCount: 5, optionsPerCard: 3, focus: '' },
      }),
    ).toMatchObject({ ok: true, value: { ok: true, draftCount: 1 } });
  });

  it('sends and stores only the parts the user kept', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { create } = await ready(test);

    const result = await create({ keptParts: ['text', 'image:7', 'no-such-part'] });

    if (!result.ok) throw new Error(result.message);
    const request = test.fake.requests[0];
    if (!request) throw new Error('expected a request');
    expect(imagesIn(request)).toBe(0);
    expect(getCapture(test.context, result.captureId)?.payload.images).toEqual([]);
    expect(test.files.saved.get(result.captureId)).toEqual({ images: [], screenshots: [] });
  });

  it('does not offer a screenshot that was not taken', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { outcome, create } = await ready(test, 'none');
    expect(outcome.parts.map((part) => part.id)).toEqual(['text', 'image:1']);

    await create({ keptParts: ['text', 'image:1', 'screenshot'] });

    const request = test.fake.requests[0];
    if (!request) throw new Error('expected a request');
    expect(imagesIn(request)).toBe(1);
  });

  it('asks for an API key before anything is sent, and keeps the capture meanwhile', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { create } = await ready(test);
    test.vault.key = null;

    expect(await create()).toEqual({
      ok: false,
      kind: 'missing-key',
      message: 'Add your Anthropic API key in Settings, or choose the Claude chat there.',
    });
    expect(test.fake.requests).toEqual([]);
    expect(listCapturesWithDrafts(test.context)).toEqual([]);

    test.vault.key = KEY;
    expect(await create()).toMatchObject({ ok: true, draftCount: 1 });
  });

  it('reports a failure of the API in words and stores nothing, so the user can try again', async () => {
    const test = setup([new ClaudeError('rate-limit'), answer([card(IN_PAGE)])]);
    const { create } = await ready(test);

    expect(await create()).toEqual({
      ok: false,
      kind: 'rate-limit',
      message: 'The API rate limit was reached. Wait a moment and try again.',
    });
    expect(listCapturesWithDrafts(test.context)).toEqual([]);
    expect(test.files.saved.size).toBe(0);

    expect(await create()).toMatchObject({ ok: true, draftCount: 1 });
  });

  it('stores nothing when no card of the answer passes the checks', async () => {
    const test = setup([answer([{ question: 'Broken' }])]);
    const { create } = await ready(test);

    expect(await create()).toMatchObject({ ok: false, kind: 'no-cards' });
    expect(listCapturesWithDrafts(test.context)).toEqual([]);
    expect(test.files.saved.size).toBe(0);
  });

  it('refuses settings outside the ranges of core, before calling the API', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { dispatch, outcome, collection } = await ready(test);
    const call = (settings: Record<string, unknown>) =>
      dispatch('drafts:create', {
        pendingId: outcome.pendingId,
        collectionId: collection.id,
        keptParts: ['text'],
        settings,
      });

    for (const settings of [
      { cardCount: 31, optionsPerCard: 3, focus: '' },
      { cardCount: 0, optionsPerCard: 3, focus: '' },
      { cardCount: 5, optionsPerCard: 6, focus: '' },
      { cardCount: 5, optionsPerCard: 1, focus: '' },
      { cardCount: 2.5, optionsPerCard: 3, focus: '' },
      { cardCount: 5, optionsPerCard: 3 },
      { cardCount: 5, optionsPerCard: 3, focus: 'x'.repeat(501) },
      { cardCount: 5, optionsPerCard: 3, focus: '', model: 'claude-opus-5-5' },
    ]) {
      expect(await call(settings), JSON.stringify(settings)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(test.fake.requests).toEqual([]);
  });

  it('reports a collection that does not exist any more', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { create, dispatch, outcome } = await ready(test);
    expect(
      await dispatch('drafts:create', {
        pendingId: outcome.pendingId,
        collectionId: 'col_missing',
        keptParts: ['text'],
        settings: { cardCount: 5, optionsPerCard: 3, focus: '' },
      }),
    ).toMatchObject({ ok: false, code: 'not-found' });
    expect(test.fake.requests).toEqual([]);
    // The capture is still waiting.
    expect(await create()).toMatchObject({ ok: true });
  });

  it('keeps the drafts when the image files cannot be written, and reports the problem', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const { create } = await ready(test);
    test.files.failWith = new Error('disk full');

    expect(await create()).toMatchObject({ ok: true, draftCount: 1 });
    expect(test.files.problems).toEqual(['saving the images of a capture']);
    expect(listCapturesWithDrafts(test.context)).toHaveLength(1);
  });

  it('runs one request at a time and cancels it when asked', async () => {
    let started = 0;
    const api: ClaudeApi = {
      createMessage: (_request, options) => {
        started += 1;
        return new Promise((_resolve, reject) => {
          const timer = setInterval(() => {
            if (!options?.signal?.aborted) return;
            clearInterval(timer);
            reject(new ClaudeError('cancelled'));
          }, 1);
        });
      },
      checkKey: () => Promise.resolve(),
    };
    const test = setup([], 'vault', api);
    const { create, dispatch } = await ready(test);

    const first = create();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await create()).toMatchObject({ ok: false, kind: 'busy' });
    expect(await dispatch('drafts:cancel', null)).toEqual({ ok: true, value: null });

    expect(await first).toEqual({
      ok: false,
      kind: 'cancelled',
      message: 'The request was cancelled.',
    });
    expect(started).toBe(1);
    expect(listCapturesWithDrafts(test.context)).toEqual([]);
    // Free again after the cancel, and cancelling with nothing running does nothing.
    expect(await dispatch('drafts:cancel', null)).toEqual({ ok: true, value: null });
    const second = create();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await dispatch('drafts:cancel', null);
    expect(await second).toMatchObject({ kind: 'cancelled' });
    expect(started).toBe(2);
  });

  it('makes a capture from pasted text without a site, a browser or a question', async () => {
    const test = setup([answer([card(IN_PAGE)])]);
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Biology' });
    test.vault.key = KEY;

    const pasted = await dispatch('capture:paste', { text: `  ${LESSON_TEXT}  ` });

    if (!pasted.ok) throw new Error('expected a result');
    const outcome = pasted.value as { ok: true } & CaptureOutcome;
    expect(outcome).toMatchObject({
      ok: true,
      capture: { kind: 'paste', url: null, title: 'Pasted text' },
      images: [],
      screenshots: [],
    });
    expect(outcome.parts.map((part) => [part.id, part.label, part.detail])).toEqual([
      ['text', 'Text', '39 words'],
    ]);
    expect(test.capture.captures).toEqual([]);
    expect(test.capture.textRequests).toEqual([]);

    const drafted = await dispatch('drafts:create', {
      pendingId: outcome.pendingId,
      collectionId: collection.id,
      keptParts: ['text'],
      settings: { cardCount: 3, optionsPerCard: 3, focus: '' },
    });
    expect(drafted).toMatchObject({ ok: true, value: { ok: true, draftCount: 1 } });
    expect(listCapturesWithDrafts(test.context)).toMatchObject([
      { title: 'Pasted text', url: null, draftCount: 1 },
    ]);
  });

  it('says why pasted text cannot be used', async () => {
    const { handlers } = setup();
    const dispatch = createIpcDispatcher(handlers);
    expect(await dispatch('capture:paste', { text: '   \n\n ' })).toEqual({
      ok: true,
      value: { ok: false, message: 'There is no text to read.' },
    });
    expect(await dispatch('capture:paste', { text: 5 })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
  });

  it('shows a small picture of an image or of the screenshot of the waiting capture only', async () => {
    const test = setup();
    const { dispatch, outcome } = await ready(test);
    const preview = (pendingId: string, partId: string) =>
      dispatch('capture:preview', { pendingId, partId });

    expect(await preview(outcome.pendingId, 'image:1')).toEqual({
      ok: true,
      value: { dataUrl: `data:image/png;thumbnail,${String(IMAGE_BYTES.length)}` },
    });
    expect(await preview(outcome.pendingId, 'screenshot')).toEqual({
      ok: true,
      value: { dataUrl: `data:image/jpeg;thumbnail,${String(IMAGE_BYTES.length)}` },
    });
    for (const partId of ['image:2', 'text', 'image:1/../x', 'image:-1', '']) {
      expect(await preview(outcome.pendingId, partId), partId).toEqual({
        ok: true,
        value: { dataUrl: null },
      });
    }
    expect(await preview('another-capture', 'image:1')).toEqual({
      ok: true,
      value: { dataUrl: null },
    });
  });
});

describe('draft triage calls', () => {
  const LESSON = 'https://www.example.com/course/lesson-1';
  const IN_PAGE = 'The mitochondrion is the powerhouse of the cell.';

  function card(question: string, excerpt = IN_PAGE) {
    return {
      question,
      options: [
        { id: 'a', text: 'The powerhouse of the cell' },
        { id: 'b', text: 'The control centre of the cell' },
        { id: 'c', text: 'The recycling plant of the cell' },
      ],
      correctOptionIds: ['a'],
      explanation: 'It produces most of the ATP the cell uses.',
      source: { section: 'Organelles', excerpt },
      tags: ['cell biology'],
    };
  }
  const answer = (cards: unknown[]) => makeResponse({ text: JSON.stringify({ cards }) });

  /** Three drafts of one capture, waiting in a collection with a profile of its own. */
  async function drafted(extraAnswers: (MessageResponse | Error)[] = []) {
    const test = setup([
      answer([card('First?'), card('Second?', 'Not a sentence of the page.'), card('Third?')]),
      ...extraAnswers,
    ]);
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Biology' });
    updateGenerationProfile(test.context, collection.id, {
      ...collection.generationProfile,
      styleInstructions: 'Scenario questions in the style of the entrance exam.',
    });
    test.vault.key = KEY;
    test.capture.url = LESSON;
    await dispatch('capture:run', { screenshot: 'full' });
    await dispatch('capture:confirmConsent', { domain: 'example.com' });
    const run = await dispatch('capture:run', { screenshot: 'full' });
    if (!run.ok) throw new Error('expected a capture');
    const outcome = run.value as CaptureOutcome;
    const created = await dispatch('drafts:create', {
      pendingId: outcome.pendingId,
      collectionId: collection.id,
      keptParts: ['text', 'image:1'],
      settings: { cardCount: 5, optionsPerCard: 3, focus: '' },
    });
    if (!created.ok) throw new Error(created.message);
    const result = created.value as DraftCreateResult;
    if (!result.ok) throw new Error(result.message);
    const captureId = result.captureId;
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    const open = () => call<DraftsState>('drafts:open', { captureId });
    const cardCount = () =>
      getWorkspaceSummary(test.context, { dayEnd: new Date('2027-01-01T00:00:00Z') }).collections[0]
        ?.cardCount;
    return { test, dispatch, collection, captureId, call, open, cardCount };
  }

  it('lists the captures with drafts and opens the drafts of one', async () => {
    const { dispatch, collection, captureId, open } = await drafted();

    expect(await dispatch('drafts:list', null)).toMatchObject({
      ok: true,
      value: [{ id: captureId, collectionId: collection.id, title: 'Lesson 1', draftCount: 3 }],
    });
    const state = await open();
    expect(state).toMatchObject({
      status: 'open',
      captureId,
      collectionId: collection.id,
      title: 'Lesson 1',
      url: LESSON,
      keptCount: 0,
      undecidedCount: 3,
      discardedCount: 0,
    });
    expect(state.drafts.map((draft) => [draft.card.question, draft.excerptFound])).toEqual([
      ['First?', true],
      ['Second?', false],
      ['Third?', true],
    ]);
    expect(Object.keys(state)).not.toContain('savedCards');
    expect(await dispatch('drafts:open', { captureId: 'cap_missing' })).toMatchObject({
      ok: true,
      value: { status: 'missing', drafts: [] },
    });
  });

  it('records the decision on a draft, and ignores a draft of another capture', async () => {
    const { call, captureId, open } = await drafted();
    const [first, second] = (await open()).drafts;
    if (!first || !second) throw new Error('expected drafts');

    let state = await call<DraftsState>('drafts:decide', {
      captureId,
      draftId: first.id,
      decision: 'discard',
    });
    expect(state).toMatchObject({ discardedCount: 1, undecidedCount: 2 });
    state = await call<DraftsState>('drafts:decide', {
      captureId,
      draftId: second.id,
      decision: 'keep',
    });
    expect(state.drafts.map((draft) => draft.decision)).toEqual(['discard', 'keep', 'undecided']);
    state = await call<DraftsState>('drafts:decide', {
      captureId,
      draftId: first.id,
      decision: 'undecided',
    });
    expect(state.drafts[0]?.decision).toBe('undecided');

    state = await call<DraftsState>('drafts:decide', {
      captureId,
      draftId: 'drf_of_another_capture',
      decision: 'discard',
    });
    expect(state.discardedCount).toBe(0);
  });

  it('edits a draft under the rules of core and says which rule an edit breaks', async () => {
    const { call, dispatch, captureId, open } = await drafted();
    const [first] = (await open()).drafts;
    if (!first) throw new Error('expected a draft');
    const edit = (card: unknown) =>
      call<DraftEditResult>('drafts:edit', { captureId, draftId: first.id, card });

    const changed = await edit({
      ...first.card,
      question: 'Which organelle makes most of the ATP?',
      correctOptionIds: ['b'],
    });
    if (!changed.ok) throw new Error(changed.issues.join('; '));
    // An edited draft is one the user wants.
    expect(changed.state.drafts[0]).toMatchObject({
      decision: 'keep',
      card: { question: 'Which organelle makes most of the ATP?', correctOptionIds: ['b'] },
    });

    const broken = await edit({ ...first.card, question: '   ', correctOptionIds: ['z'] });
    expect(broken.ok).toBe(false);
    if (broken.ok) throw new Error('expected issues');
    expect(broken.issues.length).toBeGreaterThanOrEqual(2);
    expect((await open()).drafts[0]?.card.question).toBe('Which organelle makes most of the ATP?');

    for (const card of [{ ...first.card, extra: true }, { question: 'Only a question' }, 'text']) {
      expect(await dispatch('drafts:edit', { captureId, draftId: first.id, card })).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
  });

  it('saves every draft that was not discarded, in one action, and closes the capture', async () => {
    const { test, call, dispatch, captureId, collection, open, cardCount } = await drafted();
    const [first] = (await open()).drafts;
    if (!first) throw new Error('expected a draft');
    await call('drafts:decide', { captureId, draftId: first.id, decision: 'discard' });
    expect(test.files.saved.has(captureId)).toBe(true);

    expect(await call('drafts:save', { captureId })).toEqual({
      savedCount: 2,
      collectionId: collection.id,
    });

    expect(cardCount()).toBe(2);
    expect(await dispatch('drafts:list', null)).toEqual({ ok: true, value: [] });
    expect(getCapture(test.context, captureId)).toBeNull();
    expect(test.files.saved.has(captureId)).toBe(false);
    // A second save has nothing to do.
    expect(await call('drafts:save', { captureId })).toEqual({ savedCount: 0, collectionId: null });
    expect(cardCount()).toBe(2);
  });

  it('saves nothing when every draft was discarded, and keeps them for a change of mind', async () => {
    const { call, captureId, collection, open, cardCount } = await drafted();
    for (const draft of (await open()).drafts) {
      await call('drafts:decide', { captureId, draftId: draft.id, decision: 'discard' });
    }
    expect(await call('drafts:save', { captureId })).toEqual({
      savedCount: 0,
      collectionId: collection.id,
    });
    expect(cardCount()).toBe(0);
    expect((await open()).drafts).toHaveLength(3);
  });

  it('drops a capture with all its drafts and files, and no card is made', async () => {
    const { test, call, dispatch, captureId, cardCount } = await drafted();

    expect(await call('drafts:discardAll', { captureId })).toBeNull();

    expect(await dispatch('drafts:list', null)).toEqual({ ok: true, value: [] });
    expect(getCapture(test.context, captureId)).toBeNull();
    expect(test.files.saved.has(captureId)).toBe(false);
    expect(cardCount()).toBe(0);
  });

  it('drafts again from the same capture and replaces all the drafts (F20)', async () => {
    const { test, call, captureId, open } = await drafted([
      answer([card('New first?'), card('New second?')]),
    ]);
    const [first] = (await open()).drafts;
    if (!first) throw new Error('expected a draft');
    await call('drafts:decide', { captureId, draftId: first.id, decision: 'discard' });

    const result = await call<RegenerateResult>('drafts:regenerate', {
      captureId,
      adjustment: '  harder this time ',
    });

    if (!result.ok) throw new Error(result.message);
    expect(result.state.drafts.map((draft) => [draft.card.question, draft.decision])).toEqual([
      ['New first?', 'undecided'],
      ['New second?', 'undecided'],
    ]);
    const request = test.fake.requests[1];
    if (!request) throw new Error('expected a second request');
    // The same profile, the same kept parts with the stored image, as many cards as before.
    expect(JSON.stringify(request.system)).toContain(
      'Scenario questions in the style of the entrance exam.',
    );
    const sent = JSON.stringify(request.messages);
    expect(sent).toContain(Buffer.from(IMAGE_BYTES).toString('base64'));
    expect(request.messages[0].content.filter((block) => block.type === 'image')).toHaveLength(1);
    expect(sent).toContain('- Cards: 3\\n- Options per card: 3');
    expect(sent).toContain('harder this time');
    expect(test.keysUsed).toEqual([KEY, KEY]);
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it('keeps the drafts that were there when drafting again fails', async () => {
    const { test, call, dispatch, open } = await drafted([new ClaudeError('rate-limit')]);
    const { captureId } = await open();

    expect(await call('drafts:regenerate', { captureId, adjustment: '' })).toEqual({
      ok: false,
      kind: 'rate-limit',
      message: 'The API rate limit was reached. Wait a moment and try again.',
    });
    expect((await open()).drafts.map((draft) => draft.card.question)).toEqual([
      'First?',
      'Second?',
      'Third?',
    ]);

    test.vault.key = null;
    expect(await call('drafts:regenerate', { captureId, adjustment: '' })).toMatchObject({
      ok: false,
      kind: 'missing-key',
    });
    expect(
      await dispatch('drafts:regenerate', { captureId: 'cap_missing', adjustment: '' }),
    ).toMatchObject({ ok: false, code: 'not-found' });
    expect(test.fake.requests).toHaveLength(2);
  });

  it('drafts again without the images when their files cannot be read', async () => {
    const { test, call, captureId } = await drafted([answer([card('New first?')])]);
    test.files.failWith = new Error('unreadable');

    expect(await call('drafts:regenerate', { captureId, adjustment: '' })).toMatchObject({
      ok: true,
    });
    expect(test.files.problems).toEqual(['reading the images of a capture']);
    expect(
      test.fake.requests[1]?.messages[0]?.content.some((block) => block.type === 'image'),
    ).toBe(false);
  });
});

describe('course run calls (ADR 034)', () => {
  const COURSE = 'https://learn.example.com/course';
  const LESSON_TEXT_1 = [
    'Memory of a fact fades over time unless the fact is recalled again.',
    'The forgetting curve describes how the chance of recalling a fact drops as days pass without a review.',
    'Each successful recall makes the memory more stable, so the next review can wait longer.',
    'Stability is the number of days it takes for the chance of recall to fall to ninety percent.',
    'Difficulty describes how hard a card is for one person, and a hard card gains stability slowly.',
  ].join('\n\n');
  const QUIZ_TEXT = [
    'Question 1. What does a review log record?',
    'The rating you gave and the time of the review',
    'Only the text of the card',
    'Correct: the rating you gave and the time of the review.',
    'Question 2. A learner rates a card Again. What happens to the card next?',
    'It goes back to a short relearning step',
    'It is deleted from the collection',
  ].join('\n\n');
  const FOUR = ['a', 'b', 'c', 'd'];

  const link = (href: string, text: string, heading: string | null = 'Module 1: Memory') => ({
    href,
    text,
    heading,
    role: 'main',
    current: false,
  });
  const OUTLINE = {
    version: 1,
    url: COURSE,
    title: 'Spaced Repetition Basics',
    links: [
      link(`${COURSE}/lesson-1`, 'Why we forget'),
      link(`${COURSE}/quiz-1`, 'Module quiz'),
      link(`${COURSE}/members`, 'Members only'),
      link('https://forum.example.org/topic', 'Forum'),
      link('https://learn.example.com/logout', 'Sign out', null),
    ],
    truncated: false,
  };

  const courseQuestion = (question: string, excerpt: string, answerShown: boolean) => ({
    page: 1,
    question,
    options: FOUR.map((id) => ({ id, text: `${question} answer ${id}` })),
    correctOptionIds: ['a'],
    answerShown,
    explanation: 'The page says so.',
    source: { section: '', excerpt },
    tags: ['logs'],
  });
  const questionsAnswer = () =>
    makeResponse({
      text: JSON.stringify({
        questions: [
          courseQuestion(
            'What does a review log record?',
            'the rating you gave and the time of the review',
            true,
          ),
          courseQuestion(
            'A learner rates a card Again. What happens to the card next?',
            'A learner rates a card Again',
            false,
          ),
        ],
      }),
    });
  const styleAnswer = () =>
    makeResponse({
      text: JSON.stringify({
        styleInstructions: 'Direct questions that open with "What".',
        questionStyle: 'direct',
        difficulty: 'foundational',
        explanationLength: 'short',
        questionLanguage: 'en',
        examDomains: [],
      }),
    });
  const lessonAnswer = () =>
    makeResponse({
      text: JSON.stringify({
        cards: ['What is stability?', 'What does difficulty describe?', 'What fades?'].map(
          (question) => ({
            question,
            options: FOUR.map((id) => ({ id, text: `${question} option ${id}` })),
            correctOptionIds: ['b'],
            explanation: 'The lesson says so.',
            source: { section: '', excerpt: 'Stability is the number of days' },
            tags: ['memory'],
          }),
        ),
      }),
    });

  type Setup = ReturnType<typeof setup>;

  /** The course page on show, its site confirmed, a key stored and a collection to fill. */
  function ready(test: Setup) {
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async <T>(channel: string, input: unknown = null): Promise<T> => {
      const result = await dispatch(channel, input);
      if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
      return result.value as T;
    };
    const collection = createCollection(test.context, { name: 'Memory' });
    test.vault.key = KEY;
    test.capture.url = COURSE;
    test.capture.outlineRaw = OUTLINE;
    test.capture.pages = {
      [`${COURSE}/lesson-1`]: { text: LESSON_TEXT_1 },
      [`${COURSE}/quiz-1`]: { text: QUIZ_TEXT },
      [`${COURSE}/members`]: { endsOn: 'https://sso.example.org/login' },
    };
    confirmDomainConsent(test.context, { url: COURSE });
    const ended = async () => {
      await vi.waitFor(() => {
        expect(['finished', 'stopped', 'failed']).toContain(test.course.views.at(-1)?.run.phase);
      });
      return call<CourseView>('course:state');
    };
    const pages = (...names: string[]) =>
      names.map((name) => ({
        url: `${COURSE}/${name}`,
        kind: name.startsWith('quiz') ? ('questions' as const) : ('lesson' as const),
      }));
    const start = (ticked: { url: string; kind: 'lesson' | 'questions' }[]) =>
      call<{ ok: boolean; message?: string }>('course:start', {
        collectionId: collection.id,
        pages: ticked,
        cardsPerLesson: 5,
        checkQuality: false,
      });
    return { dispatch, call, collection, ended, pages, start };
  }

  it('asks for the confirmation of the site before reading its outline', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    test.capture.url = COURSE;
    test.capture.outlineRaw = OUTLINE;

    expect(await dispatch('course:outline', null)).toMatchObject({
      ok: true,
      value: { ok: false, reason: 'consent-needed', domain: 'learn.example.com' },
    });
    await dispatch('capture:confirmConsent', { domain: 'learn.example.com' });
    const read = await dispatch('course:outline', null);
    if (!read.ok) throw new Error(read.message);
    const outline = read.value as CourseOutlineResult;
    if (!outline.ok) throw new Error('expected an outline');
    // The forum is another site and the sign-out link acts on the account: neither is offered.
    expect(outline.outline.items.map((item) => [item.title, item.kind, item.suggested])).toEqual([
      ['Why we forget', 'lesson', true],
      ['Module quiz', 'questions', true],
      ['Members only', 'lesson', true],
    ]);
    expect(outline.outline).toMatchObject({ title: 'Spaced Repetition Basics', url: COURSE });
  });

  it('reads no outline without a page, and says when the page lists nothing of the course', async () => {
    const test = setup();
    const { call } = ready(test);
    test.capture.outlineRaw = { ...OUTLINE, links: [link('https://forum.example.org/a', 'A')] };
    expect(await call('course:outline')).toMatchObject({ ok: false, reason: 'failed' });
    test.capture.outlineRaw = '<script>';
    expect(await call<CourseOutlineResult>('course:outline')).toMatchObject({
      ok: false,
      message: expect.stringContaining('could not be read') as string,
    });
    test.capture.url = null;
    expect(await call('course:outline')).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Open a web page first.',
    });
  });

  it('walks the ticked pages, sets the profile from the questions and drafts the lesson', async () => {
    const test = setup([questionsAnswer(), styleAnswer(), lessonAnswer()]);
    const { call, collection, ended, pages, start } = ready(test);
    await call('course:outline');

    expect(await start(pages('quiz-1', 'lesson-1'))).toMatchObject({ ok: true });
    const view = await ended();
    // The order of the course, not the order the window sent.
    expect(test.capture.opened).toEqual([`${COURSE}/lesson-1`, `${COURSE}/quiz-1`]);
    expect(test.course.waits).toEqual([COURSE_LIMITS.minPauseMs]);
    expect(view.run).toMatchObject({
      phase: 'finished',
      courseTitle: 'Spaced Repetition Basics',
      summary: { questionsFound: 2, unconfirmedCount: 1, draftedCount: 3, profileChanged: true },
    });
    expect(view.run.items.map((item) => [item.title, item.group, item.status])).toEqual([
      ['Why we forget', 'Module 1: Memory', 'done'],
      ['Module quiz', 'Module 1: Memory', 'done'],
    ]);
    expect(view.canRestoreProfile).toBe(true);
    expect(getCollection(test.context, collection.id)?.generationProfile).toMatchObject({
      styleInstructions: expect.stringContaining('Direct questions') as string,
      referenceQuestions: [expect.any(String), expect.any(String)],
    });
    // The profile goes in every request of the run as the system instruction (F4).
    expect(test.fake.requests).toHaveLength(3);
    expect(JSON.stringify(test.fake.requests[2]?.system)).toContain('Direct questions');

    // Nothing is a card until the user says so; then only the drafts nothing objected to.
    expect(listCards(test.context, collection.id)).toHaveLength(0);
    const saved = await call<CourseSaveResult>('course:saveClear');
    expect(saved).toMatchObject({ savedCount: 4, waitingCount: 1 });
    expect(saved.view.run.summary).toMatchObject({ weakCount: 1 });
    expect(listCards(test.context, collection.id)).toHaveLength(4);

    expect(await call('course:restoreProfile')).toMatchObject({
      restored: true,
      view: { canRestoreProfile: false },
    });
    expect(getCollection(test.context, collection.id)?.generationProfile).toEqual(
      collection.generationProfile,
    );
    expect(await call<CourseView>('course:clear')).toMatchObject({ run: { phase: 'idle' } });
  });

  it('reads the page on show as it stands: asks for the site first, and opens nothing', async () => {
    const test = setup([questionsAnswer(), styleAnswer()]);
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Memory' });
    test.vault.key = KEY;
    test.capture.url = `${COURSE}/quiz-1`;
    test.capture.pages = { [`${COURSE}/quiz-1`]: { text: QUIZ_TEXT } };
    const input = {
      collectionId: collection.id,
      kind: 'questions',
      cardsPerLesson: 5,
      checkQuality: false,
      focus: '',
    };

    // Nothing of the site is read before the user has confirmed it (F23).
    expect(await dispatch('course:readPage', input)).toMatchObject({
      ok: true,
      value: { ok: false, reason: 'consent-needed', domain: 'learn.example.com' },
    });
    expect(test.fake.requests).toHaveLength(0);
    await dispatch('capture:confirmConsent', { domain: 'learn.example.com' });

    expect(await dispatch('course:readPage', input)).toMatchObject({
      ok: true,
      value: { ok: true },
    });
    await vi.waitFor(() => {
      expect(test.course.views.at(-1)?.run.phase).toBe('finished');
    });
    const view = test.course.views.at(-1);
    // The page is the one the browser shows, under the name the browser gives it.
    expect(view?.run.items).toMatchObject([
      { url: `${COURSE}/quiz-1`, title: 'Lesson 1', kind: 'questions', status: 'done' },
    ]);
    expect(view?.run.summary).toMatchObject({ questionsFound: 2, profileChanged: true });
    // No page was opened, and there was no pause to wait for.
    expect(test.capture.opened).toEqual([]);
    expect(test.capture.loaded).toEqual([]);
    expect(test.course.waits).toEqual([]);

    // The window cannot name a page: the input has no address.
    expect(
      await dispatch('course:readPage', { ...input, url: `${COURSE}/lesson-1` }),
    ).toMatchObject({ ok: false });
    test.capture.url = null;
    await dispatch('course:clear', null);
    expect(await dispatch('course:readPage', input)).toMatchObject({
      ok: true,
      value: { ok: false, reason: 'failed', message: 'Open a web page first.' },
    });
  });

  it('opens only pages of the outline it read, and none before reading one', async () => {
    const test = setup([lessonAnswer()]);
    const { call, ended, pages, start } = ready(test);
    expect(await start(pages('lesson-1'))).toEqual({
      ok: false,
      message: 'Read the pages of the course again before starting.',
    });
    await call('course:outline');
    expect(
      await start([
        { url: 'https://learn.example.com/account/delete', kind: 'lesson' },
        { url: 'https://evil.example.net/', kind: 'lesson' },
      ]),
    ).toEqual({ ok: false, message: 'Tick at least one page of the course.' });
    expect(test.capture.opened).toEqual([]);

    await start([...pages('lesson-1'), { url: 'https://evil.example.net/', kind: 'lesson' }]);
    await ended();
    expect(test.capture.opened).toEqual([`${COURSE}/lesson-1`]);
  });

  it('stops when a page ends on another site, and when the browser leaves the screen', async () => {
    const test = setup();
    const { call, ended, pages, start } = ready(test);
    await call('course:outline');
    await start(pages('members', 'lesson-1'));
    const locked = await ended();
    expect(locked.run.phase).toBe('stopped');
    expect(locked.run.message).toContain('"Members only" ended on another site');
    expect(test.fake.requests).toHaveLength(0);

    // The outline was read on the course page; the browser is somewhere else now.
    test.capture.onShow = false;
    await call('course:clear');
    test.course.views.length = 0;
    await start(pages('lesson-1'));
    expect((await ended()).run).toMatchObject({
      phase: 'stopped',
      message: 'The browser left the screen.',
    });
  });

  it('stops a run on request and refuses a second one meanwhile', async () => {
    const test = setup();
    const { call, ended, pages, start } = ready(test);
    await call('course:outline');
    // The pause after the first page lasts until the test lets go.
    let release: () => void = () => undefined;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    test.course.hold = waiting;
    await start(pages('lesson-1', 'quiz-1'));
    expect(await start(pages('lesson-1'))).toEqual({
      ok: false,
      message: 'A course run is already going.',
    });
    expect(await call<CourseView>('course:stop')).toMatchObject({ run: { phase: 'stopped' } });
    release();
    const view = await ended();
    expect(view.run).toMatchObject({ phase: 'stopped', message: 'The run was stopped.' });
    expect(test.capture.opened).toEqual([`${COURSE}/lesson-1`]);
    expect(test.fake.requests).toHaveLength(0);
  });

  it('refuses a call that does not match the contract', async () => {
    const test = setup();
    const { dispatch, collection } = ready(test);
    const input = {
      collectionId: collection.id,
      pages: [],
      cardsPerLesson: 5,
      checkQuality: false,
    };
    for (const bad of [
      { ...input, cardsPerLesson: 50 },
      { ...input, pages: [{ url: `${COURSE}/lesson-1`, kind: 'video' }] },
      { ...input, courseUrl: 'https://evil.example.net/' },
    ]) {
      expect(await dispatch('course:start', bad)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
  });
});

describe('registerIpc', () => {
  function register(trusted: (event: string) => boolean) {
    const listeners = new Map<string, (event: string, input: unknown) => unknown>();
    const registrar: IpcRegistrar<string> = {
      handle: (channel, listener) => listeners.set(channel, listener),
    };
    const calls: unknown[] = [];
    registerIpc(
      registrar,
      (channel, input) => {
        calls.push([channel, input]);
        return Promise.resolve({ ok: true, value: 'done' });
      },
      trusted,
    );
    return { listeners, calls };
  }

  it('registers the channels of the contract and no other', () => {
    const { listeners } = register(() => true);
    expect([...listeners.keys()].sort()).toEqual([...IPC_CHANNELS].sort());
  });

  it('runs a call from the app window and refuses one from anywhere else', async () => {
    const { listeners, calls } = register((event) => event === 'app window');
    const listener = listeners.get('apiKey:save');
    if (!listener) throw new Error('listener expected');

    expect(await listener('capture browser', { key: KEY })).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(calls).toEqual([]);
    expect(await listener('app window', { key: KEY })).toEqual({ ok: true, value: 'done' });
    expect(calls).toEqual([['apiKey:save', { key: KEY }]]);
  });
});

describe('collection and card calls', () => {
  const LESSON = 'https://www.example.com/course/lesson-4';

  function content(question: string, url: string | null = LESSON, tags = ['caching']) {
    return {
      question,
      options: [
        { id: 'a', text: 'Tools' },
        { id: 'b', text: 'System prompt' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Tools are rendered first.',
      source: { url, section: 'Caching', excerpt: 'Tools first.' },
      tags,
    };
  }

  /** A collection with three cards from two sources, and calls that must succeed. */
  function collected() {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Caching' });
    const cards = createCards(test.context, collection.id, [
      content('Which part of a request is rendered first?'),
      content('What does a breakpoint mark?', LESSON, ['pricing']),
      content('What did the pasted note say?', null),
    ]);
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    const list = (filter: Partial<CardListInput> = {}) =>
      call<CollectionCardsView>('cards:list', {
        collectionId: collection.id,
        query: '',
        state: null,
        sourceKey: null,
        sourceChanged: false,
        ...filter,
      });
    return { ...test, dispatch, call, list, collection, cards };
  }

  it('lists the cards of a collection with their schedule, and filters them', async () => {
    const { list, dispatch } = collected();
    const all = await list();
    expect(all).toMatchObject({ cardCount: 3, dueTodayCount: 3 });
    expect(all.cards.map((entry) => [entry.state, entry.nextReview])).toEqual([
      ['New', 'Today'],
      ['New', 'Today'],
      ['New', 'Today'],
    ]);
    expect(all.sources).toEqual([
      { key: LESSON, label: 'example.com/course/lesson-4', cardCount: 2 },
      { key: '', label: 'Pasted text', cardCount: 1 },
    ]);

    const found = await list({ query: 'PRICING' });
    expect(found.cards.map((entry) => entry.card.question)).toEqual([
      'What does a breakpoint mark?',
    ]);
    // The counts in the header are of the collection, not of the search.
    expect(found).toMatchObject({ cardCount: 3, dueTodayCount: 3 });
    expect((await list({ sourceKey: '' })).cards).toHaveLength(1);
    expect((await list({ state: 'Review' })).cards).toEqual([]);

    expect(
      await dispatch('cards:list', {
        collectionId: 'col_missing',
        query: '',
        state: null,
        sourceKey: null,
        sourceChanged: false,
      }),
    ).toMatchObject({ ok: false, code: 'not-found' });
  });

  it('renames a collection under the rules of core', async () => {
    const { call, dispatch, collection, context } = collected();
    expect(
      await call('collections:rename', { id: collection.id, name: 'Prompt caching' }),
    ).toMatchObject({ id: collection.id, name: 'Prompt caching' });
    expect(await dispatch('collections:rename', { id: collection.id, name: '   ' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(await dispatch('collections:rename', { id: 'col_missing', name: 'X' })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
    expect(getCollection(context, collection.id)?.name).toBe('Prompt caching');
  });

  it('saves a generation profile, and says which rule a profile breaks', async () => {
    const { call, collection, context } = collected();
    const profile = {
      ...collection.generationProfile,
      styleInstructions: 'Scenario questions, one paragraph of context.',
      referenceQuestions: ['A team caches a 5,000-token system prompt. What is billed?'],
      questionLanguage: 'pt-BR',
      difficulty: 'hard' as const,
      defaultOptionsPerCard: 5,
    };
    const saved = await call<ProfileSaveResult>('collections:updateProfile', {
      id: collection.id,
      profile,
    });
    expect(saved).toMatchObject({ ok: true, collection: { id: collection.id, profile } });
    expect(getCollection(context, collection.id)?.generationProfile).toEqual(profile);

    const refused = await call<ProfileSaveResult>('collections:updateProfile', {
      id: collection.id,
      profile: { ...profile, defaultOptionsPerCard: 9, questionLanguage: 'not a language' },
    });
    expect(refused.ok).toBe(false);
    if (refused.ok) throw new Error('expected issues');
    expect(refused.issues.join('\n')).toMatch(/defaultOptionsPerCard/);
    expect(refused.issues.join('\n')).toMatch(/questionLanguage/);
    expect(getCollection(context, collection.id)?.generationProfile).toEqual(profile);
  });

  it('edits a card under the rules of core, and never moves it to another page', async () => {
    const { call, cards, context } = collected();
    const card = cards[0];
    if (!card) throw new Error('expected a card');
    const edited = {
      question: 'Which part of a request comes first in the cache prefix?',
      options: [
        { id: 'a', text: 'Tools' },
        { id: 'b', text: 'System prompt' },
        { id: 'c', text: 'Messages' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Tools, then system, then messages.',
      source: { section: 'Prefix order', excerpt: 'Tools first.' },
      tags: ['caching', 'prefix'],
    };
    const saved = await call<CardEditResult>('cards:update', { cardId: card.id, content: edited });
    expect(saved).toMatchObject({
      ok: true,
      card: { question: edited.question, tags: ['caching', 'prefix'] },
    });
    expect(getCard(context, card.id)?.source).toEqual({
      url: LESSON,
      section: 'Prefix order',
      excerpt: 'Tools first.',
    });
    expect(getCard(context, card.id)?.options).toHaveLength(3);

    // The correct option must be one of the options, and there must be two at least.
    const refused = await call<CardEditResult>('cards:update', {
      cardId: card.id,
      content: { ...edited, options: [{ id: 'a', text: 'Tools' }], correctOptionIds: ['z'] },
    });
    expect(refused.ok).toBe(false);
    expect(getCard(context, card.id)?.options).toHaveLength(3);
  });

  it('takes no address for the source of a card', async () => {
    const { dispatch, cards, context } = collected();
    const card = cards[0];
    if (!card) throw new Error('expected a card');
    const source = { section: card.source.section, excerpt: card.source.excerpt };
    const content = {
      question: card.question,
      options: card.options,
      correctOptionIds: card.correctOptionIds,
      explanation: card.explanation,
      tags: card.tags,
    };
    for (const input of [
      {
        cardId: card.id,
        content: { ...content, source: { ...source, url: 'https://evil.example/' } },
      },
      { cardId: card.id, content: { ...content, source }, collectionId: 'col_other' },
      { cardId: card.id },
      { cardId: 7, content: { ...content, source } },
    ]) {
      expect(await dispatch('cards:update', input)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(getCard(context, card.id)?.source.url).toBe(LESSON);
  });

  it('deletes a card, which leaves the list and the review', async () => {
    const { call, list, dispatch, cards, context } = collected();
    const card = cards[0];
    if (!card) throw new Error('expected a card');
    expect(await call('review:start', { collectionId: null })).toMatchObject({ remaining: 3 });
    await call('cards:delete', { cardId: card.id });
    expect(getCard(context, card.id)).toBeNull();
    expect(await list()).toMatchObject({ cardCount: 2 });
    expect(await call('review:start', { collectionId: null })).toMatchObject({ remaining: 2 });
    expect(await dispatch('cards:delete', { cardId: card.id })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
  });

  it('opens the stored page of a card and nothing else', async () => {
    const { call, dispatch, cards, opened } = collected();
    const [fromPage, , pasted] = cards;
    if (!fromPage || !pasted) throw new Error('expected cards');
    expect(await call('cards:openSource', { cardId: fromPage.id })).toEqual({ opened: true });
    expect(await call('cards:openSource', { cardId: pasted.id })).toEqual({ opened: false });
    expect(await call('cards:openSource', { cardId: 'card_missing' })).toEqual({ opened: false });
    expect(
      await dispatch('cards:openSource', { cardId: fromPage.id, url: 'https://evil.example/' }),
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(opened).toEqual([LESSON]);
  });

  it('writes a collection where the user chooses, with the reviews only when asked (F17)', async () => {
    const { call, dispatch, collection, userFiles, cards, context } = collected();
    await call('review:start', { collectionId: null });
    await call('review:reveal', null);
    await call('review:rate', { rating: 'Good' });
    // The session picks its own order, so count the logs of every card.
    expect(cards.flatMap((card) => listReviewLogs(context, card.id))).toHaveLength(1);

    expect(
      await call('collections:export', { id: collection.id, includeScheduling: false }),
    ).toEqual({
      saved: true,
      fileName: expect.stringMatching(/^caching-\d{4}-\d{2}-\d{2}\.json$/) as unknown,
      cardCount: 3,
      reviewCount: 0,
      mediaCount: 0,
      missingMedia: 0,
    });
    expect(
      await call('collections:export', { id: collection.id, includeScheduling: true }),
    ).toMatchObject({ saved: true, reviewCount: 1 });
    const [plain, scheduled] = userFiles.written;
    expect(plain?.name).toMatch(/^caching-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(plain?.text ?? '')).not.toHaveProperty('reviewLogs');
    expect(JSON.parse(scheduled?.text ?? '')).toMatchObject({
      includesScheduling: true,
      reviewLogs: [{ rating: 'Good', deviceId: DEVICE_ID }],
    });

    userFiles.cancelSave = true;
    expect(
      await call('collections:export', { id: collection.id, includeScheduling: false }),
    ).toEqual({ saved: false });
    expect(userFiles.written).toHaveLength(2);
    expect(
      await dispatch('collections:export', { id: 'col_missing', includeScheduling: false }),
    ).toMatchObject({ ok: false, code: 'not-found' });
    expect(
      await dispatch('collections:export', {
        id: collection.id,
        includeScheduling: false,
        path: '/tmp/x',
      }),
    ).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('imports a file the user picks as a new collection, or says what is wrong with it', async () => {
    const { call, dispatch, collection, userFiles, context } = collected();
    await call('collections:export', { id: collection.id, includeScheduling: true });
    const text = userFiles.written[0]?.text ?? '';

    expect(await call('collections:import', null)).toEqual({ status: 'cancelled' });

    userFiles.toOpen = text;
    const imported = await call<{ status: string; collectionId: string }>(
      'collections:import',
      null,
    );
    expect(imported).toMatchObject({
      status: 'imported',
      name: 'Caching (imported)',
      cardCount: 3,
    });
    expect(getCollection(context, imported.collectionId)?.name).toBe('Caching (imported)');

    const broken = JSON.parse(text) as { cards: { question: string }[] };
    const second = broken.cards[1];
    if (!second) throw new Error('expected a card');
    second.question = '   ';
    userFiles.toOpen = JSON.stringify(broken);
    expect(await call('collections:import', null)).toEqual({
      status: 'refused',
      issues: [expect.stringMatching(/^Card 2 \(cards\[1\]\.question\)/) as unknown],
    });

    userFiles.tooLarge = true;
    expect(await call('collections:import', null)).toEqual({
      status: 'refused',
      issues: ['File: is larger than 20 MB.'],
    });
    expect(await dispatch('collections:import', { path: '/etc/passwd' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(
      (await call<{ collections: unknown[] }>('workspace:summary', null)).collections,
    ).toHaveLength(2);
  });

  // Starts as an MP3 file does; nothing plays it.
  const clip = (seed: number) =>
    Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0, 0, seed, 1, 2, 3, 4, 5, 6, 7]);
  const YOUTUBE = 'https://youtu.be/dQw4w9WgXcQ';

  it('puts a file or a link on a card, and takes it away (ADR 030)', async () => {
    const { call, dispatch, cards, userFiles, mediaStore, context } = collected();
    const [card] = cards;
    if (!card) throw new Error('expected a card');
    type Saved = { status: string; card: { media: { question: unknown; explanation: unknown } } };

    expect(await call('cards:attachMedia', { cardId: card.id, side: 'question' })).toEqual({
      status: 'cancelled',
    });

    userFiles.media = { name: 'word.mp3', bytes: clip(1) };
    const attached = await call<Saved>('cards:attachMedia', { cardId: card.id, side: 'question' });
    expect(attached).toMatchObject({
      status: 'saved',
      card: {
        media: {
          question: { kind: 'file', format: 'mp3', name: 'word.mp3', bytes: 20 },
          explanation: null,
        },
      },
    });
    expect(mediaStore.size()).toBe(1);

    const linked = await call<Saved>('cards:setMediaLink', {
      cardId: card.id,
      side: 'explanation',
      url: `  ${YOUTUBE} `,
    });
    expect(linked.card.media.explanation).toEqual({ kind: 'link', url: YOUTUBE });
    expect(getCard(context, card.id)?.media).toEqual(linked.card.media);

    const removed = await call<Saved>('cards:removeMedia', { cardId: card.id, side: 'question' });
    expect(removed.card.media).toEqual({
      question: null,
      explanation: linked.card.media.explanation,
    });

    // The renderer names a card and a side, never a file.
    expect(
      await dispatch('cards:attachMedia', {
        cardId: card.id,
        side: 'question',
        path: '/etc/passwd',
      }),
    ).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(await dispatch('cards:attachMedia', { cardId: card.id, side: 'front' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(
      await dispatch('cards:attachMedia', { cardId: 'card_missing', side: 'question' }),
    ).toMatchObject({ ok: false, code: 'not-found' });
  });

  it('refuses a file that is not media, one that is too large, and a link it cannot play', async () => {
    const { call, cards, userFiles, mediaStore, context } = collected();
    const [card] = cards;
    if (!card) throw new Error('expected a card');

    userFiles.media = { name: 'page.mp3', bytes: new TextEncoder().encode('<html></html>') };
    expect(await call('cards:attachMedia', { cardId: card.id, side: 'question' })).toEqual({
      status: 'refused',
      message: expect.stringContaining('.mp3') as unknown,
    });
    userFiles.media = { name: 'film.mp3', bytes: clip(1) };
    userFiles.tooLarge = true;
    expect(await call('cards:attachMedia', { cardId: card.id, side: 'question' })).toEqual({
      status: 'refused',
      message: expect.stringContaining('50 MB') as unknown,
    });
    expect(
      await call('cards:setMediaLink', {
        cardId: card.id,
        side: 'question',
        url: 'https://example.com/lesson',
      }),
    ).toEqual({ status: 'refused', message: expect.stringContaining('YouTube') as unknown });
    expect(
      await call('cards:setMediaLink', { cardId: 'card_missing', side: 'question', url: YOUTUBE }),
    ).toMatchObject({ status: 'refused' });
    expect(mediaStore.size()).toBe(0);
    expect(getCard(context, card.id)?.media).toEqual({ question: null, explanation: null });
  });

  it('plays a link in the player window, and only an address a card could hold', async () => {
    const { call, player, opened } = collected();
    expect(await call('media:play', { url: `${YOUTUBE}?t=30` })).toEqual({ opened: true });
    expect(await call('media:play', { url: 'https://cdn.example/a.mp3' })).toEqual({
      opened: true,
    });
    expect(player.played).toEqual([
      {
        kind: 'youtube',
        url: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1&start=30',
      },
      { kind: 'remote', url: 'https://cdn.example/a.mp3' },
    ]);
    for (const url of ['https://example.com/', 'file:///etc/passwd', 'http://cdn.example/a.mp3']) {
      expect(await call('media:play', { url })).toEqual({ opened: false });
      expect(await call('media:openInBrowser', { url })).toEqual({ opened: false });
    }
    expect(player.played).toHaveLength(2);

    expect(await call('media:openInBrowser', { url: YOUTUBE })).toEqual({ opened: true });
    expect(opened).toEqual([YOUTUBE]);
    await call('media:stop', null);
    expect(player.closed).toBe(1);
  });

  it('exports cards with media as a package and imports it on another computer', async () => {
    const { call, cards, collection, userFiles } = collected();
    const [first, second] = cards;
    if (!first || !second) throw new Error('expected cards');
    userFiles.media = { name: 'word.mp3', bytes: clip(1) };
    await call('cards:attachMedia', { cardId: first.id, side: 'question' });
    await call('cards:attachMedia', { cardId: second.id, side: 'explanation' });
    await call('cards:setMediaLink', { cardId: second.id, side: 'question', url: YOUTUBE });

    expect(
      await call('collections:export', { id: collection.id, includeScheduling: false }),
    ).toEqual({
      saved: true,
      fileName: expect.stringMatching(/^caching-\d{4}-\d{2}-\d{2}\.zip$/) as unknown,
      cardCount: 3,
      reviewCount: 0,
      mediaCount: 1,
      missingMedia: 0,
    });
    expect(userFiles.written).toEqual([]);
    const [written] = userFiles.packages;
    if (!written) throw new Error('no package was written');

    userFiles.cancelSave = true;
    expect(
      await call('collections:export', { id: collection.id, includeScheduling: false }),
    ).toEqual({ saved: false });
    database?.close();

    // Another computer: an empty database and an empty media directory.
    const other = collected();
    other.userFiles.toOpen = written.bytes;
    const imported = await other.call<{ status: string; collectionId: string }>(
      'collections:import',
      null,
    );
    expect(imported).toMatchObject({
      status: 'imported',
      name: 'Caching (imported)',
      cardCount: 3,
      mediaCount: 1,
      missingMedia: 0,
    });
    expect(other.userFiles.closed).toBe(1);
    expect(other.mediaStore.size()).toBe(1);
    const media = listCards(other.context, imported.collectionId).map((card) => card.media);
    expect(media[0]).toMatchObject({ question: { kind: 'file', name: 'word.mp3' } });
    expect(media[1]).toMatchObject({
      question: { kind: 'link', url: YOUTUBE },
      explanation: { kind: 'file', name: 'word.mp3' },
    });
    expect(media[2]).toEqual({ question: null, explanation: null });

    // The file is closed again when the import fails, too.
    other.userFiles.toOpen = new TextEncoder().encode('PK not a package');
    expect(await other.call('collections:import', null)).toMatchObject({ status: 'refused' });
    expect(other.userFiles.closed).toBe(2);
  });

  it('deletes a collection with its cards, and the drafts that were waiting for it', async () => {
    const { call, collection, context, files, handlers } = collected();
    const other = createCollection(context, { name: 'Other' });
    const dispatch = createIpcDispatcher(handlers);
    const waiting = async (collectionId: string) => {
      const pasted = await dispatch('capture:paste', { text: LESSON_TEXT });
      if (!pasted.ok) throw new Error(pasted.message);
      const capture = saveCapture(context, {
        collectionId,
        capture: (pasted.value as { capture: CapturedPage }).capture,
      });
      addDrafts(context, capture.id, [
        {
          question: 'Draft?',
          options: [
            { id: 'a', text: 'Yes' },
            { id: 'b', text: 'No' },
          ],
          correctOptionIds: ['a'],
          explanation: 'Because.',
          source: { section: '', excerpt: 'The mitochondrion is the powerhouse of the cell.' },
          tags: [],
        },
      ]);
      files.saved.set(capture.id, { images: [], screenshots: [] });
      return capture.id;
    };
    const mine = await waiting(collection.id);
    const theirs = await waiting(other.id);

    await call('collections:delete', { id: collection.id });
    expect(getCollection(context, collection.id)).toBeNull();
    expect(listCapturesWithDrafts(context).map((capture) => capture.id)).toEqual([theirs]);
    expect([...files.saved.keys()]).toEqual([theirs]);
    expect(getCapture(context, mine)).toBeNull();
    expect(await call('workspace:summary', null)).toMatchObject({
      collections: [{ name: 'Other' }],
      reviewCount: 0,
      draftCount: 1,
    });
    expect(await dispatch('collections:delete', { id: collection.id })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
  });
});

describe('review calls', () => {
  function content(question: string, url: string | null = 'https://course.example/lesson-2') {
    return {
      question,
      options: [
        { id: 'a', text: 'Tools' },
        { id: 'b', text: 'System prompt' },
        { id: 'c', text: 'Messages' },
        { id: 'd', text: 'Images' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Tools are rendered first, then the system prompt, then the messages.',
      source: { url, section: 'Caching', excerpt: 'Tools first.' },
      tags: ['caching'],
    };
  }

  /** Two collections with cards that are due, and a way to make calls that must succeed. */
  function reviewing(url: string | null = 'https://course.example/lesson-2') {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const first = createCollection(test.context, { name: 'Caching' });
    const second = createCollection(test.context, { name: 'Tools' });
    const cards = createCards(test.context, first.id, [content('First?', url), content('Second?')]);
    createCards(test.context, second.id, [content('Third?')]);
    const call = async (channel: string, input: unknown): Promise<ReviewState> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(answered.message);
      return answered.value as ReviewState;
    };
    return { ...test, dispatch, call, first, second, cards };
  }

  it('shows a due card without its answer, and the answer only after one is given', async () => {
    const { call } = reviewing();
    const question = await call('review:start', { collectionId: null });
    expect(question).toMatchObject({ phase: 'question', remaining: 3, reviewed: 0 });
    expect(question.card?.options.map((option) => option.id).sort()).toEqual(['a', 'b', 'c', 'd']);
    // Nothing in what crosses the bridge says which option is right.
    expect(question.card?.options.every((option) => option.mark === 'none')).toBe(true);
    expect(question).toMatchObject({ explanation: null, source: null, ratings: [] });
    expect(JSON.stringify(question)).not.toContain('correctOptionIds');

    const answered = await call('review:answer', { optionId: 'c' });
    expect(answered).toMatchObject({
      phase: 'answered',
      selectedOptionIds: ['c'],
      wasCorrect: false,
    });
    expect(
      Object.fromEntries(answered.card?.options.map((option) => [option.id, option.mark]) ?? []),
    ).toEqual({ a: 'correct', b: 'none', c: 'wrong', d: 'none' });
    expect(answered.explanation).toContain('Tools are rendered first');
    expect(answered.ratings.map((choice) => choice.rating)).toEqual([
      'Again',
      'Hard',
      'Good',
      'Easy',
    ]);
    // The order on screen does not change with the answer.
    expect(answered.card?.options.map((option) => option.id)).toEqual(
      question.card?.options.map((option) => option.id),
    );
  });

  it('checks a question with two answers once two options are selected (F22)', async () => {
    const { call, context, cards } = reviewing();
    const card = cards[0];
    if (!card) throw new Error('no card');
    updateCard(context, card.id, { ...content('First?'), correctOptionIds: ['a', 'b'] });
    const question = await call('review:start', { collectionId: null });
    expect(question.card).toMatchObject({ question: 'First?', answerCount: 2 });
    await call('review:answer', { optionId: 'a' });
    expect(await call('review:check', null)).toMatchObject({ phase: 'question' });
    await call('review:answer', { optionId: 'b' });
    expect(await call('review:check', null)).toMatchObject({
      phase: 'answered',
      selectedOptionIds: ['a', 'b'],
      wasCorrect: true,
    });
  });

  it('records a rating with the id of this device and moves on to the next card', async () => {
    const { call, context } = reviewing();
    const question = await call('review:start', { collectionId: null });
    const cardId = question.card?.id ?? '';
    // A rating before the answer is not a review.
    expect(await call('review:rate', { rating: 'Good' })).toMatchObject({ phase: 'question' });
    expect(listReviewLogs(context, cardId)).toEqual([]);

    await call('review:reveal', null);
    // "Easy" sends a new card days ahead, so it leaves today's queue.
    const next = await call('review:rate', { rating: 'Easy' });
    expect(next).toMatchObject({ phase: 'question', reviewed: 1, remaining: 2 });
    expect(next.card?.id).not.toBe(cardId);
    expect(listReviewLogs(context, cardId)).toMatchObject([
      { cardId, rating: 'Easy', deviceId: DEVICE_ID },
    ]);
  });

  it('reviews one collection when asked, and says when nothing is due', async () => {
    const { call, second } = reviewing();
    const only = await call('review:start', { collectionId: second.id });
    expect(only).toMatchObject({ phase: 'question', remaining: 1 });
    expect(only.card).toMatchObject({ question: 'Third?', collectionId: second.id });
    await call('review:reveal', null);
    expect(await call('review:rate', { rating: 'Easy' })).toMatchObject({
      phase: 'done',
      card: null,
      reviewed: 1,
    });
    expect(await call('review:start', { collectionId: 'col_missing' })).toMatchObject({
      phase: 'done',
    });
  });

  it('opens the stored source of the card on show, once it was answered, and nothing else', async () => {
    const { call, dispatch, opened, first } = reviewing('https://course.example/lesson-1#caching');
    const open = async () => {
      const answered = await dispatch('review:openSource', null);
      if (!answered.ok) throw new Error(answered.message);
      return answered.value;
    };
    // No review yet, then a question that was not answered: nothing to open.
    expect(await open()).toEqual({ opened: false });
    const question = await call('review:start', { collectionId: first.id });
    expect(await open()).toEqual({ opened: false });
    expect(opened).toEqual([]);

    await call('review:reveal', null);
    expect(await open()).toEqual({ opened: true });
    expect(opened).toEqual([
      question.card?.question === 'First?'
        ? 'https://course.example/lesson-1#caching'
        : 'https://course.example/lesson-2',
    ]);
    // The call takes no address: the interface cannot name another page.
    expect(await dispatch('review:openSource', { url: 'https://evil.example/' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(opened).toHaveLength(1);
  });

  it('does not open anything for a card that came from pasted text', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Notes' });
    createCards(test.context, collection.id, [content('Pasted?', null)]);
    await dispatch('review:start', { collectionId: null });
    await dispatch('review:reveal', null);
    expect(await dispatch('review:openSource', null)).toEqual({
      ok: true,
      value: { opened: false },
    });
    expect(test.opened).toEqual([]);
  });

  it('refuses malformed review input', async () => {
    const { dispatch } = reviewing();
    for (const [channel, input] of [
      ['review:start', {}],
      ['review:start', { collectionId: 5 }],
      ['review:answer', { optionId: 'x'.repeat(9) }],
      ['review:rate', { rating: 'Perfect' }],
      ['review:rate', { rating: 'Good', cardId: 'card_1' }],
      ['review:reveal', {}],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
});

describe('exam calls', () => {
  function question(text: string) {
    return {
      question: text,
      options: [
        { id: 'a', text: 'Tools' },
        { id: 'b', text: 'System prompt' },
        { id: 'c', text: 'Messages' },
        { id: 'd', text: 'Images' },
      ],
      correctOptionIds: ['a'],
      explanation: 'Tools are rendered first.',
      source: { url: null, section: 'Caching', excerpt: 'Tools first.' },
      tags: ['caching'],
    };
  }

  function examining() {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const collection = createCollection(test.context, { name: 'Caching' });
    const empty = createCollection(test.context, { name: 'Empty' });
    const cards = createCards(test.context, collection.id, [
      question('First?'),
      question('Second?'),
    ]);
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    const settings = (collectionIds: string[]) => ({
      collectionIds,
      questionCount: 5,
      timeLimitMinutes: 10,
      passPercent: 50,
    });
    return { ...test, dispatch, call, collection, empty, cards, settings };
  }

  it('offers the collections, and starts nothing when they have no cards', async () => {
    const { call, collection, empty, settings } = examining();
    const before = await call<ExamSetupView>('exam:setup', null);
    expect(before).toMatchObject({ history: [], current: null });
    expect(before.collections.find((entry) => entry.id === collection.id)).toMatchObject({
      name: 'Caching',
      cards: 2,
    });
    expect(await call('exam:start', settings([empty.id]))).toBeNull();
    // With no simulation, an action answers nothing instead of failing.
    expect(await call('exam:act', { type: 'next' })).toBeNull();
  });

  it('keeps the answers in the main process until the simulation ends', async () => {
    const { call, context, collection, cards, settings } = examining();
    const started = await call<ExamState>('exam:start', settings([collection.id]));
    // Asked for five, the collection has two.
    expect(started).toMatchObject({ phase: 'running', index: 0, answered: 0, result: null });
    expect(started.questions).toHaveLength(2);
    expect(JSON.stringify(started)).not.toContain('correctOptionIds');
    expect(JSON.stringify(started)).not.toContain('Tools are rendered first.');
    // A reload finds the simulation still running.
    expect((await call<ExamSetupView>('exam:setup', null)).current?.phase).toBe('running');

    const chosen = await call<ExamState>('exam:act', { type: 'select', optionId: 'a' });
    expect(chosen).toMatchObject({ phase: 'running', answered: 1 });
    await call('exam:act', { type: 'flag' });
    expect(await call('exam:act', { type: 'next' })).toMatchObject({ index: 1 });
    expect(await call('exam:act', { type: 'overview', open: true })).toMatchObject({
      overview: true,
    });
    expect(await call('exam:act', { type: 'goTo', index: 0 })).toMatchObject({
      index: 0,
      overview: false,
    });

    const finished = await call<ExamState>('exam:act', { type: 'finish' });
    expect(finished.phase).toBe('finished');
    expect(finished.result).toMatchObject({ total: 2, correct: 1, passed: true });
    // A simulation is practice: it leaves the schedule alone and records one study session.
    expect(cards.flatMap((card) => listReviewLogs(context, card.id))).toEqual([]);
    const after = await call<ExamSetupView>('exam:setup', null);
    expect(after.history).toHaveLength(1);
    expect(after.history[0]).toMatchObject({ total: 2, correct: 1 });

    expect(await call('exam:close', null)).toBeNull();
    expect((await call<ExamSetupView>('exam:setup', null)).current).toBeNull();
  });

  it('refuses malformed exam input', async () => {
    const { dispatch, collection, settings } = examining();
    const valid = settings([collection.id]);
    for (const [channel, input] of [
      ['exam:setup', {}],
      ['exam:start', {}],
      ['exam:start', { ...valid, collectionIds: [] }],
      ['exam:start', { ...valid, questionCount: 0 }],
      ['exam:start', { ...valid, questionCount: 201 }],
      ['exam:start', { ...valid, timeLimitMinutes: 0 }],
      ['exam:start', { ...valid, passPercent: 101 }],
      ['exam:start', { ...valid, shuffle: false }],
      ['exam:act', { type: 'reveal' }],
      ['exam:act', { type: 'select', optionId: 'x'.repeat(9) }],
      ['exam:act', { type: 'goTo', index: -1 }],
      ['exam:act', { type: 'overview' }],
      ['exam:close', {}],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
});

describe('pomodoro calls', () => {
  it('runs the timer of the main process and keeps new lengths', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async (channel: string, input: unknown): Promise<PomodoroState> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as PomodoroState;
    };
    expect(await call('pomodoro:state', null)).toMatchObject({
      phase: 'focus',
      status: 'idle',
      remainingSeconds: 25 * 60,
    });
    expect(await call('pomodoro:act', { type: 'start' })).toMatchObject({ status: 'running' });
    expect(await call('pomodoro:act', { type: 'pause' })).toMatchObject({ status: 'paused' });
    expect(await call('pomodoro:act', { type: 'reset' })).toMatchObject({ status: 'idle' });
    expect(await call('pomodoro:act', { type: 'skip' })).toMatchObject({ phase: 'shortBreak' });
    expect(
      await call('pomodoro:saveSettings', {
        focusMinutes: 50,
        shortBreakMinutes: 10,
        longBreakMinutes: 30,
        roundsBeforeLongBreak: 3,
      }),
    ).toMatchObject({ phase: 'shortBreak', remainingSeconds: 10 * 60 });
    // Nothing ran to its end, so nothing was recorded.
    expect(listStudyLogs(test.context, 'pomodoro')).toEqual([]);

    for (const [channel, input] of [
      ['pomodoro:state', {}],
      ['pomodoro:act', { type: 'finish' }],
      ['pomodoro:act', { type: 'start', minutes: 5 }],
      ['pomodoro:saveSettings', { focusMinutes: 25 }],
      [
        'pomodoro:saveSettings',
        { focusMinutes: 0, shortBreakMinutes: 5, longBreakMinutes: 15, roundsBeforeLongBreak: 4 },
      ],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
});

describe('sticky note calls', () => {
  it('creates, changes, moves and removes notes, answering with the board', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    expect(await call('notes:list', null)).toEqual([]);
    const first = await call<{ id: string; notes: StickyNote[] }>('notes:create', {
      color: 'yellow',
    });
    const second = await call<{ id: string; notes: StickyNote[] }>('notes:create', {
      color: 'blue',
    });
    expect(second.notes.map((note) => note.id)).toEqual([second.id, first.id]);

    const texted = await call<StickyNote[]>('notes:update', { id: first.id, text: 'Chapter 3' });
    expect(texted[1]).toMatchObject({ text: 'Chapter 3', color: 'yellow' });
    const moved = await call<StickyNote[]>('notes:move', { id: first.id, toIndex: 0 });
    expect(moved.map((note) => note.id)).toEqual([first.id, second.id]);
    const left = await call<StickyNote[]>('notes:delete', { id: second.id });
    expect(left.map((note) => note.id)).toEqual([first.id]);

    expect(await dispatch('notes:update', { id: second.id, text: 'late' })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
    for (const [channel, input] of [
      ['notes:create', {}],
      ['notes:create', { color: 'red' }],
      ['notes:update', { id: first.id, text: 'x'.repeat(2001) }],
      ['notes:update', { id: '', text: 'x' }],
      ['notes:move', { id: first.id, toIndex: -1 }],
      ['notes:delete', {}],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
});

describe('calendar calls', () => {
  it('saves an entry from the form and shows it on its day', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    const form = {
      title: 'Mock exam',
      date: '2031-03-10',
      time: '09:00',
      duration: '90',
      kind: 'exam',
      notes: '',
      collectionId: null,
    };
    const bad = await call<{ ok: boolean; errors?: Record<string, string> }>('calendar:saveEvent', {
      id: null,
      form: { ...form, title: ' ', time: '9h' },
    });
    expect(bad).toEqual({
      ok: false,
      errors: { title: 'Give the entry a title.', time: 'Use a time such as 09:30.' },
    });

    const saved = await call<{ ok: true; event: { id: string } }>('calendar:saveEvent', {
      id: null,
      form,
    });
    expect(saved).toMatchObject({ ok: true, event: { title: 'Mock exam', durationMinutes: 90 } });
    await call('calendar:saveEvent', { id: saved.event.id, form: { ...form, title: 'Final' } });

    const month = await call<CalendarMonth>('calendar:month', { year: 2031, month: 3 });
    const day = month.weeks.flat().find((entry) => entry.date === '2031-03-10');
    expect(day?.events.map((event) => event.title)).toEqual(['Final']);
    // With no month given, the one that contains today.
    const now = new Date();
    expect(await call<CalendarMonth>('calendar:month', null)).toMatchObject({
      year: now.getFullYear(),
      month: now.getMonth() + 1,
    });

    expect(await call('calendar:deleteEvent', { id: saved.event.id })).toBeNull();
    expect(await dispatch('calendar:saveEvent', { id: saved.event.id, form })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
    for (const [channel, input] of [
      ['calendar:month', { year: 2031, month: 13 }],
      ['calendar:month', { year: 2031 }],
      ['calendar:saveEvent', { id: null, form: { ...form, kind: 'party' } }],
      ['calendar:saveEvent', { form }],
      ['calendar:deleteEvent', {}],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
});

describe('board calls', () => {
  it('gathers the day: the agenda, the page changed last and what waits', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    const empty = await call<BoardToday>('board:today', null);
    expect(empty).toMatchObject({
      day: { due: 0, reviews: 0, focusMinutes: 0, events: [] },
      upcoming: [],
      streakDays: 0,
      draftCount: 0,
      lastExam: null,
      lastPage: null,
    });

    const form = {
      title: 'Study block',
      date: empty.day.date,
      time: '',
      duration: '',
      kind: 'study',
      notes: '',
      collectionId: null,
    };
    await call('calendar:saveEvent', { id: null, form });
    await call('calendar:saveEvent', {
      id: null,
      form: { ...form, title: 'Certification', date: '2199-01-01', kind: 'exam' },
    });
    const made = await call<{ page: NotebookPage }>('notebook:create', null);
    await call('notebook:save', { id: made.page.id, title: 'Subnets' });

    const today = await call<BoardToday>('board:today', null);
    expect(today.day.events.map((event) => event.title)).toEqual(['Study block']);
    expect(today.upcoming.map((event) => event.title)).toEqual(['Certification']);
    expect(today.lastPage).toMatchObject({ id: made.page.id, title: 'Subnets' });

    expect(await dispatch('board:today', {})).toMatchObject({ ok: false, code: 'invalid-input' });
  });
});

describe('notebook calls', () => {
  it('creates a page, saves its text and ink, and removes it', async () => {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async <Value>(channel: string, input: unknown): Promise<Value> => {
      const answered = await dispatch(channel, input);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    type Saved = { page: NotebookPage; pages: PageSummary[] };
    expect(await call('notebook:list', null)).toEqual([]);
    const made = await call<Saved>('notebook:create', null);
    expect(made.page).toMatchObject({ text: '', strokes: [] });
    expect(made.pages.map((page) => page.id)).toEqual([made.page.id]);

    const stroke = { tool: 'pen', color: 'blue', width: 6, points: [10, 10, 200, 40] };
    const saved = await call<Saved>('notebook:save', {
      id: made.page.id,
      title: '  Routing  ',
      text: 'Static routes first',
      strokes: [stroke],
    });
    expect(saved.page).toMatchObject({ title: 'Routing', strokes: [stroke] });
    expect(saved.pages).toMatchObject([
      { title: 'Routing', preview: 'Static routes first', hasInk: true },
    ]);
    expect(await call<NotebookPage>('notebook:get', { id: made.page.id })).toMatchObject({
      title: 'Routing',
      text: 'Static routes first',
    });

    expect(await call('notebook:delete', { id: made.page.id })).toEqual([]);
    expect(await call('notebook:get', { id: made.page.id })).toBeNull();
    expect(await dispatch('notebook:save', { id: made.page.id, text: 'late' })).toMatchObject({
      ok: false,
      code: 'not-found',
    });
    for (const [channel, input] of [
      ['notebook:create', {}],
      ['notebook:get', {}],
      ['notebook:save', { id: made.page.id, text: 'x'.repeat(50_001) }],
      ['notebook:save', { id: made.page.id, strokes: [{ ...stroke, tool: 'brush' }] }],
      ['notebook:save', { id: made.page.id, strokes: [{ ...stroke, points: [1, 2, 3] }] }],
      ['notebook:save', { id: made.page.id, strokes: [{ ...stroke, points: [1.5, 2] }] }],
      ['notebook:save', { id: made.page.id, color: 'red' }],
      ['notebook:delete', { id: '' }],
    ] as const) {
      expect(await dispatch(channel, input)).toMatchObject({ ok: false, code: 'invalid-input' });
    }
  });
});

describe('sync', () => {
  function syncing() {
    const test = setup();
    const dispatch = createIpcDispatcher(test.handlers);
    const call = async <Value>(channel: string): Promise<Value> => {
      const answered = await dispatch(channel, null);
      if (!answered.ok) throw new Error(`${answered.code}: ${answered.message}`);
      return answered.value as Value;
    };
    return { test, call };
  }

  it('starts with no folder and keeps it when the dialog is cancelled', async () => {
    const { call } = syncing();
    expect(await call('sync:status')).toMatchObject({ folder: null, lastSync: null });
    expect(await call('sync:chooseFolder')).toMatchObject({ folder: null });
  });

  it('syncs with the chosen folder, writes this device file, and stops', async () => {
    const { test, call } = syncing();
    createCollection(test.context, { name: 'Caching' });
    test.syncFolders.picked = '/drive/Jade';
    const chosen = await call<{ folder: string; lastSync: { ok: boolean; message: string } }>(
      'sync:chooseFolder',
    );
    expect(chosen.folder).toBe('/drive/Jade');
    expect(chosen.lastSync).toMatchObject({ ok: true, message: 'Sent 1 collection.' });
    expect([...(test.syncFolders.get('/drive/Jade')?.keys() ?? [])]).toEqual([
      `jade-sync-${DEVICE_ID}.json`,
    ]);
    const file = test.syncFolders.get('/drive/Jade')?.get(`jade-sync-${DEVICE_ID}.json`) ?? '';
    expect(file).not.toMatch(/sk-ant/);
    expect(await call('sync:now')).toMatchObject({
      lastSync: { message: 'Everything was already in sync.' },
    });
    expect(await call('sync:stop')).toMatchObject({ folder: null, lastSync: null });
  });
});

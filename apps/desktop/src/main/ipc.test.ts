import {
  captureFromText,
  ClaudeError,
  getDomainConsent,
  RecordNotFoundError,
  type ClaudeApi,
} from '@jade/core';
import { createFakeClaudeApi } from '@jade/core/testing/fake-claude';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { ViewBounds } from '../shared/capture';
import { EXTERNAL_LINKS, IPC_CHANNELS } from '../shared/ipc';
import type { CaptureBrowser, PageCaptureResult } from './capture/service';
import { openDatabase, type OpenDatabase } from './database';
import { createIpcDispatcher, createIpcHandlers, registerIpc, type IpcRegistrar } from './ipc';
import type { KeyStorage, KeyVault } from './key-vault';

const APP_INFO = { name: 'Jade Flashcards', version: '0.0.0', platform: 'linux' };
const KEY = 'sk-ant-api03-test-key-0123456789';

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

/** A capture of `url`, as the pipeline gives it: one image, with its bytes, and one screenshot. */
function pageCapture(url: string): PageCaptureResult {
  const text = captureFromText({
    text: 'The mitochondrion is the powerhouse of the cell.',
    capturedAt: '2026-12-18T10:00:00.000Z',
    kind: 'share',
    title: 'Lesson 1',
    url,
  });
  if (!text.ok) throw new Error(text.error);
  return {
    ok: true,
    capture: { ...text.capture, kind: 'page' },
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
    robotsTxt: 'User-agent: *\nDisallow: /private/\n' as string | null,
    shown: [] as ViewBounds[],
    hidden: 0,
    loaded: [] as string[],
    history: [] as string[],
    captures: [] as string[],
    textRequests: [] as string[],
  };
  const browser: CaptureBrowser = {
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
    }),
    currentUrl: () => state.url,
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
function setup(answers: Error[] = [], storage: KeyStorage = 'vault') {
  database = openDatabase(':memory:');
  const capture = fakeCaptureBrowser();
  const { vault, state } = memoryVault(storage);
  const fake = createFakeClaudeApi(answers);
  const keysUsed: string[] = [];
  const opened: string[] = [];
  const handlers = createIpcHandlers({
    context: database.context,
    appInfo: APP_INFO,
    keyVault: vault,
    createClaudeApi: (apiKey): ClaudeApi => {
      keysUsed.push(apiKey);
      return fake.api;
    },
    openExternal: (url) => {
      opened.push(url);
      return Promise.resolve();
    },
    captureBrowser: capture.browser,
  });
  return {
    handlers,
    vault: state,
    fake,
    keysUsed,
    opened,
    capture: capture.state,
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
      value: { hasKey: false, storage: 'vault', setupPostponed: false },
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
      value: { hasKey: false, storage: 'session', setupPostponed: true },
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
      'pendingId',
      'screenshots',
      'screenshotsComplete',
    ]);
    expect(typeof value['pendingId']).toBe('string');
    // The other pages of a confirmed site need no new question.
    capture.url = 'https://example.com/course/lesson-2';
    expect(await dispatch('capture:run', { screenshot: 'none' })).toMatchObject({
      value: { ok: true },
    });
    expect(await dispatch('capture:discard', { pendingId: value['pendingId'] as string })).toEqual({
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

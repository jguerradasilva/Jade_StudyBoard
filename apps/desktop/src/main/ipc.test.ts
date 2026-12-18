import { ClaudeError, RecordNotFoundError, type ClaudeApi } from '@jade/core';
import { createFakeClaudeApi } from '@jade/core/testing/fake-claude';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { EXTERNAL_LINKS, IPC_CHANNELS } from '../shared/ipc';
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

/** The handlers over an empty database, with a Claude API that gives `answers` to key checks. */
function setup(answers: Error[] = [], storage: KeyStorage = 'vault') {
  database = openDatabase(':memory:');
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
  });
  return { handlers, vault: state, fake, keysUsed, opened };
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

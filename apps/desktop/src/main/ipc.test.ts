import { RecordNotFoundError } from '@jade/core';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { IPC_CHANNELS } from '../shared/ipc';
import { openDatabase, type OpenDatabase } from './database';
import {
  createIpcDispatcher,
  createIpcHandlers,
  registerIpc,
  type IpcHandlers,
  type IpcRegistrar,
} from './ipc';

const APP_INFO = { name: 'Jade Flashcards', version: '0.0.0', platform: 'linux' };

let database: OpenDatabase | null = null;

afterEach(() => {
  database?.close();
  database = null;
});

function handlers(): IpcHandlers {
  database = openDatabase(':memory:');
  return createIpcHandlers({ context: database.context, appInfo: APP_INFO });
}

describe('IPC dispatcher', () => {
  it('answers the calls of the contract', () => {
    const dispatch = createIpcDispatcher(handlers());

    expect(dispatch('app:info', null)).toEqual({ ok: true, value: APP_INFO });
    expect(dispatch('workspace:summary', null)).toEqual({
      ok: true,
      value: { collections: [], reviewCount: 0, draftCount: 0 },
    });

    const created = dispatch('collections:create', { name: 'Claude Associate' });
    expect(created).toMatchObject({ ok: true, value: { name: 'Claude Associate' } });
    expect(dispatch('workspace:summary', null)).toMatchObject({
      ok: true,
      value: { collections: [{ name: 'Claude Associate', cardCount: 0 }] },
    });
  });

  it('refuses a channel that is not in the contract', () => {
    const dispatch = createIpcDispatcher(handlers());
    for (const channel of ['fs:readFile', 'toString', '__proto__', '', 7, null, undefined]) {
      expect(dispatch(channel, null), String(channel)).toMatchObject({
        ok: false,
        code: 'forbidden',
      });
    }
  });

  it('refuses input that does not match the contract, before the handler runs', () => {
    const dispatch = createIpcDispatcher(handlers());
    for (const input of [
      undefined,
      null,
      'Claude Associate',
      {},
      { name: 7 },
      { name: 'A', id: 'col_1' },
      { name: 'x'.repeat(5000) },
    ]) {
      expect(dispatch('collections:create', input)).toMatchObject({
        ok: false,
        code: 'invalid-input',
      });
    }
    expect(dispatch('workspace:summary', { dayEnd: 'never' })).toMatchObject({
      ok: false,
      code: 'invalid-input',
    });
    expect(dispatch('workspace:summary', null)).toMatchObject({
      value: { collections: [] },
    });
  });

  it('turns a broken rule of core into a message for the user', () => {
    const dispatch = createIpcDispatcher(handlers());
    expect(dispatch('collections:create', { name: '   ' })).toEqual({
      ok: false,
      code: 'invalid-input',
      message: 'Must not be blank.',
    });
  });

  it('reports a missing record and keeps the details of other errors to itself', () => {
    const seen: unknown[] = [];
    const base = handlers();
    const dispatch = createIpcDispatcher(
      {
        ...base,
        'app:info': {
          input: z.null(),
          run: () => {
            throw new RecordNotFoundError('collections', 'col_1');
          },
        },
        'workspace:summary': {
          input: z.null(),
          run: () => {
            throw new Error('SQLITE_ERROR: no such table at /home/someone/jade.db');
          },
        },
      },
      (channel, error) => seen.push([channel, error]),
    );

    expect(dispatch('app:info', null)).toMatchObject({ ok: false, code: 'not-found' });
    const failed = dispatch('workspace:summary', null);
    expect(failed).toEqual({
      ok: false,
      code: 'internal',
      message: 'Something went wrong. Please try again.',
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject(['workspace:summary', { message: /SQLITE_ERROR/ }]);
  });
});

describe('registerIpc', () => {
  function setup(trusted: (event: string) => boolean) {
    const listeners = new Map<string, (event: string, input: unknown) => unknown>();
    const registrar: IpcRegistrar<string> = {
      handle: (channel, listener) => listeners.set(channel, listener),
    };
    const calls: unknown[] = [];
    registerIpc(
      registrar,
      (channel, input) => {
        calls.push([channel, input]);
        return { ok: true, value: 'done' };
      },
      trusted,
    );
    return { listeners, calls };
  }

  it('registers the channels of the contract and no other', () => {
    const { listeners } = setup(() => true);
    expect([...listeners.keys()].sort()).toEqual([...IPC_CHANNELS].sort());
  });

  it('runs a call from the app window and refuses one from anywhere else', () => {
    const { listeners, calls } = setup((event) => event === 'app window');
    const listener = listeners.get('collections:create');
    if (!listener) throw new Error('listener expected');

    expect(listener('capture browser', { name: 'A' })).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(calls).toEqual([]);
    expect(listener('app window', { name: 'A' })).toEqual({ ok: true, value: 'done' });
    expect(calls).toEqual([['collections:create', { name: 'A' }]]);
  });
});

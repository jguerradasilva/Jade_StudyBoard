// The main-process side of the contract in src/shared/ipc.ts. Every call is checked twice before
// it runs: where it came from (`isTrustedSender`) and what it carries (a schema per channel).
// This file does not import Electron, so the checks are tested without launching the app.
import {
  createCollection,
  endOfLocalDay,
  getSetting,
  getWorkspaceSummary,
  LIMITS,
  parseApiKey,
  RecordNotFoundError,
  setSetting,
  validateApiKey,
  type ClaudeApi,
  type DbContext,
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
}

const noInput = z.null();

/** Local to this device: not part of the sync file. */
const KEY_SETUP_POSTPONED = 'desktop.apiKeySetupPostponed';

/** Longer than any key, short enough that nothing large crosses the bridge. */
const MAX_KEY_INPUT_LENGTH = 2048;

const LINK_NAMES = Object.keys(EXTERNAL_LINKS) as [ExternalLink, ...ExternalLink[]];

export function createIpcHandlers(services: IpcServices): IpcHandlers {
  const { context, appInfo, keyVault, createClaudeApi, openExternal } = services;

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

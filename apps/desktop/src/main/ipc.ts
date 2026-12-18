// The main-process side of the contract in src/shared/ipc.ts. Every call is checked twice before
// it runs: where it came from (`isTrustedSender`) and what it carries (a schema per channel).
// This file does not import Electron, so the checks are tested without launching the app.
import {
  createCollection,
  endOfLocalDay,
  getWorkspaceSummary,
  LIMITS,
  RecordNotFoundError,
  type DbContext,
} from '@jade/core';
import { z } from 'zod';

import {
  IPC_CHANNELS,
  isIpcChannel,
  type AppInfo,
  type IpcChannel,
  type IpcInput,
  type IpcOutput,
  type IpcResult,
} from '../shared/ipc';

interface Handler<C extends IpcChannel> {
  input: z.ZodType<IpcInput<C>>;
  run: (input: IpcInput<C>) => IpcOutput<C>;
}

export type IpcHandlers = { [C in IpcChannel]: Handler<C> };

export interface IpcServices {
  context: DbContext;
  appInfo: AppInfo;
}

const noInput = z.null();

export function createIpcHandlers({ context, appInfo }: IpcServices): IpcHandlers {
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
  };
}

/** The first problem of a value that broke a rule of core, as a sentence. */
function firstIssue(error: z.ZodError): string {
  const message = error.issues[0]?.message.trim() ?? '';
  if (message === '') return 'The value is not valid.';
  const sentence = message.charAt(0).toUpperCase() + message.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export type IpcDispatcher = (channel: unknown, input: unknown) => IpcResult<unknown>;

/**
 * Turns the handlers into one function that never throws: a failure becomes a result the renderer
 * can show. What an unexpected error says stays here, because it can contain paths or SQL.
 */
export function createIpcDispatcher(
  handlers: IpcHandlers,
  onInternalError: (channel: IpcChannel, error: unknown) => void = () => undefined,
): IpcDispatcher {
  const call = <C extends IpcChannel>(channel: C, raw: unknown): IpcResult<IpcOutput<C>> => {
    const handler: Handler<C> = handlers[channel];
    const input = handler.input.safeParse(raw);
    if (!input.success) {
      return { ok: false, code: 'invalid-input', message: 'The call does not match the contract.' };
    }
    try {
      return { ok: true, value: handler.run(input.data) };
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
      return { ok: false, code: 'forbidden', message: 'Unknown call.' };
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
    ipc.handle(channel, (event, input): IpcResult<unknown> => {
      if (!isTrustedSender(event)) {
        return { ok: false, code: 'forbidden', message: 'This call is not allowed.' };
      }
      return dispatch(channel, input);
    });
  }
}

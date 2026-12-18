// The contract between the renderer and the main process. The renderer can make exactly these
// calls and nothing else: it has no access to the database, to the file system, to the API key or
// to the Claude API. Each call is checked again in the main process (see src/main/ipc.ts).
import type { ClaudeErrorKind, WorkspaceSummary } from '@jade/core';

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
}

export interface CreatedCollection {
  id: string;
  name: string;
}

/** What the interface may know about the API key. The key itself never crosses the bridge. */
export interface ApiKeyStatus {
  hasKey: boolean;
  /**
   * `vault`: encrypted by the system keychain and kept between runs. `session`: this system has
   * no keychain, so the key is kept in memory until the app closes.
   */
  storage: 'vault' | 'session';
  /** The user chose to set the key up later: the app does not ask again at start-up. */
  setupPostponed: boolean;
}

/** The result of checking a key with the API. `kind` says what to offer next. */
export type ApiKeyCheck =
  { ok: true } | { ok: false; kind: ClaudeErrorKind | 'format' | 'missing'; message: string };

/** Pages the app may open in the system browser. The renderer picks a name, never a URL. */
export const EXTERNAL_LINKS = {
  'create-api-key': 'https://console.anthropic.com/settings/keys',
} as const;

export type ExternalLink = keyof typeof EXTERNAL_LINKS;

export interface IpcContract {
  'app:info': { input: null; output: AppInfo };
  'workspace:summary': { input: null; output: WorkspaceSummary };
  'collections:create': { input: { name: string }; output: CreatedCollection };
  'apiKey:status': { input: null; output: ApiKeyStatus };
  /** Checks the key with the API and stores it only when the API accepts it. */
  'apiKey:save': { input: { key: string }; output: ApiKeyCheck };
  /** Checks the stored key with the API. */
  'apiKey:test': { input: null; output: ApiKeyCheck };
  'apiKey:postponeSetup': { input: null; output: null };
  'links:open': { input: { link: ExternalLink }; output: null };
}

export type IpcChannel = keyof IpcContract;
export type IpcInput<C extends IpcChannel> = IpcContract[C]['input'];
export type IpcOutput<C extends IpcChannel> = IpcContract[C]['output'];

// A record, not a list, so that the compiler refuses a contract entry that is missing here.
const CHANNELS: Record<IpcChannel, true> = {
  'app:info': true,
  'workspace:summary': true,
  'collections:create': true,
  'apiKey:status': true,
  'apiKey:save': true,
  'apiKey:test': true,
  'apiKey:postponeSetup': true,
  'links:open': true,
};

export const IPC_CHANNELS = Object.keys(CHANNELS) as IpcChannel[];

export function isIpcChannel(value: unknown): value is IpcChannel {
  return typeof value === 'string' && Object.hasOwn(CHANNELS, value);
}

/**
 * - `invalid-input`: the call did not match the contract, or a value broke a rule; `message` can
 *   be shown to the user.
 * - `not-found`: the record does not exist any more.
 * - `forbidden`: the call did not come from the window of the app.
 * - `internal`: anything else. The details stay in the main process.
 */
export type IpcFailureCode = 'invalid-input' | 'not-found' | 'forbidden' | 'internal';

export type IpcResult<Value> =
  { ok: true; value: Value } | { ok: false; code: IpcFailureCode; message: string };

/** What the preload script puts on `window.jade`. */
export interface JadeBridge {
  invoke: <C extends IpcChannel>(
    channel: C,
    input: IpcInput<C>,
  ) => Promise<IpcResult<IpcOutput<C>>>;
}

export const BRIDGE_KEY = 'jade';

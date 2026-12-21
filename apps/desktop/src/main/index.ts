import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';

import {
  COLORS,
  createChatRelayQueue,
  createProviderApi,
  getDevicePreferences,
  PROVIDER_NAMES,
  createFolderSyncer,
  createPomodoroTimer,
  createSdkClaudeApi,
  DatabaseTooNewError,
  MAX_DEVICE_NAME_LENGTH,
  redactKeys,
  type FolderSyncer,
  resolveLocale,
  setLocale,
  sweepMediaFiles,
} from '@jade/core';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  Notification,
  protocol,
  session,
  shell,
} from 'electron';
import type { IpcMainInvokeEvent, Session } from 'electron';

import {
  createAssistantBrowser,
  createMusicBrowser,
  createCaptureBrowser,
  guardCaptureContents,
  isCaptureContents,
} from './capture/browser';
import { createCaptureFiles } from './capture/files';
import type { MusicBrowser } from './capture/service';
import { thumbnailOf } from './capture/thumbnail';
import { openDatabase, systemClock, systemRandom, type OpenDatabase } from './database';
import { readOrCreateDeviceId } from './device';
import { systemKeyCipher } from './electron-cipher';
import { createIpcDispatcher, createIpcHandlers, registerIpc } from './ipc';
import { createKeyVault } from './key-vault';
import { createLinkPlayer, guardPlayerContents, isPlayerContents } from './media-player';
import { createFileMediaStore, type FileMediaStore } from './media-store';
import { createPomodoroRunner, type PomodoroRunner } from './pomodoro';
import { createReminderTimer, type ReminderTimer } from './reminder';
import { createReplayClaudeApi } from './replay-claude';
import { createSyncAccess, createSyncMediaAccess, describeSyncError } from './sync-access';
import { createUserFiles } from './user-files';
import {
  APP_HOST,
  APP_SCHEME,
  APP_URL,
  CONTENT_SECURITY_POLICY,
  contentTypeOf,
  isAllowedWindowRequest,
  isAppUrl,
  mediaNameOf,
  parseByteRange,
  resolveRendererFile,
} from './security';
import type { IpcEvent, IpcEvents } from '../shared/ipc';
import { mainMessages } from './messages';

const QUIT_SYNC_TIMEOUT_MS = 5000;

const PRELOAD_FILE = join(import.meta.dirname, '../preload/index.cjs');
const RENDERER_DIR = join(import.meta.dirname, '../renderer');

// Set by `pnpm dev` only. A packaged app never loads its interface from a server.
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

// Set by the end-to-end tests only: answers from a file instead of the Claude API. A packaged
// app never looks at it.
const claudeReplayFile = app.isPackaged ? undefined : process.env['JADE_E2E_CLAUDE_REPLAY'];
/** Tests shorten the pause between two pages of a course run. A packaged app never does. */
const coursePauseMs = app.isPackaged ? undefined : process.env['JADE_E2E_COURSE_PAUSE_MS'];
/** How the one model of each provider is named in the end-to-end tests. */
const E2E_MODEL_PREFIX = { openai: 'gpt', gemini: 'gemini' } as const;

// The data directory keeps the name the app had before it became Jade StudyBoard (ADR 025): a
// directory named after the new product would start empty, without the cards and the key.
// The end-to-end tests name their own directory.
const LEGACY_NAME = 'Jade Flashcards';
const PRODUCT_NAME = app.getName();
if (!app.commandLine.hasSwitch('user-data-dir')) {
  app.setPath('userData', join(app.getPath('appData'), LEGACY_NAME));
}
// macOS and Linux name the keychain entry of the API key after the app, and read that name once,
// before the app is ready: under the new name a key stored before the rename could not be
// decrypted. So the app starts under its old name and takes the new one in `start`. Windows
// ties the key to the user account, not to a name.
const keychainNamedAfterApp = process.platform === 'darwin' || process.platform === 'linux';
if (keychainNamedAfterApp) app.setName(LEGACY_NAME);

let mainWindow: BrowserWindow | null = null;
let database: OpenDatabase | null = null;
let reminders: ReminderTimer | null = null;
let pomodoro: PomodoroRunner | null = null;
let syncer: FolderSyncer | null = null;
let musicBrowser: MusicBrowser | null = null;
// Held so the click handler lives as long as the notification.
const shownReminders = new Set<Notification>();

// Must happen before the app is ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    // `stream`: a video or audio element can seek in a file the app serves (ADR 030).
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);
// Every renderer is sandboxed, whatever a window asks for. With `--no-sandbox` (test machines
// that cannot run Chromium's process sandbox) forcing it stops the app from starting; the window
// still asks for a sandboxed renderer in its own preferences.
if (!app.commandLine.hasSwitch('no-sandbox')) app.enableSandbox();
// Local-first: Chromium's own background services stay off. (The one request that was actually
// seen, the spell-check dictionary, is stopped in restrictSession.)
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');

/**
 * Serves one media file of the cards to a player of the app window, whole or the range the
 * player asks for when the user seeks.
 */
async function serveMedia(
  media: FileMediaStore,
  name: string,
  request: Request,
): Promise<Response> {
  const stored = await media.open(name);
  if (!stored) return new Response(null, { status: 404 });
  const headers = {
    'Content-Type': stored.contentType,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };
  const range = parseByteRange(request.headers.get('Range'), stored.size);
  if (range === 'unsatisfiable') {
    return new Response(null, {
      status: 416,
      headers: { ...headers, 'Content-Range': `bytes */${String(stored.size)}` },
    });
  }
  if (stored.size === 0) return new Response(null, { status: 200, headers });
  const { start, end } = range ?? { start: 0, end: stored.size - 1 };
  return new Response(stored.stream(start, end), {
    status: range === null ? 200 : 206,
    headers: {
      ...headers,
      'Content-Length': String(end - start + 1),
      ...(range !== null && {
        'Content-Range': `bytes ${String(start)}-${String(end)}/${String(stored.size)}`,
      }),
    },
  });
}

/**
 * Serves the built renderer on `jade://app/`, with the content security policy on every file,
 * and the media files of the cards under `jade://app/media/`.
 */
function serveRenderer(media: FileMediaStore): void {
  protocol.handle(APP_SCHEME, async (request) => {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    const url = new URL(request.url);
    const mediaName = url.host === APP_HOST ? mediaNameOf(url.pathname) : null;
    if (mediaName !== null) {
      try {
        return await serveMedia(media, mediaName, request);
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    const file = url.host === APP_HOST ? resolveRendererFile(RENDERER_DIR, url.pathname) : null;
    if (!file) return new Response(null, { status: 404 });
    try {
      const body = await readFile(file);
      return new Response(new Uint8Array(body), {
        headers: {
          'Content-Type': contentTypeOf(file),
          'Content-Security-Policy': CONTENT_SECURITY_POLICY,
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

/**
 * Rules for every session, the capture browser's included: no permissions (camera, location,
 * notifications and so on) and no spell checker. Chromium downloads spell-check dictionaries from
 * a Google server the first time a text field is used, whatever the window's own `spellcheck`
 * preference says; turning the checker off for the session is what stops the download.
 */
function restrictSession(target: Session): void {
  target.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  target.setPermissionCheckHandler(() => false);
  target.setSpellCheckerEnabled(false);
  // Not available on macOS, where the system checks spelling and nothing is downloaded.
  if (process.platform !== 'darwin') target.setSpellCheckerLanguages([]);
}

/** Rules for the session of the app window: no permissions, and no request to the outside. */
function lockDownAppSession(): void {
  restrictSession(session.defaultSession);
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedWindowRequest(details.url, devServerUrl) });
  });
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'Jade StudyBoard',
    backgroundColor: COLORS.background,
    webPreferences: {
      preload: PRELOAD_FILE,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: !app.isPackaged,
      // See restrictSession: the checker is also off for the whole session.
      spellcheck: false,
    },
  });
  window.once('ready-to-show', () => {
    window.show();
  });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
    // The music does not outlive the window it was started from (ADR 031).
    musicBrowser?.close();
  });
  void window.loadURL(devServerUrl ?? APP_URL);
  return window;
}

/** A call is trusted only when it comes from the top frame of the app window, on an app page. */
function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return (
    mainWindow !== null &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    frame !== null &&
    frame === mainWindow.webContents.mainFrame &&
    isAppUrl(frame.url, devServerUrl)
  );
}

/** An error can quote what was sent to it. Nothing key-shaped reaches the log. */
function errorText(error: unknown): string {
  return redactKeys(error instanceof Error ? (error.stack ?? error.message) : String(error));
}

function start(): void {
  if (keychainNamedAfterApp) {
    app.setName(PRODUCT_NAME);
    // The menu of macOS was built with the old name in "About" and "Quit": build it again.
    if (process.platform === 'darwin') {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          { role: 'appMenu' },
          { role: 'fileMenu' },
          { role: 'editMenu' },
          { role: 'viewMenu' },
          { role: 'windowMenu' },
        ]),
      );
    }
  }
  // Until the data is open, the system language; then the one chosen on this computer.
  setLocale(resolveLocale(app.getLocale()));
  try {
    database = openDatabase(join(app.getPath('userData'), 'jade.db'));
  } catch (error) {
    dialog.showErrorBox(
      mainMessages().cannotOpenTitle,
      error instanceof DatabaseTooNewError
        ? mainMessages().dataTooNew
        : mainMessages().databaseUnreadable,
    );
    app.exit(1);
    return;
  }

  // Next to the database, outside it: the bytes of a video never enter the database, an export
  // of JSON or the sync file.
  const mediaStore = createFileMediaStore(join(app.getPath('userData'), 'media'));
  serveRenderer(mediaStore);
  lockDownAppSession();
  const { context } = database;
  // Files no card names any more (a deleted card, a replaced clip) go when the app starts, while
  // no editor is open.
  void sweepMediaFiles(context, mediaStore).catch((error: unknown) => {
    console.error(`Problem while sweeping media files: ${errorText(error)}`);
  });
  // In a file of its own, outside the database: a copied database is not a copied identity.
  const deviceId = readOrCreateDeviceId(join(app.getPath('userData'), 'device.json'), () =>
    context.ids.next('device'),
  );
  const sendToWindow = <E extends IpcEvent>(event: E, payload: IpcEvents[E]) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(event, payload);
  };
  const pomodoroTimer = createPomodoroTimer({ context, deviceId });
  const folderSyncer = createFolderSyncer({
    context,
    device: {
      id: deviceId,
      name: (hostname() || 'Desktop').slice(0, MAX_DEVICE_NAME_LENGTH),
      platform: 'desktop',
    },
    access: createSyncAccess(),
    media: { access: createSyncMediaAccess(), store: mediaStore },
    describeError: (error) => {
      console.error(`Sync failed: ${errorText(error)}`);
      return describeSyncError(error);
    },
    onSynced: () => {
      sendToWindow('sync:changed', folderSyncer.status());
      // Focus periods of another device count towards today.
      pomodoroTimer.refresh();
    },
  });
  syncer = folderSyncer;
  // The chat mode (ADR 022): a prompt waiting for the Claude chat is shown by the window.
  const providerNow = () => getDevicePreferences(context).provider;
  const chat = createChatRelayQueue({ assistant: () => PROVIDER_NAMES[providerNow()].assistant });
  chat.subscribe(({ pending }) => {
    sendToWindow('chat:prompt', pending && { ...pending, provider: providerNow() });
  });
  const music = createMusicBrowser({
    window: () => mainWindow,
    onState: (state) => {
      sendToWindow('music:stateChanged', state);
    },
  });
  musicBrowser = music;
  const handlers = createIpcHandlers({
    context,
    deviceId,
    syncer: folderSyncer,
    chat,
    systemLocale: app.getLocale(),
    pomodoro: pomodoroTimer,
    writeClipboard: (text) => {
      void clipboard.writeText(text);
    },
    pickFolder: async () => {
      const parent = mainWindow;
      const options = { properties: ['openDirectory' as const, 'createDirectory' as const] };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    random: systemRandom,
    appInfo: { name: app.getName(), version: app.getVersion(), platform: process.platform },
    // Encrypted by the system keychain, in a file of its own: not in the database, so it can
    // never end up in an export or in the sync file.
    // One file per provider (ADR 028). The first one keeps the name it had before there were others.
    keyVaults: {
      anthropic: createKeyVault(join(app.getPath('userData'), 'api-key.bin'), systemKeyCipher),
      openai: createKeyVault(join(app.getPath('userData'), 'api-key-openai.bin'), systemKeyCipher),
      gemini: createKeyVault(join(app.getPath('userData'), 'api-key-gemini.bin'), systemKeyCipher),
    },
    createClaudeApi: claudeReplayFile
      ? () => createReplayClaudeApi(claudeReplayFile)
      : (apiKey, provider) =>
          provider === 'anthropic'
            ? createSdkClaudeApi({ apiKey })
            : createProviderApi(provider, { apiKey }),
    // In the end-to-end tests nothing leaves the computer: the list is a fixed one.
    listModels: claudeReplayFile
      ? (_apiKey, provider) => Promise.resolve([`${E2E_MODEL_PREFIX[provider]}-e2e`])
      : (apiKey, provider) => createProviderApi(provider, { apiKey }).listModels(),
    openExternal: (url) => shell.openExternal(url),
    userFiles: createUserFiles(() => mainWindow),
    mediaStore,
    linkPlayer: createLinkPlayer({ parent: () => mainWindow, title: PRODUCT_NAME }),
    wait: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, coursePauseMs === undefined ? ms : Number(coursePauseMs) || 0);
      }),
    courseChanged: (view) => {
      sendToWindow('course:changed', view);
    },
    // Next to the database, outside it: image bytes never enter an export or the sync file.
    captureFiles: createCaptureFiles(join(app.getPath('userData'), 'captures')),
    thumbnailOf,
    reportError: (what, error) => {
      console.error(`Problem while ${what}: ${errorText(error)}`);
    },
    captureBrowser: createCaptureBrowser({
      window: () => mainWindow,
      clock: systemClock,
      onState: (state) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('capture:stateChanged' satisfies IpcEvent, state);
        }
      },
    }),
    assistantBrowser: createAssistantBrowser({
      window: () => mainWindow,
      onState: (state) => {
        sendToWindow('assistant:stateChanged', state);
      },
    }),
    musicBrowser: music,
    hasAppFor: (address) => app.getApplicationNameForProtocol(address) !== '',
  });
  const dispatch = createIpcDispatcher(handlers, (channel, error) => {
    console.error(`IPC call ${channel} failed: ${errorText(error)}`);
  });
  registerIpc(ipcMain, dispatch, isTrustedSender);
  mainWindow = createWindow();

  // The daily reminder works while the app is open, minimized included (F21).
  reminders = createReminderTimer({
    context,
    notify: ({ title, body }) => {
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title, body });
      notification.on('click', () => {
        if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow();
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        mainWindow.webContents.send('reminder:clicked' satisfies IpcEvent, null);
        shownReminders.delete(notification);
      });
      shownReminders.add(notification);
      notification.on('close', () => {
        shownReminders.delete(notification);
      });
      notification.show();
    },
    reportError: (what, error) => {
      console.error(`Problem while ${what}: ${errorText(error)}`);
    },
  });
  reminders.start();

  // The Pomodoro timer counts in this process, so it goes on while the window is minimized.
  pomodoro = createPomodoroRunner({
    timer: pomodoroTimer,
    notify: ({ title, body }) => {
      if (!Notification.isSupported()) return;
      const notification = new Notification({ title, body });
      notification.on('click', () => {
        if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createWindow();
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.focus();
        shownReminders.delete(notification);
      });
      shownReminders.add(notification);
      notification.on('close', () => {
        shownReminders.delete(notification);
      });
      notification.show();
    },
    onState: (state) => {
      sendToWindow('pomodoro:changed', state);
    },
    reportError: (what, error) => {
      console.error(`Problem while ${what}: ${errorText(error)}`);
    },
  });
  pomodoro.start();

  // Sync when the app opens (F25).
  void folderSyncer.run();
}

// These rules cover every web contents the app creates. Pages of the capture browser (its own
// session, no preload, no access to the app) may go anywhere on the web and nowhere else;
// everything else stays on the pages of the app.
app.on('web-contents-created', (_event, contents) => {
  if (isCaptureContents(contents)) {
    guardCaptureContents(contents);
    return;
  }
  if (isPlayerContents(contents)) {
    guardPlayerContents(contents);
    return;
  }
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const stayInApp = (event: { preventDefault: () => void }, url: string) => {
    if (!isAppUrl(url, devServerUrl)) event.preventDefault();
  };
  contents.on('will-navigate', stayInApp);
  contents.on('will-redirect', stayInApp);
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
});

// Any session created later (the capture browser has its own) starts restricted too.
app.on('session-created', restrictSession);

if (!app.requestSingleInstanceLock()) {
  // Two instances would write to the same database file.
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('activate', () => {
    if (database && BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
  // Sync once more before quitting, for a few seconds at most (best effort, F25).
  let quitSyncDone = false;
  app.on('before-quit', (event) => {
    if (quitSyncDone || !syncer || !database) return;
    event.preventDefault();
    quitSyncDone = true;
    const timeout = new Promise((resolve) => setTimeout(resolve, QUIT_SYNC_TIMEOUT_MS));
    void Promise.race([syncer.run(), timeout]).finally(() => {
      app.quit();
    });
  });
  app.on('will-quit', () => {
    reminders?.stop();
    pomodoro?.stop();
    shownReminders.clear();
    database?.close();
    database = null;
  });
  void app.whenReady().then(start);
}

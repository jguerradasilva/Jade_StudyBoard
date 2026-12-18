import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { COLORS, DatabaseTooNewError } from '@jade/core';
import { app, BrowserWindow, dialog, ipcMain, protocol, session } from 'electron';
import type { IpcMainInvokeEvent, Session } from 'electron';

import { openDatabase, type OpenDatabase } from './database';
import { createIpcDispatcher, createIpcHandlers, registerIpc } from './ipc';
import {
  APP_HOST,
  APP_SCHEME,
  APP_URL,
  CONTENT_SECURITY_POLICY,
  contentTypeOf,
  isAllowedWindowRequest,
  isAppUrl,
  resolveRendererFile,
} from './security';

const PRELOAD_FILE = join(import.meta.dirname, '../preload/index.cjs');
const RENDERER_DIR = join(import.meta.dirname, '../renderer');

// Set by `pnpm dev` only. A packaged app never loads its interface from a server.
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];

let mainWindow: BrowserWindow | null = null;
let database: OpenDatabase | null = null;

// Must happen before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);
// Every renderer is sandboxed, whatever a window asks for. With `--no-sandbox` (test machines
// that cannot run Chromium's process sandbox) forcing it stops the app from starting; the window
// still asks for a sandboxed renderer in its own preferences.
if (!app.commandLine.hasSwitch('no-sandbox')) app.enableSandbox();
// Local-first: Chromium's own background requests (component updates and the like) are off.
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');

/** Serves the built renderer on `jade://app/`, with the content security policy on every file. */
function serveRenderer(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    const url = new URL(request.url);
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

/** No web content gets a permission (camera, location, notifications and so on). */
function denyPermissions(target: Session): void {
  target.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  target.setPermissionCheckHandler(() => false);
}

/** Rules for the session of the app window: no permissions, and no request to the outside. */
function lockDownAppSession(): void {
  denyPermissions(session.defaultSession);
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
    title: 'Jade Flashcards',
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
      // The spell checker downloads its dictionaries from a third-party server on Windows and
      // Linux. Off until that is a decision.
      spellcheck: false,
    },
  });
  window.once('ready-to-show', () => {
    window.show();
  });
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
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

function start(): void {
  try {
    database = openDatabase(join(app.getPath('userData'), 'jade.db'));
  } catch (error) {
    dialog.showErrorBox(
      'Jade Flashcards cannot open your data',
      error instanceof DatabaseTooNewError
        ? 'Your data was saved by a newer version of Jade Flashcards. Update the app and try again.'
        : 'The database file could not be opened. Your data was not changed.',
    );
    app.exit(1);
    return;
  }

  serveRenderer();
  lockDownAppSession();
  const handlers = createIpcHandlers({
    context: database.context,
    appInfo: { name: app.getName(), version: app.getVersion(), platform: process.platform },
  });
  const dispatch = createIpcDispatcher(handlers, (channel, error) => {
    console.error(`IPC call ${channel} failed:`, error);
  });
  registerIpc(ipcMain, dispatch, isTrustedSender);
  mainWindow = createWindow();
}

// These rules cover every web contents the app creates. The capture browser (its own session,
// no preload, no access to the app) gets its own navigation rules when it is added.
app.on('web-contents-created', (_event, contents) => {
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

// Any session created later (the capture browser will have its own) starts with no permissions.
app.on('session-created', denyPermissions);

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
  app.on('will-quit', () => {
    database?.close();
    database = null;
  });
  void app.whenReady().then(start);
}

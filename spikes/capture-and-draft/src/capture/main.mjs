// Spike capture host: a window with a small toolbar and an isolated browser view.
//
//   npm run capture               open the browser, navigate by hand, press "Capture page"
//   npm run capture -- --url=...  start at a URL
//   npm run selftest              capture the local fixtures and check the result (no network)
import { app, BaseWindow, ipcMain, session, WebContentsView } from 'electron';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capturePage } from './capture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOLBAR_HEIGHT = 92;
const args = process.argv.slice(1);
const selftest = args.includes('--selftest');
const startUrl = args.find((arg) => arg.startsWith('--url='))?.slice('--url='.length);
const resultsDir = path.resolve(here, '../../results');

if (selftest) {
  // The selftest must not touch the cookies of a real sign-in.
  app.setPath('userData', mkdtempSync(path.join(os.tmpdir(), 'jade-spike-selftest-')));
}

function isWebUrl(url) {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function toUrl(input) {
  const text = input.trim();
  if (isWebUrl(text)) return text;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(text)) return `https://${text}`;
  return null;
}

/** The browser the user signs in and captures from. It has no bridge to this app at all. */
function createCaptureView() {
  const captureSession = session.fromPartition('persist:capture');
  captureSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  captureSession.setPermissionCheckHandler(() => false);
  captureSession.on('will-download', (event) => {
    event.preventDefault();
  });

  const view = new WebContentsView({
    webPreferences: {
      session: captureSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      // No preload on purpose: the page gets no API from the app.
    },
  });
  const contents = view.webContents;
  // Links that open a new window load in the same view instead.
  contents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) void contents.loadURL(url);
    return { action: 'deny' };
  });
  const blockNonWeb = (event, url) => {
    if (!isWebUrl(url)) event.preventDefault();
  };
  contents.on('will-navigate', blockNonWeb);
  contents.on('will-redirect', blockNonWeb);
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  return view;
}

function createToolbarView() {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(here, 'toolbar-preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  view.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void view.webContents.loadFile(path.join(here, 'toolbar.html'));
  return view;
}

async function start() {
  const window = new BaseWindow({ width: 1280, height: 900, title: 'Jade capture spike' });
  const toolbar = createToolbarView();
  const captureView = createCaptureView();
  window.contentView.addChildView(toolbar);
  window.contentView.addChildView(captureView);

  const layout = () => {
    const { width, height } = window.getContentBounds();
    toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_HEIGHT });
    captureView.setBounds({
      x: 0,
      y: TOOLBAR_HEIGHT,
      width,
      height: Math.max(0, height - TOOLBAR_HEIGHT),
    });
  };
  layout();
  window.on('resize', layout);
  window.on('closed', () => {
    app.quit();
  });

  const page = captureView.webContents;
  let status = 'Open a page, sign in if needed, then press Capture page.';
  let busy = false;
  const sendState = () => {
    if (toolbar.webContents.isDestroyed() || page.isDestroyed()) return;
    toolbar.webContents.send('spike:state', {
      url: page.getURL(),
      title: page.getTitle(),
      loading: page.isLoading(),
      canGoBack: page.navigationHistory.canGoBack(),
      canGoForward: page.navigationHistory.canGoForward(),
      busy,
      status,
    });
  };
  for (const name of [
    'did-start-loading',
    'did-stop-loading',
    'did-navigate',
    'did-navigate-in-page',
    'page-title-updated',
  ]) {
    page.on(name, sendState);
  }
  page.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    status = `Could not load ${url}: ${description}`;
    sendState();
  });
  toolbar.webContents.on('did-finish-load', sendState);

  // Only the toolbar may talk to the main process.
  const fromToolbar = (event) => event.sender === toolbar.webContents;
  ipcMain.on('spike:navigate', (event, input) => {
    if (!fromToolbar(event) || typeof input !== 'string') return;
    const url = toUrl(input);
    if (!url) {
      status = 'Type a full web address, for example https://example.com/lesson';
      sendState();
      return;
    }
    void page.loadURL(url).catch(() => {});
  });
  ipcMain.on('spike:back', (event) => {
    if (fromToolbar(event)) page.navigationHistory.goBack();
  });
  ipcMain.on('spike:forward', (event) => {
    if (fromToolbar(event)) page.navigationHistory.goForward();
  });
  ipcMain.on('spike:reload', (event) => {
    if (fromToolbar(event)) page.reload();
  });
  ipcMain.on('spike:capture', (event, options) => {
    if (!fromToolbar(event) || busy) return;
    busy = true;
    status = 'Capturing…';
    sendState();
    capturePage({
      view: captureView,
      resultsDir: selftest ? path.join(resultsDir, 'selftest') : resultsDir,
      tiles: Boolean(options && options.tiles),
    })
      .then(({ outDir, capture }) => {
        const { stats, timings } = capture;
        status =
          `Saved to ${path.relative(process.cwd(), outDir)}: ${String(stats.blocks)} blocks, ` +
          `${String(stats.chars)} chars (${String(stats.hiddenChars)} hidden), ` +
          `${String(stats.imagesSaved)}/${String(stats.imagesFound)} images, ${String(stats.tiles)} tiles, ` +
          `${String(stats.framesFailed)} frame(s) failed, ${String(timings.totalMs)} ms`;
        console.log(status);
      })
      .catch((error) => {
        status = `Capture failed: ${error instanceof Error ? error.message : String(error)}`;
        console.error(status);
      })
      .finally(() => {
        busy = false;
        sendState();
      });
  });

  if (selftest) {
    const { runSelftest } = await import('./selftest.mjs');
    const ok = await runSelftest({ view: captureView, toolbar, resultsDir }).catch((error) => {
      console.error(error);
      return false;
    });
    app.exit(ok ? 0 : 1);
    return;
  }
  if (startUrl && isWebUrl(startUrl)) void page.loadURL(startUrl).catch(() => {});
}

app.on('window-all-closed', () => {
  app.quit();
});
// No web page may create a webview or open an extra window anywhere in this app.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
});

// No top-level await here: Electron emits "ready" only after this module has finished loading.
app
  .whenReady()
  .then(start)
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });

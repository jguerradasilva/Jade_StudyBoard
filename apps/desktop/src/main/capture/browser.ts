// The capture browser: a web view of its own inside the app window, where the user opens a
// lesson and signs in as they would in any browser. It is kept apart from the app on purpose
// (ADR 004, ADR 007): a session of its own, no preload script and so no bridge to the main
// process, a sandboxed renderer, and navigation limited to the web. Pages loaded here are
// untrusted; what the app reads from them goes through the checks of core.
import type { Clock } from '@jade/core';
import { session, WebContentsView, type BrowserWindow, type Session } from 'electron';
import type { WebContents } from 'electron';

import type { CaptureBrowserState, MusicPaneState, ViewBounds } from '../../shared/capture';
import { clampBounds, readLimited } from './geometry';
import { capturePage } from './pipeline';
import type { CaptureBrowser, MusicBrowser, WebPaneBrowser } from './service';
import { isAllowedCaptureNavigation, isWebUrl } from '@jade/core';

import { browserUserAgent } from './web-url';
import { mainMessages } from '../messages';

/** Kept on disk, so a sign-in lasts between runs. Separate from the session of the app. */
export const CAPTURE_PARTITION = 'persist:capture';

const TEXT_TIMEOUT_MS = 10_000;
const MAX_TEXT_BYTES = 600_000;
/** Chromium's code for a load that was replaced by another one: not an error for the user. */
const ERR_ABORTED = -3;

let prepared: Session | null = null;

/** The session of the capture browser, with its rules. Only after the app is ready. */
export function captureSession(): Session {
  if (prepared) return prepared;
  const target = session.fromPartition(CAPTURE_PARTITION);
  // The app captures what a page shows; it never saves files a page offers.
  target.on('will-download', (event) => {
    event.preventDefault();
  });
  // A page of the web has no business with files of this computer.
  target.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, (_details, callback) => {
    callback({ cancel: true });
  });
  target.setUserAgent(browserUserAgent(target.getUserAgent()));
  prepared = target;
  return target;
}

export function isCaptureContents(contents: WebContents): boolean {
  return prepared !== null && contents.session === prepared;
}

/**
 * Navigation rules for a page of the capture browser. Called for every web contents of the
 * capture session, from the app-wide `web-contents-created` handler.
 */
export function guardCaptureContents(contents: WebContents): void {
  // A link that wants a new window opens in the same view; nothing ever gets a window.
  contents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) {
      setImmediate(() => {
        if (!contents.isDestroyed()) void contents.loadURL(url).catch(() => undefined);
      });
    }
    return { action: 'deny' };
  });
  contents.on('will-frame-navigate', (event) => {
    if (!isAllowedCaptureNavigation(event.url, event.isMainFrame)) event.preventDefault();
  });
  contents.on('will-redirect', (event) => {
    if (!isAllowedCaptureNavigation(event.url, event.isMainFrame)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

export interface CaptureBrowserOptions {
  /** The app window, or null when it is closed. */
  window: () => BrowserWindow | null;
  clock: Clock;
  onState: (state: CaptureBrowserState) => void;
}

/** A web view of the capture session placed in the app window: what both panes share. */
interface WebPane extends WebPaneBrowser {
  /** The page of the pane while it is attached to the window. */
  attachedContents: () => WebContents | null;
  /** The page of the pane, on show or not. */
  contents: () => WebContents | null;
  /** Closes the page of the pane. A later load starts a new one. */
  close: () => void;
  publish: () => void;
}

function createWebPane(
  options: Omit<CaptureBrowserOptions, 'clock'>,
  isCapturing: () => boolean,
): WebPane {
  let view: WebContentsView | null = null;
  let host: BrowserWindow | null = null;
  let loadError: string | null = null;

  const state = (): CaptureBrowserState => {
    const contents = view?.webContents;
    if (!contents || contents.isDestroyed()) {
      return {
        url: '',
        title: '',
        loading: false,
        canGoBack: false,
        canGoForward: false,
        loadError,
        capturing: isCapturing(),
      };
    }
    const url = contents.getURL();
    return {
      url: isWebUrl(url) ? url : '',
      title: contents.getTitle(),
      loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      loadError,
      capturing: isCapturing(),
    };
  };

  const publish = (): void => {
    options.onState(state());
  };

  const detach = (): void => {
    if (view && host && !host.isDestroyed()) host.contentView.removeChildView(view);
    host = null;
  };

  const ensureView = (): WebContentsView => {
    if (view && !view.webContents.isDestroyed()) return view;
    const created = new WebContentsView({
      webPreferences: {
        session: captureSession(),
        // No preload: the page has no way to call the main process.
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        spellcheck: false,
      },
    });
    const contents = created.webContents;
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) loadError = null;
    });
    contents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (!isMainFrame || code === ERR_ABORTED) return;
      loadError = mainMessages().pageNotLoaded(description || String(code));
      publish();
    });
    for (const event of [
      'did-start-loading',
      'did-stop-loading',
      'did-navigate',
      'did-navigate-in-page',
      'page-title-updated',
      'audio-state-changed',
    ] as const) {
      contents.on(event as 'did-stop-loading', publish);
    }
    contents.on('destroyed', () => {
      if (view === created) {
        view = null;
        host = null;
        loadError = null;
        publish();
      }
    });
    view = created;
    return created;
  };

  return {
    show: (bounds: ViewBounds) => {
      const window = options.window();
      if (!window || window.isDestroyed()) return;
      const [width = 0, height = 0] = window.getContentSize();
      const clamped = clampBounds(bounds, { width, height });
      if (!clamped) {
        detach();
        return;
      }
      const target = ensureView();
      if (host !== window) {
        detach();
        window.contentView.addChildView(target);
        host = window;
        // Held here: a view whose page was closed (the music pane) has no page to ask for.
        const page = target.webContents;
        window.once('closed', () => {
          // The view goes with its window; the session, and so the sign-in, stays.
          if (!page.isDestroyed()) page.close();
        });
      }
      target.setBounds(clamped);
    },
    hide: detach,
    load: (url) => {
      loadError = null;
      void ensureView()
        .webContents.loadURL(url)
        .catch(() => undefined);
    },
    history: (action) => {
      const contents = view?.webContents;
      if (!contents || contents.isDestroyed()) return;
      if (action === 'back' && contents.navigationHistory.canGoBack()) {
        contents.navigationHistory.goBack();
      } else if (action === 'forward' && contents.navigationHistory.canGoForward()) {
        contents.navigationHistory.goForward();
      } else if (action === 'reload') contents.reload();
      else if (action === 'stop') contents.stop();
    },
    state,
    currentUrl: () => {
      const url = state().url;
      return url === '' ? null : url;
    },
    attachedContents: () => {
      const contents = view?.webContents;
      return contents && !contents.isDestroyed() && host ? contents : null;
    },
    contents: () => {
      const contents = view?.webContents;
      return contents && !contents.isDestroyed() ? contents : null;
    },
    close: () => {
      const contents = view?.webContents;
      detach();
      if (contents && !contents.isDestroyed()) contents.close();
    },
    publish,
  };
}

/**
 * The assistant pane of the study browser (ADR 024): a second web view under the same rules.
 * The app only places it and navigates it; it never reads the page or runs a script in it.
 */
export function createAssistantBrowser(
  options: Omit<CaptureBrowserOptions, 'clock'>,
): WebPaneBrowser {
  const { show, hide, load, history, state, currentUrl } = createWebPane(options, () => false);
  return { show, hide, load, history, state, currentUrl };
}

/**
 * The music pane (ADR 031): a third web view under the same rules, for YouTube Music. Hiding
 * it only takes it off the window, so the music plays on; `close` ends the page. As with the
 * assistant pane, the app never reads the page or runs a script in it: what it knows is what
 * Chromium tells about any tab (the address, the title, whether it makes sound).
 */
export function createMusicBrowser(options: {
  window: () => BrowserWindow | null;
  onState: (state: MusicPaneState) => void;
}): MusicBrowser {
  const musicState = (): MusicPaneState => {
    const contents = pane.contents();
    return {
      ...pane.state(),
      open: contents !== null,
      audible: contents?.isCurrentlyAudible() ?? false,
    };
  };
  const pane = createWebPane(
    {
      window: options.window,
      onState: () => {
        options.onState(musicState());
      },
    },
    () => false,
  );
  const { show, hide, load, history, currentUrl, close } = pane;
  return { show, hide, load, history, currentUrl, close, state: musicState };
}

export function createCaptureBrowser(options: CaptureBrowserOptions): CaptureBrowser {
  let capturing = false;
  const pane = createWebPane(options, () => capturing);
  const { show, hide, load, history, state, currentUrl } = pane;

  return {
    show,
    hide,
    load,
    history,
    state,
    currentUrl,
    capture: async (screenshot) => {
      const contents = pane.attachedContents();
      if (!contents) {
        return { ok: false, message: mainMessages().openPageFirst };
      }
      if (capturing) return { ok: false, message: 'A capture is already running.' };
      capturing = true;
      pane.publish();
      try {
        return await capturePage(contents, { screenshot, clock: options.clock });
      } finally {
        capturing = false;
        pane.publish();
      }
    },
    getText: async (url) => {
      const response = await captureSession().fetch(url, {
        credentials: 'omit',
        redirect: 'follow',
        signal: AbortSignal.timeout(TEXT_TIMEOUT_MS),
      });
      // The start of the file is enough; the rest is not downloaded.
      const { bytes } = await readLimited(response, MAX_TEXT_BYTES);
      return { status: response.status, text: new TextDecoder().decode(bytes) };
    },
  };
}

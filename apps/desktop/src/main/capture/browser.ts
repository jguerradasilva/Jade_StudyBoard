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
import { capturePage, readPageOutline, readPageText } from './pipeline';
import type { CaptureBrowser, MusicBrowser, WebPaneBrowser } from './service';
import { isAllowedCaptureNavigation, isWebUrl } from '@jade/core';

import {
  browserUserAgent,
  GOOGLE_SIGN_IN_PATTERN,
  isGoogleSignIn,
  isSignInRefusal,
  signInUserAgent,
} from './web-url';
import { mainMessages } from '../messages';

/** Kept on disk, so a sign-in lasts between runs. Separate from the session of the app. */
export const CAPTURE_PARTITION = 'persist:capture';

const TEXT_TIMEOUT_MS = 10_000;
const MAX_TEXT_BYTES = 600_000;
/** Chromium's code for a load that was replaced by another one: not an error for the user. */
const ERR_ABORTED = -3;
/** A page a course run opens (ADR 034) gets this long to load. */
const OPEN_TIMEOUT_MS = 45_000;
/** After the load: time for a page that fills itself in by script, or that moves on. */
const SETTLE_MS = 1_500;
const SETTLE_STEP_MS = 250;
const MAX_SETTLE_MS = 10_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Chromium's error code of a failed load, as Electron attaches it to the rejection. */
function loadErrorCode(error: unknown): number | null {
  const code = (error as { errno?: unknown } | null)?.errno;
  return typeof code === 'number' ? code : null;
}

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
  const own = browserUserAgent(target.getUserAgent());
  target.setUserAgent(own);
  // Google's sign-in is asked for under the sign-in name from the first request (ADR 032), also
  // when a site redirects there before the page has had the chance to change its own name.
  const signIn = signInUserAgent(own);
  target.webRequest.onBeforeSendHeaders(
    { urls: [GOOGLE_SIGN_IN_PATTERN], types: ['mainFrame'] },
    (details, callback) => {
      const requestHeaders: Record<string, string> = {};
      for (const [name, value] of Object.entries(details.requestHeaders)) {
        const header = name.toLowerCase();
        // The browser hints name Chromium too; a request cannot say both things.
        if (header.startsWith('sec-ch-ua')) continue;
        requestHeaders[name] = header === 'user-agent' ? signIn : value;
      }
      callback({ requestHeaders });
    },
  );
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
  followSignIn(contents);
}

/**
 * Google refuses to sign a person in inside an embedded Chromium, which it knows by the Chrome
 * token of the user agent. On Google's sign-in pages, and only there, the page goes by the
 * name without that token (ADR 032).
 *
 * When the name changes matters. Chromium takes a new name for a navigation only as that
 * navigation starts: changing it from `will-navigate` or `will-redirect` crashes Electron, and
 * changing it while a page loads makes Chromium load that page again, which would send the
 * one-time code of a sign-in twice. So the name is set as a navigation starts, and given back
 * only then or once a page of another site has finished loading.
 */
function followSignIn(contents: WebContents): void {
  const own = contents.session.getUserAgent();
  const signIn = signInUserAgent(own);
  const goBy = (name: string): void => {
    if (contents.getUserAgent() !== name) contents.setUserAgent(name);
  };
  contents.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    goBy(isGoogleSignIn(details.url) ? signIn : own);
  });
  // A site that redirects to the sign-in gets there under the browser's own name: that page,
  // which holds no code yet, is loaded again under the sign-in name.
  contents.on('did-navigate', (_event, url) => {
    if (isGoogleSignIn(url)) goBy(signIn);
  });
  contents.on('did-stop-loading', () => {
    if (!isGoogleSignIn(contents.getURL())) goBy(own);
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
  /** The last page that was not Google's sign-in: what the system browser is handed. */
  let lastSite: string | null = null;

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
        signInRefused: false,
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
      signInRefused: isSignInRefusal(url),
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
    contents.on('did-navigate', (_event, url) => {
      if (isWebUrl(url) && !isGoogleSignIn(url)) lastSite = url;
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
        lastSite = null;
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
    outsideUrl: () => {
      const url = state().url;
      if (url === '') return null;
      return isGoogleSignIn(url) ? lastSite : url;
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
  const pane = createWebPane(options, () => false);
  const { show, hide, load, history, state, currentUrl, outsideUrl } = pane;
  return { show, hide, load, history, state, currentUrl, outsideUrl };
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
  const { show, hide, load, history, currentUrl, outsideUrl, close } = pane;
  return { show, hide, load, history, currentUrl, outsideUrl, close, state: musicState };
}

export function createCaptureBrowser(options: CaptureBrowserOptions): CaptureBrowser {
  let capturing = false;
  const pane = createWebPane(options, () => capturing);
  const { show, hide, load, history, state, currentUrl, outsideUrl } = pane;

  /** One read of the page at a time: a capture, or a step of a course run. */
  const reading = async <T extends { ok: boolean }>(
    work: (contents: WebContents) => Promise<T>,
    refused: (message: string, hidden: boolean) => T,
  ): Promise<T> => {
    const contents = pane.attachedContents();
    if (!contents) return refused(mainMessages().openPageFirst, true);
    if (capturing) return refused(mainMessages().browserBusy, false);
    capturing = true;
    pane.publish();
    try {
      return await work(contents);
    } finally {
      capturing = false;
      pane.publish();
    }
  };

  return {
    show,
    hide,
    load,
    history,
    state,
    currentUrl,
    outsideUrl,
    open: (url) =>
      reading(
        async (contents) => {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([
              contents.loadURL(url),
              new Promise<never>((_, reject) => {
                timer = setTimeout(() => {
                  reject(new Error('timed out'));
                }, OPEN_TIMEOUT_MS);
              }),
            ]);
          } catch (error) {
            if (contents.isDestroyed()) {
              return { ok: false, stop: true, message: mainMessages().courseBrowserHidden };
            }
            // A load that another one replaced (a redirect by script) is not a failure yet:
            // where the page ends up is what counts.
            if (loadErrorCode(error) !== ERR_ABORTED) {
              contents.stop();
              const why = error instanceof Error ? error.message : String(error);
              return { ok: false, message: mainMessages().pageNotLoaded(why) };
            }
          } finally {
            clearTimeout(timer);
          }
          await sleep(SETTLE_MS);
          for (let waited = 0; waited < MAX_SETTLE_MS; waited += SETTLE_STEP_MS) {
            if (contents.isDestroyed() || !contents.isLoading()) break;
            await sleep(SETTLE_STEP_MS);
          }
          if (contents.isDestroyed() || pane.attachedContents() !== contents) {
            return { ok: false, stop: true, message: mainMessages().courseBrowserHidden };
          }
          const ended = contents.getURL();
          if (!isWebUrl(ended)) return { ok: false, message: mainMessages().pageNoAnswer };
          return { ok: true, url: ended };
        },
        (message, hidden) =>
          hidden
            ? { ok: false, stop: true, message: mainMessages().courseBrowserHidden }
            : { ok: false, message },
      ),
    readText: () =>
      reading(
        (contents) => readPageText(contents, { clock: options.clock }),
        (message) => ({ ok: false, message }),
      ),
    outline: () =>
      reading(
        (contents) => readPageOutline(contents),
        (message) => ({ ok: false, message }),
      ),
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

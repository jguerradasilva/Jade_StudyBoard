// What the rest of the main process knows of the capture browser. No Electron here: the IPC
// handlers are tested against a stand-in for this interface.
import type { CapturedPage, CourseOpenResult, CourseReadResult, ImageMediaType } from '@jade/core';

import type {
  CaptureBrowserState,
  CapturedImageInfo,
  MusicPaneState,
  ScreenshotInfo,
  ScreenshotMode,
  ViewBounds,
} from '../../shared/capture';

export interface StoredImage {
  mediaType: ImageMediaType;
  bytes: Uint8Array;
  width: number | null;
  height: number | null;
}

export interface PageCapture {
  capture: CapturedPage;
  images: CapturedImageInfo[];
  /** Bytes by image id. An image that shares the bytes of another is not repeated here. */
  imageData: Map<number, StoredImage>;
  screenshots: ScreenshotInfo[];
  /** Same order as `screenshots`. */
  screenshotData: StoredImage[];
  screenshotsComplete: boolean;
  durationMs: number;
}

export type PageCaptureResult = ({ ok: true } & PageCapture) | { ok: false; message: string };

export type HistoryAction = 'back' | 'forward' | 'reload' | 'stop';

/** A pane of the study browser: placed in the window and navigated, nothing more (ADR 024). */
export interface WebPaneBrowser {
  /** Puts the browser in the app window, in this rectangle of it. */
  show: (bounds: ViewBounds) => void;
  hide: () => void;
  /** Starts loading a web address. The state says how the load goes. */
  load: (url: string) => void;
  history: (action: HistoryAction) => void;
  state: () => CaptureBrowserState;
  /** The address of the page on show. Null when there is no web page. */
  currentUrl: () => string | null;
  /**
   * The address to hand to the system browser: the page on show or, on a page of Google's
   * sign-in, the page the user came from (ADR 032). Null when there is none.
   */
  outsideUrl: () => string | null;
}

/** The music pane (ADR 031): a pane that keeps its page while hidden, until it is closed. */
export interface MusicBrowser extends WebPaneBrowser {
  state: () => MusicPaneState;
  /** Closes the page: the music stops. The session, and so the sign-in, stays. */
  close: () => void;
}

export interface CaptureBrowser extends WebPaneBrowser {
  capture: (screenshot: ScreenshotMode) => Promise<PageCaptureResult>;
  /** Reads a small text file, without cookies. For robots.txt. Throws when unreachable. */
  getText: (url: string) => Promise<{ status: number; text: string }>;
  /**
   * Loads an address in the browser on show and resolves once the page has settled, with the
   * address it ended on. For a course run (ADR 034): the one place the app navigates by itself.
   */
  open: (url: string) => Promise<CourseOpenResult>;
  /** Reads the text of the page on show: no images, no screenshot, and so no scrolling. */
  readText: () => Promise<CourseReadResult>;
  /** What the outline script returns in the main frame of the page on show, unread. */
  outline: () => Promise<PageOutlineResult>;
}

export type PageOutlineResult =
  { ok: true; url: string; raw: unknown } | { ok: false; message: string };

// What the renderer sees of the capture browser and of a capture. Image bytes and screenshots
// stay in the main process; the renderer gets their description only.
import type { CapturedPage, ImageMediaType, RobotsInfo } from '@jade/core';

export interface CaptureBrowserState {
  /** Empty until a page is loaded. */
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Why the last page did not load, in words for the user. */
  loadError: string | null;
  /** A capture is running. */
  capturing: boolean;
}

/** `none`: text and images only. `visible`: what is on screen. `full`: the whole page as tiles. */
export type ScreenshotMode = 'none' | 'visible' | 'full';

export interface CapturedImageInfo {
  /** The number of the image in the capture, as in `capture.images`. */
  id: number;
  /** Null when the image could not be saved; `problem` says why. */
  mediaType: ImageMediaType | null;
  width: number | null;
  height: number | null;
  byteLength: number;
  /** How the bytes were obtained. `clip`: cut from the rendered page. */
  method: 'fetch' | 'data-url' | 'clip' | null;
  /** A clip that shows only part of the image. */
  partial: boolean;
  /** Another image of the capture with the same address, whose bytes this one shares. */
  duplicateOf: number | null;
  problem: string | null;
}

export interface ScreenshotInfo {
  /** From 1. One for `visible`; one per tile for `full`, top to bottom. */
  index: number;
  width: number;
  height: number;
  byteLength: number;
  /** For a tile: the first row of the page it shows, and how many rows. */
  pageY: number | null;
  pageRows: number | null;
}

export interface CaptureOutcome {
  /** Names this capture while it waits in the main process for the user to keep or drop it. */
  pendingId: string;
  capture: CapturedPage;
  images: CapturedImageInfo[];
  screenshots: ScreenshotInfo[];
  /** False when a full-page screenshot stopped at the tile limit. */
  screenshotsComplete: boolean;
  durationMs: number;
}

export type CaptureRunResult =
  | ({ ok: true } & CaptureOutcome)
  /** The user has not confirmed this site yet (F23). `robots` is information, not a verdict. */
  | { ok: false; reason: 'consent-needed'; domain: string; robots: RobotsInfo; robotsText: string }
  | { ok: false; reason: 'failed'; message: string };

export type NavigateResult = { ok: true; url: string } | { ok: false; message: string };

export interface ViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

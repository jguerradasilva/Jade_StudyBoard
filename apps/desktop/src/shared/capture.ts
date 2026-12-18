// What the renderer sees of the capture browser and of a capture. Image bytes and screenshots
// stay in the main process; the renderer gets their description only.
import type {
  CapturedPage,
  CapturePart,
  ClaudeErrorKind,
  GenerationProfile,
  ImageMediaType,
  RobotsInfo,
} from '@jade/core';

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
  /** What the user can keep or cut before drafting (F9), in list order. */
  parts: CapturePart[];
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

/** Text the user pasted instead of capturing a page (F8). Waits in the main process the same way. */
export type PasteResult = ({ ok: true } & CaptureOutcome) | { ok: false; message: string };

/** What the capture panel shows of a collection: its name and the profile every draft follows. */
export interface CollectionDetails {
  id: string;
  name: string;
  profile: GenerationProfile;
}

export interface DraftRequest {
  pendingId: string;
  collectionId: string;
  /** Ids of the parts the user kept, as listed in `CaptureOutcome.parts`. */
  keptParts: string[];
  settings: { cardCount: number; optionsPerCard: number; focus: string };
}

/**
 * Why no drafts were stored. Besides the kinds of the Claude client: `missing-key`: no API key on
 * this computer; `stale-capture`: the capture is not waiting any more; `busy`: a request is
 * already running; `no-cards`: the answer had no card that passed the checks.
 */
export type DraftFailureKind =
  ClaudeErrorKind | 'missing-key' | 'stale-capture' | 'busy' | 'no-cards';

export type DraftCreateResult =
  | {
      ok: true;
      /** The stored capture the drafts belong to. */
      captureId: string;
      draftCount: number;
      /** Cards of the answer that failed a check and were left out. */
      rejectedCount: number;
      /** Drafts whose quoted excerpt was not found in the captured text. */
      unverifiedCount: number;
      /** Another model answered because the chosen one declined. */
      fallbackUsed: boolean;
    }
  | { ok: false; kind: DraftFailureKind; message: string };

/** The ranges and defaults of an import, from core, so the panel does not repeat them. */
export interface DraftOptions {
  defaultCardCount: number;
  cardCount: { min: number; max: number };
  optionsPerCard: { min: number; max: number };
  maxFocusLength: number;
  /** Images and screenshot parts one request carries, at most. */
  maxImages: number;
  maxScreenshots: number;
}

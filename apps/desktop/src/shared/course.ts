// What the window and the main process say to each other about a course run (ADR 034).
import type { CourseOutline, CourseRunState, OutlineItemKind, RobotsInfo } from '@jade/core';

export type CourseOutlineResult =
  | { ok: true; outline: CourseOutline }
  /** The user has not confirmed this site yet (F23). `robots` is information, not a verdict. */
  | { ok: false; reason: 'consent-needed'; domain: string; robots: RobotsInfo; robotsText: string }
  | { ok: false; reason: 'failed'; message: string };

/**
 * The pages the user ticked. Only addresses of the outline the main process read last are
 * taken, with the title and the module it found: the window cannot name a page to load.
 */
export interface CourseStartInput {
  collectionId: string;
  pages: { url: string; kind: OutlineItemKind }[];
  /** The most cards drafted from one lesson. */
  cardsPerLesson: number;
  /** Run the quality check on the drafts of each lesson (ADR 016). */
  checkQuality: boolean;
}

/** The page on show, read as it stands: the main process takes its address from the browser. */
export interface CoursePageStartInput {
  collectionId: string;
  kind: OutlineItemKind;
  cardsPerLesson: number;
  checkQuality: boolean;
  /** For a lesson: the part of the page to draft about, in the user's words. Empty: all of it. */
  focus: string;
}

export type CoursePageStartResult =
  | { ok: true; view: CourseView }
  /** The user has not confirmed this site yet (F23). */
  | { ok: false; reason: 'consent-needed'; domain: string; robots: RobotsInfo; robotsText: string }
  | { ok: false; reason: 'failed'; message: string };

export interface CourseView {
  run: CourseRunState;
  /** True when a run replaced the profile of this collection and the one before can come back. */
  canRestoreProfile: boolean;
}

export type CourseStartResult = { ok: true; view: CourseView } | { ok: false; message: string };

export interface CourseSaveResult {
  /** Cards saved to the collection. */
  savedCount: number;
  /** Drafts left for the user to look at: a check objected to them. */
  waitingCount: number;
  view: CourseView;
}

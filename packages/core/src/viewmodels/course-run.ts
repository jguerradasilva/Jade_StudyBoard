// A course run (MVP 6, ADR 034), without any screen or platform: the pages of a course the user
// ticked are opened one by one in the capture browser and read; the questions the course already
// has become drafts and set the generation profile of the collection; then each lesson is drafted
// with that profile. The apps hand in the browser and the drafter; both run a course through this.
import type { CapturedPage } from '../capture/capture';
import { toPromptText } from '../capture/linearize';
import { OUTLINE_ITEM_KINDS, type OutlineItemKind } from '../capture/outline';
import { isWebUrl } from '../capture/web-url';
import {
  batchQuestionPages,
  describeCourseStyle,
  extractCourseQuestions,
  profileFromCourse,
  type CourseQuestion,
  type DescribedStyle,
} from '../claude/course';
import { COURSE_QUESTIONS_PROMPT_VERSION } from '../claude/prompts/course-v1';
import { domainOf, needsDomainConsent } from '../consent/consent';
import type { DbContext } from '../db/database';
import { getCollection, updateGenerationProfile } from '../db/repositories/collections';
import {
  addDrafts,
  deleteCapture,
  getCapture,
  listDrafts,
  saveCapture,
  setDraftQuality,
} from '../db/repositories/drafts';
import { getSetting, setSetting } from '../db/repositories/settings';
import { coreMessages } from '../i18n/index';
import { LIMITS } from '../schema/common';
import { generationProfileSchema, type GenerationProfile } from '../schema/profile';
import { createDraftTriage } from './draft-triage';
import {
  checkCaptureQuality,
  draftFromCapture,
  type DraftFailure,
  type DraftFailureKind,
  type Drafter,
} from './drafting';
import { createStore, type ReadableStore } from './store';

/** The bounds of a course run (ADR 034). They are rules of the app, not settings. */
export const COURSE_LIMITS = {
  /** Pages one run reads. */
  maxPages: 40,
  /** Time between two page loads. */
  minPauseMs: 5_000,
  /** A lesson with less text than this has nothing to draft from. */
  minLessonChars: 400,
  /** A question page with less text than this holds no question. */
  minQuestionPageChars: 150,
  minCardsPerLesson: 1,
  /** A lesson gets at least this many cards, unless the user's cap is lower. */
  lessonFloorCards: 3,
  maxCardsPerLesson: 10,
  /** About one card for this much lesson text. */
  charsPerCard: 1_200,
} as const;

export interface CoursePlanItem {
  url: string;
  title: string;
  /** The module the page is in, as the outline names it. */
  group: string | null;
  kind: OutlineItemKind;
}

/** What the user chose before starting: the pages, in order, and how to draft. */
export interface CoursePlan {
  collectionId: string;
  /** The course page the outline was read from. Every page of the run is on its site. */
  courseUrl: string;
  courseTitle: string;
  items: CoursePlanItem[];
  /** The most cards drafted from one lesson; for the page on show, the number asked for. */
  cardsPerLesson: number;
  /** Run the quality check on the drafts of each lesson (ADR 016). One more request a lesson. */
  checkQuality: boolean;
  /**
   * The run is about the page on show alone: it is read as it stands, and nothing is loaded.
   * `items` is then that one page.
   */
  readAsShown?: boolean;
  /** What the lessons are drafted about, in the user's words: a part of the page. */
  focus?: string;
}

export type CourseItemStatus =
  /** Not opened yet. */
  | 'waiting'
  /** Being loaded and read. */
  | 'opening'
  /** Read; its questions or its drafts are still to come. */
  | 'read'
  /** A request about this page is running. */
  | 'working'
  /** Its drafts are stored. */
  | 'done'
  /** Nothing to use on the page. `note` says why. */
  | 'skipped'
  /** The page or its request failed. `note` says why. */
  | 'failed';

export interface CourseRunItem extends CoursePlanItem {
  status: CourseItemStatus;
  note: string | null;
  /** The stored capture its drafts belong to. */
  captureId: string | null;
  draftCount: number;
  /** The text read on the page, in characters; zero until it is read. */
  readChars: number;
  /** Of those, the text the page holds but does not show (the back of a card, a closed part). */
  hiddenChars: number;
}

export type CoursePhase =
  | 'idle'
  /** Opening and reading the pages. */
  | 'visiting'
  /** Reading the questions of the course. */
  | 'questions'
  /** Describing their style and setting the profile. */
  | 'style'
  /** Drafting the lessons. */
  | 'drafting'
  | 'finished'
  /** Stopped by the user, or because a page left the site of the course. */
  | 'stopped'
  /** A request failed in a way that would fail for every page (no key, no credit, no network). */
  | 'failed';

export interface CourseRunSummary {
  /** Questions of the course that became drafts. */
  questionsFound: number;
  /** Of those, the ones whose page did not show the answer. */
  unconfirmedCount: number;
  /** Drafts written from the lessons. */
  draftedCount: number;
  /** Drafts of the run that still wait for the user. */
  waitingCount: number;
  /** Of those, the ones a check objected to. */
  weakCount: number;
  /** The captures of the run that still have drafts waiting. */
  captureIds: string[];
  /** True when the run replaced the generation profile of the collection. */
  profileChanged: boolean;
}

export interface CourseRunState {
  phase: CoursePhase;
  collectionId: string | null;
  courseTitle: string;
  items: CourseRunItem[];
  /** Why the run stopped or failed. */
  message: string | null;
  /** Things the user should know that did not stop the run. */
  notes: string[];
  summary: CourseRunSummary;
}

export type CourseOpenResult =
  | { ok: true; url: string }
  /** `stop`: no page can be opened now (the browser is not on show), so the run ends here. */
  | { ok: false; message: string; stop?: boolean };
export type CourseReadResult = { ok: true; capture: CapturedPage } | { ok: false; message: string };

/** The capture browser, as a run uses it. It loads an address and reads a page: nothing else. */
export interface CourseBrowser {
  /** Loads the address and resolves once the page has settled, with the address it ended on. */
  open: (url: string) => Promise<CourseOpenResult>;
  /** Reads the page on show with the extraction script. */
  read: () => Promise<CourseReadResult>;
}

export type CourseStartResult = { ok: true } | { ok: false; message: string };

export interface CourseRun extends ReadableStore<CourseRunState> {
  /** Checks the plan and starts the run. The state says how it goes. */
  start: (plan: CoursePlan) => CourseStartResult;
  /** Stops the run after the step it is on. Drafts already stored stay. */
  stop: () => void;
  /** Resolves when the run that is going, if any, has ended. */
  settled: () => Promise<void>;
  /** Counts the drafts of the last run again, after the user saved or discarded some. */
  refresh: () => void;
  /** Forgets the run that ended, so a new one can be set up. The drafts it stored stay. */
  clear: () => void;
}

const EMPTY_SUMMARY: CourseRunSummary = {
  questionsFound: 0,
  unconfirmedCount: 0,
  draftedCount: 0,
  waitingCount: 0,
  weakCount: 0,
  captureIds: [],
  profileChanged: false,
};

const IDLE: CourseRunState = {
  phase: 'idle',
  collectionId: null,
  courseTitle: '',
  items: [],
  message: null,
  notes: [],
  summary: EMPTY_SUMMARY,
};

/** Failures that would repeat on every page: the run ends instead of trying each one. */
const FATAL: ReadonlySet<DraftFailureKind> = new Set<DraftFailureKind>([
  'missing-key',
  'invalid-key',
  'permission',
  'billing',
  'rate-limit',
  'unavailable',
  'network',
  'busy',
]);

/** How many cards to ask for from a lesson with this much text, up to the user's cap. */
export function cardsForLesson(chars: number, cap: number): number {
  const most = cardsWithinLimits(cap);
  const wanted = Math.round(chars / COURSE_LIMITS.charsPerCard);
  return Math.min(most, Math.max(Math.min(COURSE_LIMITS.lessonFloorCards, most), wanted));
}

/** The number of cards the user chose, held to what one lesson may be asked for. */
function cardsWithinLimits(count: number): number {
  return Math.min(
    COURSE_LIMITS.maxCardsPerLesson,
    Math.max(COURSE_LIMITS.minCardsPerLesson, Math.round(count)),
  );
}

/** The pages of a course under the module each is in, in the order the modules first appear. */
export function groupCoursePages<Page extends { group: string | null }>(
  pages: readonly Page[],
): { name: string | null; pages: Page[] }[] {
  const groups = new Map<string | null, Page[]>();
  for (const page of pages) {
    const group = groups.get(page.group);
    if (group) group.push(page);
    else groups.set(page.group, [page]);
  }
  return [...groups.entries()].map(([name, list]) => ({ name, pages: list }));
}

/**
 * What a run over these pages asks for, for the setup screen: the requests to the model (in the
 * chat mode, the prompts to paste) and the minutes the pauses between pages take. An estimate:
 * many question pages go in more than one request, and a page that is skipped asks nothing.
 */
export function estimateCourseRun(input: {
  lessons: number;
  questionPages: number;
  checkQuality: boolean;
}): { requests: number; minutes: number } {
  const pages = input.lessons + input.questionPages;
  // The questions and their style, then each lesson and, when asked, the check of its drafts.
  const requests = (input.questionPages > 0 ? 2 : 0) + input.lessons * (input.checkQuality ? 2 : 1);
  const minutes = Math.max(
    1,
    Math.ceil((Math.max(0, pages - 1) * COURSE_LIMITS.minPauseMs) / 60_000),
  );
  return { requests, minutes };
}

const previousProfileKey = (collectionId: string) => `device.coursePreviousProfile.${collectionId}`;

/** The profile a course run replaced in this collection, on this device. Null: there is none. */
export function previousCourseProfile(
  context: DbContext,
  collectionId: string,
): GenerationProfile | null {
  return getSetting(context, previousProfileKey(collectionId), generationProfileSchema);
}

/** Puts back the profile a course run replaced. False when there is none to put back. */
export function restoreCourseProfile(context: DbContext, collectionId: string): boolean {
  const previous = previousCourseProfile(context, collectionId);
  if (previous === null || getCollection(context, collectionId) === null) return false;
  updateGenerationProfile(context, collectionId, previous);
  // A setting cannot be empty: a value that is not a profile reads as none.
  setSetting(context, previousProfileKey(collectionId), false);
  return true;
}

export interface QuickSaveResult {
  /** Cards saved to the collection. */
  savedCount: number;
  /** Drafts left waiting for the user: a check objected to them. */
  waitingCount: number;
}

/**
 * The quick triage of a run: in each capture, keeps the drafts nothing objected to and saves
 * them; the others stay as drafts (ADR 034). Nothing is saved without this call.
 */
export function saveClearCourseDrafts(
  context: DbContext,
  captureIds: readonly string[],
): QuickSaveResult {
  let savedCount = 0;
  let waitingCount = 0;
  for (const captureId of captureIds) {
    const triage = createDraftTriage({ context, captureId });
    if (triage.getState().status !== 'open') continue;
    triage.keepAllClear();
    savedCount += triage.saveKept().length;
    const after = triage.getState();
    if (after.status === 'open') waitingCount += after.drafts.length;
  }
  return { savedCount, waitingCount };
}

function lessonText(capture: CapturedPage): string {
  return toPromptText(capture, { includeChrome: false });
}

/** How much text a page held when it was read, and how much of it the page did not show. */
function readSize(capture: CapturedPage): { readChars: number; hiddenChars: number } {
  let readChars = 0;
  let hiddenChars = 0;
  for (const frame of capture.frames) {
    for (const block of frame.blocks) {
      readChars += block.text.length;
      if (block.hidden) hiddenChars += block.text.length;
    }
  }
  return { readChars, hiddenChars };
}

export function createCourseRun(services: {
  context: DbContext;
  drafter: Drafter;
  browser: CourseBrowser;
  /** Waits this many milliseconds. The apps pass a timer; tests pass one that does not wait. */
  wait: (ms: number) => Promise<void>;
}): CourseRun {
  const { context, drafter, browser, wait } = services;
  const store = createStore<CourseRunState>(IDLE);
  /** The run that is going. A stopped run keeps working until its next step and then finds out. */
  let active: { stopped: boolean } | null = null;
  let done: Promise<void> = Promise.resolve();

  const patch = (partial: Partial<CourseRunState>) => {
    store.set({ ...store.getState(), ...partial });
  };
  const patchItem = (index: number, partial: Partial<CourseRunItem>) => {
    const state = store.getState();
    patch({
      items: state.items.map((item, at) => (at === index ? { ...item, ...partial } : item)),
    });
  };

  /** The drafts of the run that are still waiting, counted from the database. */
  function summarize(base: CourseRunSummary, items: readonly CourseRunItem[]): CourseRunSummary {
    const captureIds: string[] = [];
    let waitingCount = 0;
    let weakCount = 0;
    for (const item of items) {
      if (item.captureId === null || getCapture(context, item.captureId) === null) continue;
      const drafts = listDrafts(context, item.captureId);
      if (drafts.length === 0) continue;
      captureIds.push(item.captureId);
      waitingCount += drafts.length;
      weakCount += drafts.filter((draft) => draft.quality?.verdict === 'weak').length;
    }
    return { ...base, captureIds, waitingCount, weakCount };
  }

  const end = (phase: CoursePhase, message: string | null = null) => {
    const state = store.getState();
    patch({ phase, message, summary: summarize(state.summary, state.items) });
  };

  /** Ends the run for a failure that would repeat; says whether it did. */
  function endedBy(failure: DraftFailure): boolean {
    if (failure.kind === 'cancelled') {
      end('stopped', coreMessages().course.stopped);
      return true;
    }
    if (FATAL.has(failure.kind)) {
      end('failed', failure.message);
      return true;
    }
    return false;
  }

  async function run(plan: CoursePlan, token: { stopped: boolean }): Promise<void> {
    const messages = coreMessages().course;
    const domain = domainOf(plan.courseUrl);
    const captures = new Map<number, CapturedPage>();
    const halted = () => token.stopped;

    // 1. The walk: one page at a time, with a pause between two loads.
    for (const [index, item] of plan.items.entries()) {
      if (index > 0) await wait(COURSE_LIMITS.minPauseMs);
      if (halted()) return;
      patchItem(index, { status: 'opening' });
      // The page on show is read as the user left it: what a click of theirs revealed is there.
      if (!plan.readAsShown) {
        const opened = await browser.open(item.url);
        if (halted()) return;
        if (!opened.ok) {
          if (opened.stop) {
            patchItem(index, { status: 'waiting' });
            end('stopped', opened.message);
            return;
          }
          patchItem(index, { status: 'failed', note: opened.message || messages.didNotLoad });
          continue;
        }
        // A page that ends on another site is a sign-in or a paywall: the run goes no further.
        if (domainOf(opened.url) !== domain) {
          patchItem(index, { status: 'failed', note: null });
          end('stopped', messages.leftSite(item.title));
          return;
        }
      }
      const read = await browser.read();
      if (halted()) return;
      if (!read.ok) {
        patchItem(index, { status: 'failed', note: read.message });
        continue;
      }
      // The same, for a page that moved on by script after it had loaded.
      const readUrl = read.capture.url;
      if (readUrl !== null && domainOf(readUrl) !== domain) {
        patchItem(index, { status: 'failed', note: null });
        end('stopped', messages.leftSite(item.title));
        return;
      }
      const chars = lessonText(read.capture).length;
      const size = readSize(read.capture);
      const least =
        item.kind === 'questions'
          ? COURSE_LIMITS.minQuestionPageChars
          : COURSE_LIMITS.minLessonChars;
      if (chars < least) {
        patchItem(index, { status: 'skipped', note: messages.littleText, ...size });
        continue;
      }
      captures.set(index, read.capture);
      patchItem(index, { status: 'read', ...size });
    }

    // 2. The questions the course already has, as drafts of their pages.
    const questionIndexes = plan.items
      .map((item, index) => (item.kind === 'questions' && captures.has(index) ? index : -1))
      .filter((index) => index >= 0);
    const found: CourseQuestion[] = [];
    if (questionIndexes.length > 0) {
      patch({ phase: 'questions' });
      const pages = questionIndexes.flatMap((index) => {
        const capture = captures.get(index);
        return capture ? [capture] : [];
      });
      for (const batch of batchQuestionPages(pages)) {
        const itemIndexes = batch.flatMap((at) => {
          const index = questionIndexes[at];
          return index === undefined ? [] : [index];
        });
        for (const index of itemIndexes) patchItem(index, { status: 'working' });
        const collection = getCollection(context, plan.collectionId);
        if (!collection) throw new Error('the collection of the run is gone');
        const asked = await drafter.ask((api, { signal, model }) =>
          extractCourseQuestions(api, {
            pages: batch.flatMap((at) => {
              const page = pages[at];
              return page ? [page] : [];
            }),
            // The generation profile of the collection goes in every request (F4).
            profile: collection.generationProfile,
            model,
            signal,
          }),
        );
        if (halted()) return;
        if (!asked.ok) {
          for (const index of itemIndexes) {
            patchItem(index, { status: 'failed', note: asked.message });
          }
          if (endedBy(asked)) return;
          continue;
        }
        itemIndexes.forEach((index, position) => {
          const capture = captures.get(index);
          const questions = asked.result.questions.filter((question) => question.page === position);
          if (!capture || questions.length === 0) {
            patchItem(index, { status: 'skipped', note: messages.noQuestions });
            return;
          }
          const stored = saveCapture(context, { collectionId: plan.collectionId, capture });
          try {
            const drafts = addDrafts(
              context,
              stored.id,
              questions.map((question) => question.card),
            );
            drafts.forEach((draft, at) => {
              if (questions[at]?.answerShown === false) {
                setDraftQuality(context, draft.id, {
                  verdict: 'weak',
                  problems: [messages.answerNotShown],
                  promptVersion: COURSE_QUESTIONS_PROMPT_VERSION,
                });
              }
            });
          } catch (error) {
            deleteCapture(context, stored.id);
            throw error;
          }
          found.push(...questions);
          patchItem(index, {
            status: 'done',
            captureId: stored.id,
            draftCount: questions.length,
          });
        });
        const state = store.getState();
        patch({
          summary: {
            ...state.summary,
            questionsFound: found.length,
            unconfirmedCount: found.filter((question) => !question.answerShown).length,
          },
        });
      }
    }

    // 3. Their style, into the profile of the collection.
    if (found.length > 0) {
      patch({ phase: 'style' });
      const collection = getCollection(context, plan.collectionId);
      if (!collection) throw new Error('the collection of the run is gone');
      const moduleNames = [
        ...new Set(plan.items.flatMap((item) => (item.group === null ? [] : [item.group]))),
      ];
      const asked = await drafter.ask((api, { signal, model }) =>
        describeCourseStyle(api, {
          courseTitle: plan.courseTitle,
          moduleNames,
          questions: found,
          profile: collection.generationProfile,
          model,
          signal,
        }),
      );
      if (halted()) return;
      let style: DescribedStyle | null = null;
      if (asked.ok) style = asked.result.style;
      else if (endedBy(asked)) return;
      else patch({ notes: [...store.getState().notes, messages.styleNotDescribed] });

      const next = profileFromCourse({
        current: collection.generationProfile,
        questions: found,
        style,
      });
      if (JSON.stringify(next) !== JSON.stringify(collection.generationProfile)) {
        // Kept on this device, so the summary of the run can put it back.
        setSetting(context, previousProfileKey(plan.collectionId), collection.generationProfile);
        updateGenerationProfile(context, plan.collectionId, next);
        patch({ summary: { ...store.getState().summary, profileChanged: true } });
      }
    }

    // 4. The lessons, drafted with the profile as it is now.
    const lessonIndexes = plan.items
      .map((item, index) => (item.kind === 'lesson' && captures.has(index) ? index : -1))
      .filter((index) => index >= 0);
    if (lessonIndexes.length > 0) patch({ phase: 'drafting' });
    for (const index of lessonIndexes) {
      const capture = captures.get(index);
      const collection = getCollection(context, plan.collectionId);
      if (!capture) continue;
      if (!collection) throw new Error('the collection of the run is gone');
      patchItem(index, { status: 'working' });
      const drafted = await draftFromCapture(context, drafter, {
        collectionId: plan.collectionId,
        capture,
        // A run drafts from the text of a lesson only (ADR 034).
        images: [],
        screenshots: [],
        includeChrome: false,
        settings: {
          // For the page on show the user names the number; for the pages of a list, the most.
          cardCount: plan.readAsShown
            ? cardsWithinLimits(plan.cardsPerLesson)
            : cardsForLesson(lessonText(capture).length, plan.cardsPerLesson),
          optionsPerCard: collection.generationProfile.defaultOptionsPerCard,
          ...(plan.focus ? { focus: plan.focus } : {}),
        },
      });
      // A lesson whose drafts came in is kept, even when the run was stopped meanwhile.
      if (!drafted.ok) {
        if (halted()) return;
        patchItem(index, { status: 'failed', note: drafted.message });
        if (endedBy(drafted)) return;
        continue;
      }
      patchItem(index, {
        status: 'done',
        captureId: drafted.captureId,
        draftCount: drafted.draftCount,
      });
      const state = store.getState();
      patch({
        summary: {
          ...state.summary,
          draftedCount: state.summary.draftedCount + drafted.draftCount,
        },
      });
      if (halted()) return;
      if (plan.checkQuality) {
        const checked = await checkCaptureQuality(context, drafter, drafted.captureId);
        if (halted()) return;
        // The verdicts are advice: a check that fails leaves the drafts as they are.
        if (!checked.ok && endedBy(checked)) return;
      }
    }
    end('finished');
  }

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    settled: () => done,

    start(plan) {
      const messages = coreMessages().course;
      if (active) return { ok: false, message: messages.busy };
      const domain = domainOf(plan.courseUrl);
      if (domain === null) return { ok: false, message: messages.otherSite };
      if (needsDomainConsent(context, plan.courseUrl)) {
        return { ok: false, message: messages.needsConsent };
      }
      if (!getCollection(context, plan.collectionId)) {
        return { ok: false, message: coreMessages().drafting.draftClosed };
      }
      // One visit per page, whatever the screen sent.
      const seen = new Set<string>();
      const items = plan.items.filter((item) => {
        if (seen.has(item.url)) return false;
        seen.add(item.url);
        return true;
      });
      if (items.length === 0) return { ok: false, message: messages.noPages };
      if (plan.readAsShown && items.length !== 1) return { ok: false, message: messages.noPages };
      if (items.length > COURSE_LIMITS.maxPages) {
        return { ok: false, message: messages.tooManyPages(COURSE_LIMITS.maxPages) };
      }
      const allowed = items.every(
        (item) =>
          isWebUrl(item.url) &&
          domainOf(item.url) === domain &&
          OUTLINE_ITEM_KINDS.includes(item.kind),
      );
      if (!allowed) return { ok: false, message: messages.otherSite };

      const focus = plan.focus?.trim().slice(0, LIMITS.maxFocusLength);
      const checked: CoursePlan = {
        ...plan,
        focus: focus === '' ? undefined : focus,
        items: items.map((item) => ({
          url: item.url,
          title: item.title.trim().slice(0, LIMITS.maxSectionLength) || item.url,
          group: item.group?.trim().slice(0, LIMITS.maxSectionLength) || null,
          kind: item.kind,
        })),
      };
      const token = { stopped: false };
      active = token;
      store.set({
        ...IDLE,
        phase: 'visiting',
        collectionId: plan.collectionId,
        courseTitle: plan.courseTitle,
        items: checked.items.map((item) => ({
          ...item,
          status: 'waiting',
          note: null,
          captureId: null,
          draftCount: 0,
          readChars: 0,
          hiddenChars: 0,
        })),
      });
      done = run(checked, token)
        .catch((error: unknown) => {
          if (!token.stopped) end('failed', error instanceof Error ? error.message : String(error));
        })
        .finally(() => {
          if (active === token) active = null;
          if (!token.stopped) return;
          // What the run was doing when it was stopped is undone on the screen, and the drafts
          // that still came in are counted.
          const state = store.getState();
          const items = state.items.map((item) =>
            item.status === 'opening' || item.status === 'working'
              ? { ...item, status: 'waiting' as const }
              : item,
          );
          patch({ items, summary: summarize(state.summary, items) });
        });
      return { ok: true };
    },

    stop() {
      if (!active || active.stopped) return;
      active.stopped = true;
      // Ends the request that is running, and takes back a prompt waiting in the chat mode.
      drafter.cancel();
      end('stopped', coreMessages().course.stopped);
    },

    refresh() {
      const state = store.getState();
      if (active || state.phase === 'idle') return;
      patch({ summary: summarize(state.summary, state.items) });
    },

    clear() {
      if (active) return;
      store.set(IDLE);
    },
  };
}

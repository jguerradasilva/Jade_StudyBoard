// The exam simulation (MVP 4, ADR 027), without any screen: a fixed set of questions drawn from
// the chosen collections, answered against the clock with no feedback until the end, then a
// score. Both apps render this state and call these actions, so they behave the same.
//
// A simulation never rates a card: nothing here writes a review log, so the schedule of the
// cards is the same after it as before.
import type { DbContext } from '../db/database';
import { countCardsByCollection, listCards } from '../db/repositories/cards';
import { listCollections } from '../db/repositories/collections';
import { appendStudyLog, listStudyLogs } from '../db/repositories/study';
import type { RandomSource } from '../ports';
import type { Card, Source } from '../schema/card';
import type { Media } from '../schema/media';
import { STUDY_LIMITS, type ExamAnswer } from '../schema/study';
import { createDomainFinder } from './readiness';
import type { ReviewOption } from './review-session';
import { sampled, shuffled } from './shuffle';
import { createStore, type ReadableStore } from './store';

export const EXAM_DEFAULTS = {
  questionCount: 20,
  /** Suggested time: this many seconds per question, rounded up to five minutes. */
  secondsPerQuestion: 90,
  passPercent: 70,
} as const;

export interface ExamSettings {
  /** The collections the questions are drawn from. */
  collectionIds: readonly string[];
  /** How many questions. Fewer are asked when the collections hold fewer cards. */
  questionCount: number;
  /** Null for no time limit. */
  timeLimitMinutes: number | null;
  /** The share of right answers that passes, from 1 to 100. Null for no mark. */
  passPercent: number | null;
}

export interface ExamSetupCollection {
  id: string;
  name: string;
  cards: number;
}

/** What the set-up screen offers: the collections that have cards, with how many. */
export function getExamSetup(context: DbContext): { collections: ExamSetupCollection[] } {
  const counts = countCardsByCollection(context);
  return {
    collections: listCollections(context)
      .map((collection) => ({
        id: collection.id,
        name: collection.name,
        cards: counts.get(collection.id) ?? 0,
      }))
      .filter((collection) => collection.cards > 0),
  };
}

/** The time suggested for a number of questions, in minutes. */
export function suggestedExamMinutes(questionCount: number): number {
  const minutes = (questionCount * EXAM_DEFAULTS.secondsPerQuestion) / 60;
  return Math.max(5, Math.ceil(minutes / 5) * 5);
}

/** A length of time as a clock: `4:05`, `1:02:09`. */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return hours > 0
    ? `${String(hours)}:${two(minutes)}:${two(seconds % 60)}`
    : `${String(minutes)}:${two(seconds % 60)}`;
}

export interface ExamQuestion {
  cardId: string;
  question: string;
  /** What plays with the question (ADR 030), or null. */
  media: Media | null;
  /** In the order shown: shuffled once, when the simulation starts. */
  options: { id: string; text: string }[];
  /** How many options are correct. With more than one, the user picks that many. */
  answerCount: number;
  selectedOptionIds: string[];
  /** Marked by the user to come back to. */
  flagged: boolean;
}

export interface ExamQuestionResult {
  cardId: string;
  question: string;
  media: Media | null;
  /** In the order they were shown, marked as in a review after the answer. */
  options: ReviewOption[];
  selectedOptionIds: string[];
  /** Every correct option chosen and nothing else. A blank question is not correct. */
  correct: boolean;
  answered: boolean;
  flagged: boolean;
  explanation: string;
  explanationMedia: Media | null;
  source: Source;
  domain: string | null;
}

export interface ExamDomainScore {
  /** Null for the questions of no exam domain. */
  name: string | null;
  total: number;
  correct: number;
}

export interface ExamResult {
  total: number;
  correct: number;
  wrong: number;
  blank: number;
  /** Right answers out of all questions, from 0 to 100, rounded. */
  percent: number;
  passPercent: number | null;
  /** Null when no pass mark was set. */
  passed: boolean | null;
  endedBy: 'user' | 'time';
  durationSeconds: number;
  /** By exam domain, in order of first appearance. Empty when no question has a domain. */
  domains: ExamDomainScore[];
  questions: ExamQuestionResult[];
}

export interface ExamState {
  phase: 'running' | 'finished';
  questions: ExamQuestion[];
  /** The question on screen, from 0. */
  index: number;
  /** True while the list of all questions is on screen instead of one question. */
  overview: boolean;
  answered: number;
  flagged: number;
  timeLimitMinutes: number | null;
  /** When the time runs out, as a timestamp. Null with no limit. */
  deadline: string | null;
  /** Seconds left when this state was made. Null with no limit. */
  remainingSeconds: number | null;
  /** Set once the simulation is finished. */
  result: ExamResult | null;
}

export interface ExamSessionOptions {
  context: DbContext;
  /** Where the draw and the shuffles get their randomness. Tests pass a fixed source. */
  random: RandomSource;
  /** The id of this device, recorded on the result. */
  deviceId: string;
  settings: ExamSettings;
}

export interface ExamSession extends ReadableStore<ExamState> {
  /**
   * Chooses an option of the question on screen. With one answer, the choice replaces the
   * previous one and choosing it again clears it. With several, it selects or unselects, never
   * more than the question's answer count. The answer can change until the end.
   */
  selectOption(optionId: string): void;
  /** Marks or unmarks the question on screen to come back to. */
  toggleFlag(): void;
  next(): void;
  previous(): void;
  /** Shows one question, by position from 0, and leaves the overview. */
  goTo(index: number): void;
  /** Shows the list of all questions, with what is answered and flagged. */
  openOverview(): void;
  closeOverview(): void;
  /**
   * Ends the simulation when the time is over. The apps call it while the clock runs; every
   * other action checks the time too, so no answer is taken after the deadline.
   */
  tick(): void;
  /** Ends the simulation now, scores it and records the result. */
  finish(): void;
}

interface Drawn {
  card: Card;
  options: { id: string; text: string }[];
  domain: string | null;
}

/** Thrown when the chosen collections hold no cards. */
export class ExamHasNoCardsError extends Error {
  constructor() {
    super('The chosen collections have no cards.');
    this.name = 'ExamHasNoCardsError';
  }
}

function clampCount(value: number): number {
  if (!Number.isFinite(value)) return EXAM_DEFAULTS.questionCount;
  return Math.max(1, Math.min(Math.floor(value), STUDY_LIMITS.maxExamQuestions));
}

function clampMinutes(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.max(1, Math.min(Math.floor(value), STUDY_LIMITS.maxExamMinutes));
}

function clampPercent(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return Math.max(1, Math.min(Math.floor(value), 100));
}

function isCorrect(card: Card, chosen: readonly string[]): boolean {
  const correct = new Set(card.correctOptionIds);
  return chosen.length === correct.size && chosen.every((id) => correct.has(id));
}

/**
 * Starts a simulation: draws the questions and starts the clock. Throws `ExamHasNoCardsError`
 * when there is nothing to ask. The questions are copied as they are now, so an edit or a sync
 * during the simulation does not change it.
 */
export function createExamSession(options: ExamSessionOptions): ExamSession {
  const { context, random, deviceId } = options;
  const timeLimitMinutes = clampMinutes(options.settings.timeLimitMinutes);
  const passPercent = clampPercent(options.settings.passPercent);

  const known = new Map(listCollections(context).map((collection) => [collection.id, collection]));
  const collectionIds = [...new Set(options.settings.collectionIds)]
    .filter((id) => known.has(id))
    .slice(0, 100);
  const pool = collectionIds.flatMap((id) => {
    const domains = known.get(id)?.generationProfile.examDomains ?? [];
    const domainOf = createDomainFinder(domains);
    return listCards(context, id).map((card) => {
      const position = domainOf(card.tags);
      return { card, domain: position === undefined ? null : (domains[position] ?? null) };
    });
  });
  if (pool.length === 0) throw new ExamHasNoCardsError();

  const drawn: Drawn[] = sampled(pool, clampCount(options.settings.questionCount), random).map(
    (entry) => ({
      ...entry,
      options: shuffled(entry.card.options, random).map(({ id, text }) => ({ id, text })),
    }),
  );

  const startedAt = context.clock.now();
  const deadline =
    timeLimitMinutes === null ? null : new Date(startedAt.getTime() + timeLimitMinutes * 60_000);

  const secondsLeft = (): number | null =>
    deadline === null
      ? null
      : Math.max(0, Math.ceil((deadline.getTime() - context.clock.now().getTime()) / 1000));

  function withCounts(state: ExamState): ExamState {
    return {
      ...state,
      answered: state.questions.filter((question) => question.selectedOptionIds.length > 0).length,
      flagged: state.questions.filter((question) => question.flagged).length,
      remainingSeconds: secondsLeft(),
    };
  }

  const store = createStore<ExamState>(
    withCounts({
      phase: 'running',
      questions: drawn.map(({ card, options: shown }) => ({
        cardId: card.id,
        question: card.question,
        media: card.media.question,
        options: shown,
        answerCount: card.correctOptionIds.length,
        selectedOptionIds: [],
        flagged: false,
      })),
      index: 0,
      overview: false,
      answered: 0,
      flagged: 0,
      timeLimitMinutes,
      deadline: deadline?.toISOString() ?? null,
      remainingSeconds: null,
      result: null,
    }),
  );

  function end(endedBy: 'user' | 'time'): void {
    const state = store.getState();
    if (state.phase !== 'running') return;
    const now = context.clock.now();
    // An end by the clock counts the whole time, however late the app noticed.
    const endedAt = endedBy === 'time' && deadline ? deadline : now;

    const questions: ExamQuestionResult[] = drawn.map(({ card, options: shown, domain }, at) => {
      const asked = state.questions[at];
      const chosen = asked?.selectedOptionIds ?? [];
      const correct = new Set(card.correctOptionIds);
      return {
        cardId: card.id,
        question: card.question,
        media: card.media.question,
        options: shown.map((option) => ({
          ...option,
          mark: correct.has(option.id) ? 'correct' : chosen.includes(option.id) ? 'wrong' : 'none',
        })),
        selectedOptionIds: chosen,
        correct: isCorrect(card, chosen),
        answered: chosen.length > 0,
        flagged: asked?.flagged ?? false,
        explanation: card.explanation,
        explanationMedia: card.media.explanation,
        source: card.source,
        domain,
      };
    });

    const total = questions.length;
    const right = questions.filter((question) => question.correct).length;
    const blank = questions.filter((question) => !question.answered).length;
    const byDomain = new Map<string | null, ExamDomainScore>();
    for (const question of questions) {
      const score = byDomain.get(question.domain) ?? {
        name: question.domain,
        total: 0,
        correct: 0,
      };
      score.total += 1;
      if (question.correct) score.correct += 1;
      byDomain.set(question.domain, score);
    }
    const domains = [...byDomain.values()];

    const answers: ExamAnswer[] = questions.map((question) => ({
      cardId: question.cardId,
      chosen: question.selectedOptionIds,
      correct: question.correct,
      domain: question.domain,
    }));
    appendStudyLog(context, {
      kind: 'exam',
      deviceId,
      at: endedAt.toISOString(),
      data: {
        startedAt: startedAt.toISOString(),
        collectionIds,
        timeLimitMinutes,
        passPercent,
        endedBy,
        answers,
      },
    });

    store.set({
      ...withCounts(state),
      phase: 'finished',
      overview: false,
      remainingSeconds: deadline === null ? null : endedBy === 'time' ? 0 : secondsLeft(),
      result: {
        total,
        correct: right,
        wrong: total - right - blank,
        blank,
        percent: Math.round((right / total) * 100),
        passPercent,
        passed: passPercent === null ? null : right * 100 >= passPercent * total,
        endedBy,
        durationSeconds: Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)),
        domains: domains.some((domain) => domain.name !== null) ? domains : [],
        questions,
      },
    });
  }

  /** True while answers are still taken. Ends the simulation when the time is over. */
  function running(): boolean {
    if (store.getState().phase !== 'running') return false;
    if (deadline !== null && context.clock.now().getTime() >= deadline.getTime()) {
      end('time');
      return false;
    }
    return true;
  }

  function change(update: (state: ExamState) => ExamState): void {
    if (!running()) return;
    store.set(withCounts(update(store.getState())));
  }

  function changeQuestion(update: (question: ExamQuestion) => ExamQuestion): void {
    change((state) => ({
      ...state,
      questions: state.questions.map((question, at) =>
        at === state.index ? update(question) : question,
      ),
    }));
  }

  const lastIndex = drawn.length - 1;
  const show = (index: number) => {
    change((state) => ({
      ...state,
      overview: false,
      index: Math.max(0, Math.min(Math.floor(index), lastIndex)),
    }));
  };

  return {
    getState: store.getState,
    subscribe: store.subscribe,

    selectOption(optionId) {
      changeQuestion((question) => {
        if (!question.options.some((option) => option.id === optionId)) return question;
        const selected = question.selectedOptionIds;
        if (selected.includes(optionId)) {
          return { ...question, selectedOptionIds: selected.filter((id) => id !== optionId) };
        }
        if (question.answerCount <= 1) return { ...question, selectedOptionIds: [optionId] };
        if (selected.length >= question.answerCount) return question;
        return { ...question, selectedOptionIds: [...selected, optionId] };
      });
    },

    toggleFlag() {
      changeQuestion((question) => ({ ...question, flagged: !question.flagged }));
    },

    next() {
      show(store.getState().index + 1);
    },

    previous() {
      show(store.getState().index - 1);
    },

    goTo(index) {
      if (Number.isFinite(index)) show(index);
    },

    openOverview() {
      change((state) => ({ ...state, overview: true }));
    },

    closeOverview() {
      change((state) => ({ ...state, overview: false }));
    },

    tick() {
      if (running()) store.set(withCounts(store.getState()));
    },

    finish() {
      if (running()) end('user');
    },
  };
}

export interface ExamSummary {
  id: string;
  /** When the simulation ended. */
  at: string;
  total: number;
  correct: number;
  percent: number;
  passPercent: number | null;
  passed: boolean | null;
  endedBy: 'user' | 'time';
  durationSeconds: number;
  timeLimitMinutes: number | null;
  /** The collections it drew from that still exist, by name. */
  collectionNames: string[];
}

/** The finished simulations of every device, newest first. */
export function listExamResults(context: DbContext): ExamSummary[] {
  const names = new Map(
    listCollections(context).map((collection) => [collection.id, collection.name]),
  );
  return listStudyLogs(context, 'exam')
    .map((log) => {
      const total = log.data.answers.length;
      const correct = log.data.answers.filter((answer) => answer.correct).length;
      const { passPercent } = log.data;
      const seconds = (new Date(log.at).getTime() - new Date(log.data.startedAt).getTime()) / 1000;
      return {
        id: log.id,
        at: log.at,
        total,
        correct,
        percent: Math.round((correct / total) * 100),
        passPercent,
        passed: passPercent === null ? null : correct * 100 >= passPercent * total,
        endedBy: log.data.endedBy,
        durationSeconds: Math.max(0, Math.round(seconds)),
        timeLimitMinutes: log.data.timeLimitMinutes,
        collectionNames: log.data.collectionIds
          .map((id) => names.get(id))
          .filter((name) => name !== undefined),
      };
    })
    .reverse();
}

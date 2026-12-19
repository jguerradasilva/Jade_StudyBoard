import { describe, expect, it } from 'vitest';

import { createCards } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { listStudyLogs } from '../db/repositories/study';
import * as tables from '../db/schema';
import type { CardContent } from '../schema/card';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase, createTestRandom } from '../testing/db';
import { ulid } from '../testing/fixtures';
import {
  createExamSession,
  ExamHasNoCardsError,
  getExamSetup,
  listExamResults,
  suggestedExamMinutes,
  type ExamSettings,
} from './exam';
import { sampled } from './shuffle';

const DEVICE = `dev_${ulid(1)}`;

function content(number: number, tags: string[] = [], correct = ['a']): CardContent {
  return {
    question: `Question ${String(number)}?`,
    options: [
      { id: 'a', text: 'Alpha' },
      { id: 'b', text: 'Beta' },
      { id: 'c', text: 'Gamma' },
      { id: 'd', text: 'Delta' },
    ],
    correctOptionIds: correct,
    explanation: `Because of ${String(number)}.`,
    source: { url: null, section: '', excerpt: `Excerpt ${String(number)}.` },
    tags,
  };
}

function setup(cardCount = 6) {
  const test = createTestDatabase();
  const collection = createCollection(test.context, {
    name: 'Architect',
    generationProfile: { ...DEFAULT_GENERATION_PROFILE, examDomains: ['Caching', 'Tools'] },
  });
  createCards(
    test.context,
    collection.id,
    Array.from({ length: cardCount }, (_unused, index) =>
      content(index + 1, [index % 2 === 0 ? 'caching' : 'tools']),
    ),
  );
  const start = (settings: Partial<ExamSettings> = {}) =>
    createExamSession({
      context: test.context,
      random: createTestRandom(),
      deviceId: DEVICE,
      settings: {
        collectionIds: [collection.id],
        questionCount: 4,
        timeLimitMinutes: 10,
        passPercent: 70,
        ...settings,
      },
    });
  return { ...test, collection, start };
}

describe('sampled', () => {
  it('picks the count asked for, without repeats, and leaves the list as it was', () => {
    const items = Array.from({ length: 500 }, (_unused, index) => index);
    const picked = sampled(items, 40, createTestRandom());
    expect(picked).toHaveLength(40);
    expect(new Set(picked).size).toBe(40);
    expect(items[0]).toBe(0);
    expect(sampled(items, 900, createTestRandom())).toHaveLength(500);
    expect(sampled(items, 0, createTestRandom())).toEqual([]);
  });
});

describe('exam set-up', () => {
  it('offers the collections that have cards', () => {
    const { context, collection } = setup(3);
    createCollection(context, { name: 'Empty' });
    expect(getExamSetup(context).collections).toEqual([
      { id: collection.id, name: 'Architect', cards: 3 },
    ]);
  });

  it('suggests a round time for a number of questions', () => {
    expect(suggestedExamMinutes(20)).toBe(30);
    expect(suggestedExamMinutes(1)).toBe(5);
    expect(suggestedExamMinutes(65)).toBe(100);
  });

  it('refuses to start with nothing to ask', () => {
    const { context, start } = setup(0);
    expect(() => start()).toThrow(ExamHasNoCardsError);
    expect(() => start({ collectionIds: [`col_${ulid(404)}`] })).toThrow(ExamHasNoCardsError);
    expect(listStudyLogs(context, 'exam')).toEqual([]);
  });
});

describe('exam session (ADR 027)', () => {
  it('asks the number of questions set, each card once, and no more than there are', () => {
    const { start } = setup(6);
    const state = start().getState();
    expect(state.phase).toBe('running');
    expect(state.questions).toHaveLength(4);
    expect(new Set(state.questions.map((question) => question.cardId)).size).toBe(4);
    expect(state.remainingSeconds).toBe(600);
    expect(start({ questionCount: 50 }).getState().questions).toHaveLength(6);
  });

  it('lets the answer change, moves between questions and counts what is answered and flagged', () => {
    const session = setup().start();
    session.selectOption('b');
    session.selectOption('c');
    expect(session.getState().questions[0]?.selectedOptionIds).toEqual(['c']);
    session.selectOption('c');
    expect(session.getState().questions[0]?.selectedOptionIds).toEqual([]);
    session.selectOption('zzz');
    session.selectOption('a');
    session.toggleFlag();
    session.next();
    session.next();
    session.previous();
    expect(session.getState().index).toBe(1);
    session.goTo(99);
    expect(session.getState().index).toBe(3);
    session.next();
    expect(session.getState().index).toBe(3);
    session.openOverview();
    expect(session.getState()).toMatchObject({ overview: true, answered: 1, flagged: 1 });
    session.goTo(0);
    expect(session.getState()).toMatchObject({ overview: false, index: 0 });
    // No feedback before the end.
    expect(session.getState().result).toBeNull();
  });

  it('takes as many options as a question with several answers has', () => {
    const { context, collection } = setup(0);
    createCards(context, collection.id, [content(1, [], ['a', 'c'])]);
    const session = createExamSession({
      context,
      random: createTestRandom(),
      deviceId: DEVICE,
      settings: {
        collectionIds: [collection.id],
        questionCount: 1,
        timeLimitMinutes: null,
        passPercent: null,
      },
    });
    session.selectOption('a');
    session.selectOption('b');
    session.selectOption('c');
    expect(session.getState().questions[0]?.selectedOptionIds).toEqual(['a', 'b']);
    session.selectOption('b');
    session.selectOption('c');
    session.finish();
    const result = session.getState().result;
    expect(result).toMatchObject({ total: 1, correct: 1, percent: 100, passed: null });
    expect(session.getState().deadline).toBeNull();
  });

  it('scores at the end, by domain, and records the result without touching the schedule', () => {
    const { context, clock, start } = setup(6);
    const session = start();
    const [first, second, third] = session.getState().questions;
    if (!first || !second || !third) throw new Error('questions were not drawn');
    session.selectOption('a');
    session.next();
    session.selectOption('b');
    session.next();
    session.selectOption('a');
    session.toggleFlag();
    clock.advance(95_000);
    session.finish();

    const state = session.getState();
    expect(state.phase).toBe('finished');
    expect(state.result).toMatchObject({
      total: 4,
      correct: 2,
      wrong: 1,
      blank: 1,
      percent: 50,
      passPercent: 70,
      passed: false,
      endedBy: 'user',
      durationSeconds: 95,
    });
    const result = state.result;
    expect(result?.domains.reduce((sum, domain) => sum + domain.total, 0)).toBe(4);
    expect(result?.domains.map((domain) => domain.name).sort()).toEqual(['Caching', 'Tools']);
    const wrong = result?.questions[1];
    expect(wrong?.options.find((option) => option.id === 'b')?.mark).toBe('wrong');
    expect(wrong?.options.find((option) => option.id === 'a')?.mark).toBe('correct');
    expect(wrong?.explanation).toMatch(/^Because of/);
    expect(result?.questions[2]?.flagged).toBe(true);
    expect(result?.questions[3]?.answered).toBe(false);

    const [log] = listStudyLogs(context, 'exam');
    expect(log?.deviceId).toBe(DEVICE);
    expect(log?.data.answers.map((answer) => answer.correct)).toEqual([true, false, true, false]);
    expect(log?.data.answers[1]?.chosen).toEqual(['b']);
    // A simulation is not a review: no log, no schedule.
    expect(context.db.select().from(tables.reviewLogs).all()).toEqual([]);
    expect(context.db.select().from(tables.cardState).all()).toEqual([]);

    // Nothing changes after the end.
    session.selectOption('a');
    session.finish();
    expect(session.getState()).toBe(state);
    expect(listStudyLogs(context, 'exam')).toHaveLength(1);
  });

  it('ends by itself when the time is over and takes no answer after it', () => {
    const { context, clock, start } = setup(6);
    const session = start({ timeLimitMinutes: 1, questionCount: 2 });
    session.selectOption('a');
    clock.advance(30_000);
    session.tick();
    expect(session.getState()).toMatchObject({ phase: 'running', remainingSeconds: 30 });

    clock.advance(45_000);
    session.next();
    session.selectOption('a');
    const state = session.getState();
    expect(state.phase).toBe('finished');
    expect(state.index).toBe(0);
    expect(state.result).toMatchObject({
      endedBy: 'time',
      correct: 1,
      blank: 1,
      durationSeconds: 60,
    });
    expect(state.remainingSeconds).toBe(0);
    expect(listStudyLogs(context, 'exam')).toHaveLength(1);
  });

  it('lists the finished simulations, newest first', () => {
    const { context, clock, start } = setup(6);
    const first = start({ questionCount: 2, passPercent: null });
    first.selectOption('a');
    clock.advance(10_000);
    first.finish();
    clock.advance(3_600_000);
    const second = start({ questionCount: 2, passPercent: 50 });
    second.selectOption('a');
    second.next();
    second.selectOption('a');
    clock.advance(20_000);
    second.finish();

    expect(listExamResults(context)).toMatchObject([
      { total: 2, correct: 2, percent: 100, passed: true, durationSeconds: 20 },
      { total: 2, correct: 1, percent: 50, passed: null, durationSeconds: 10 },
    ]);
    expect(listExamResults(context)[0]?.collectionNames).toEqual(['Architect']);
  });
});

import { describe, expect, it } from 'vitest';

import { captureFromText, type CapturedPage } from '../capture/capture';
import { ClaudeError } from '../claude/errors';
import { confirmDomainConsent } from '../consent/consent';
import { listCards } from '../db/repositories/cards';
import { createCollection, getCollection } from '../db/repositories/collections';
import { listDrafts } from '../db/repositories/drafts';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';
import { createTestDatabase } from '../testing/db';
import { createFakeClaudeApi, makeResponse } from '../testing/fake-claude';
import {
  cardsForLesson,
  COURSE_LIMITS,
  estimateCourseRun,
  groupCoursePages,
  createCourseRun,
  previousCourseProfile,
  restoreCourseProfile,
  saveClearCourseDrafts,
  type CourseBrowser,
  type CoursePlan,
  type CoursePlanItem,
} from './course-run';
import { createDrafter } from './drafting';

const SITE = 'https://learn.example.com/course';

const LESSON_1 = [
  'Memory of a fact fades over time unless the fact is recalled again.',
  'The forgetting curve describes how the chance of recalling a fact drops as days pass without a review.',
  'Each successful recall makes the memory more stable, so the next review can wait longer.',
  'Stability is the number of days it takes for the chance of recall to fall to ninety percent.',
  'Difficulty describes how hard a card is for one person, and a hard card gains stability slowly.',
].join('\n\n');
const LESSON_2 = [
  'A review log records the rating you gave and the time of the review.',
  'The scheduler never needs anything else to rebuild the state of a card from its history.',
  'Rating a card Again sends it back to a short relearning step before it returns.',
  'Rating it Easy lengthens the next interval more than rating it Good does.',
  'Two devices that hold the same logs always agree on when a card is due for review.',
].join('\n\n');
const QUIZ = [
  'Question 1. What does a review log record?',
  'The rating you gave and the time of the review',
  'Only the text of the card',
  'Correct: the rating you gave and the time of the review.',
  'Question 2. A learner rates a card Again. What happens to the card next?',
  'It goes back to a short relearning step',
  'It is deleted from the collection',
].join('\n\n');

function pageOf(url: string, title: string, text: string): CapturedPage {
  const captured = captureFromText({ text, capturedAt: '2026-12-21T09:00:00.000Z', title });
  if (!captured.ok) throw new Error(captured.error);
  return { ...captured.capture, kind: 'page', url };
}

const PAGES: Record<string, CapturedPage> = {
  [`${SITE}/lesson-1`]: pageOf(`${SITE}/lesson-1`, 'Why we forget', LESSON_1),
  [`${SITE}/lesson-2`]: pageOf(`${SITE}/lesson-2`, 'Review logs', LESSON_2),
  [`${SITE}/quiz`]: pageOf(`${SITE}/quiz`, 'Module quiz', QUIZ),
  [`${SITE}/video`]: pageOf(`${SITE}/video`, 'Welcome video', 'Press play to watch.'),
};

const item = (path: string, title: string, kind: CoursePlanItem['kind'] = 'lesson') => ({
  url: `${SITE}/${path}`,
  title,
  group: 'Module 1: Memory',
  kind,
});

const FOUR = ['a', 'b', 'c', 'd'];

function courseQuestion(question: string, excerpt: string, answerShown: boolean) {
  return {
    page: 1,
    question,
    options: FOUR.map((id) => ({ id, text: `${question} answer ${id}` })),
    correctOptionIds: ['a'],
    answerShown,
    explanation: 'The page says so.',
    source: { section: '', excerpt },
    tags: ['logs'],
  };
}

const questionsAnswer = () =>
  makeResponse({
    text: JSON.stringify({
      questions: [
        courseQuestion(
          'What does a review log record?',
          'the rating you gave and the time of the review',
          true,
        ),
        courseQuestion(
          'A learner rates a card Again. What happens to the card next?',
          'A learner rates a card Again',
          false,
        ),
      ],
    }),
  });

const styleAnswer = () =>
  makeResponse({
    text: JSON.stringify({
      styleInstructions: 'Direct questions that open with "What".',
      questionStyle: 'direct',
      difficulty: 'foundational',
      explanationLength: 'short',
      questionLanguage: 'en',
      examDomains: [],
    }),
  });

function draftAnswer(excerpt: string, ...questions: string[]) {
  return makeResponse({
    text: JSON.stringify({
      cards: questions.map((question) => ({
        question,
        options: FOUR.map((id) => ({ id, text: `${question} option ${id}` })),
        correctOptionIds: ['b'],
        explanation: 'The lesson says so.',
        source: { section: '', excerpt },
        tags: ['memory'],
      })),
    }),
  });
}

const qualityAnswer = (weak: number[] = []) =>
  makeResponse({
    text: JSON.stringify({
      reviews: [1, 2, 3].map((number) => ({
        number,
        verdict: weak.includes(number) ? 'weak' : 'ok',
        problems: weak.includes(number) ? ['Two options could both be right.'] : [],
      })),
    }),
  });

function setup(
  answers: (ReturnType<typeof makeResponse> | Error)[],
  options: {
    key?: string | null;
    consent?: boolean;
    pages?: Record<string, CapturedPage>;
    /** The page the browser shows before the run. */
    onShow?: string;
  } = {},
) {
  const { context } = createTestDatabase();
  const collection = createCollection(context, { name: 'Memory' });
  if (options.consent !== false) confirmDomainConsent(context, { url: SITE });
  const fake = createFakeClaudeApi(answers);
  const key = options.key === undefined ? 'sk-ant-test' : options.key;
  const drafter = createDrafter({
    context,
    readKey: () => Promise.resolve(key),
    createClaudeApi: () => fake.api,
  });
  const opened: string[] = [];
  const waits: number[] = [];
  const pages = options.pages ?? PAGES;
  let onShow: string | null = options.onShow ?? null;
  const browser: CourseBrowser = {
    open: (url) => {
      opened.push(url);
      onShow = url;
      if (url.endsWith('/broken')) return Promise.resolve({ ok: false, message: '' });
      if (url.endsWith('/hidden')) {
        return Promise.resolve({ ok: false, stop: true, message: 'The browser is not on show.' });
      }
      if (url.endsWith('/locked')) {
        return Promise.resolve({ ok: true, url: 'https://sso.example.org/login?next=x' });
      }
      return Promise.resolve({ ok: true, url });
    },
    read: () => {
      const capture = onShow === null ? undefined : pages[onShow];
      return Promise.resolve(
        capture ? { ok: true, capture } : { ok: false, message: 'The page could not be read.' },
      );
    },
  };
  const run = createCourseRun({
    context,
    drafter,
    browser,
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  });
  const plan = (items: CoursePlanItem[], overrides: Partial<CoursePlan> = {}): CoursePlan => ({
    collectionId: collection.id,
    courseUrl: SITE,
    courseTitle: 'Spaced Repetition Basics',
    items,
    cardsPerLesson: 10,
    checkQuality: false,
    ...overrides,
  });
  return { context, collection, fake, run, plan, opened, waits };
}

const FULL = [
  item('lesson-1', 'Why we forget'),
  item('quiz', 'Module quiz', 'questions'),
  item('video', 'Welcome video'),
  item('lesson-2', 'Review logs'),
];

describe('a course run', () => {
  it('walks the pages, takes the questions, sets the profile and drafts the lessons', async () => {
    const { context, collection, fake, run, plan, opened, waits } = setup([
      questionsAnswer(),
      styleAnswer(),
      draftAnswer('Stability is the number of days', 'What is stability?', 'What is difficulty?'),
      qualityAnswer([2]),
      draftAnswer('A review log records the rating', 'What rebuilds the state of a card?'),
      qualityAnswer(),
    ]);
    const phases: string[] = [];
    run.subscribe((state) => {
      if (phases.at(-1) !== state.phase) phases.push(state.phase);
    });

    expect(run.start(plan(FULL, { checkQuality: true }))).toEqual({ ok: true });
    expect(run.start(plan(FULL))).toMatchObject({ ok: false });
    await run.settled();

    // One page at a time, in the order ticked, with the pause between two loads.
    expect(opened).toEqual(FULL.map((entry) => entry.url));
    expect(waits).toEqual([5_000, 5_000, 5_000]);
    expect(phases).toEqual(['visiting', 'questions', 'style', 'drafting', 'finished']);

    const state = run.getState();
    expect(state.items.map((entry) => [entry.title, entry.status, entry.draftCount])).toEqual([
      ['Why we forget', 'done', 2],
      ['Module quiz', 'done', 2],
      ['Welcome video', 'skipped', 0],
      ['Review logs', 'done', 1],
    ]);
    expect(state.items[2]?.note).toMatch(/Almost no text/);
    expect(state.summary).toMatchObject({
      questionsFound: 2,
      unconfirmedCount: 1,
      draftedCount: 3,
      // The question whose page hides its answer, and the draft the check objected to.
      weakCount: 2,
      profileChanged: true,
    });
    expect(state.summary.captureIds).toHaveLength(3);

    // The profile of the collection is the style of the course's questions.
    const profile = getCollection(context, collection.id)?.generationProfile;
    expect(profile).toMatchObject({
      styleInstructions: 'Direct questions that open with "What".',
      difficulty: 'foundational',
      defaultOptionsPerCard: 4,
      questionLength: 'short',
    });
    expect(profile?.referenceQuestions).toHaveLength(2);
    expect(profile?.referenceQuestions[0]).toContain('What does a review log record?');
    expect(previousCourseProfile(context, collection.id)).toEqual(DEFAULT_GENERATION_PROFILE);

    // Requests: the questions and the style with the old profile, the lessons with the new one.
    expect(fake.requests).toHaveLength(6);
    expect(JSON.stringify(fake.requests[0]?.messages)).toContain('<course_pages>');
    expect(JSON.stringify(fake.requests[1]?.messages)).toContain('Module 1: Memory');
    const lessonSystem = JSON.stringify(fake.requests[2]?.system);
    expect(lessonSystem).toContain('Direct questions that open with');
    expect(lessonSystem).toContain('What does a review log record?');
    // A lesson is drafted from its text, with four options as the course has.
    expect(JSON.stringify(fake.requests[2]?.messages)).toContain('Options per card: 4');
    expect(fake.requests[2]?.messages[0].content.every((block) => block.type === 'text')).toBe(
      true,
    );

    // The question without a shown answer waits with a verdict the user can read.
    const quizCapture = state.items[1]?.captureId ?? '';
    const quizDrafts = listDrafts(context, quizCapture);
    expect(quizDrafts.map((draft) => draft.quality?.verdict ?? null)).toEqual([null, 'weak']);
    expect(quizDrafts[1]?.quality?.problems[0]).toMatch(/does not show the answer/);
    // Nothing reaches the collection by itself.
    expect(listCards(context, collection.id)).toHaveLength(0);
  });

  it('saves the clear drafts in one action and leaves the others waiting', async () => {
    const { context, collection, run, plan } = setup([
      questionsAnswer(),
      styleAnswer(),
      draftAnswer('Stability is the number of days', 'What is stability?', 'What is difficulty?'),
      qualityAnswer([2]),
    ]);
    run.start(plan(FULL.slice(0, 2), { checkQuality: true }));
    await run.settled();
    const { captureIds } = run.getState().summary;

    expect(saveClearCourseDrafts(context, captureIds)).toEqual({ savedCount: 2, waitingCount: 2 });
    expect(
      listCards(context, collection.id)
        .map((card) => card.question)
        .sort(),
    ).toEqual(['What does a review log record?', 'What is stability?']);
    // The two a check objected to are still drafts, and a second pass saves nothing new.
    run.refresh();
    expect(run.getState().summary).toMatchObject({ weakCount: 2 });
    expect(run.getState().summary.captureIds).toEqual(captureIds);
    expect(saveClearCourseDrafts(context, captureIds)).toEqual({ savedCount: 0, waitingCount: 2 });

    // The profile the run replaced can be put back, once.
    expect(restoreCourseProfile(context, collection.id)).toBe(true);
    expect(getCollection(context, collection.id)?.generationProfile).toEqual(
      DEFAULT_GENERATION_PROFILE,
    );
    expect(restoreCourseProfile(context, collection.id)).toBe(false);
  });

  it('leaves the profile alone when the course has no questions', async () => {
    const { context, collection, fake, run, plan } = setup([
      draftAnswer('Stability is the number of days', 'What is stability?'),
    ]);
    run.start(plan([item('lesson-1', 'Why we forget')]));
    await run.settled();
    expect(run.getState()).toMatchObject({ phase: 'finished' });
    expect(run.getState().summary).toMatchObject({ profileChanged: false, draftedCount: 1 });
    expect(getCollection(context, collection.id)?.generationProfile).toEqual(
      DEFAULT_GENERATION_PROFILE,
    );
    expect(previousCourseProfile(context, collection.id)).toBeNull();
    expect(fake.requests).toHaveLength(1);
  });

  it('sets what it counted when the style cannot be described', async () => {
    const { context, collection, run, plan } = setup([
      questionsAnswer(),
      makeResponse({ text: 'not json' }),
    ]);
    run.start(plan([item('quiz', 'Module quiz', 'questions')]));
    await run.settled();
    expect(run.getState().phase).toBe('finished');
    expect(run.getState().notes).toHaveLength(1);
    expect(getCollection(context, collection.id)?.generationProfile).toMatchObject({
      styleInstructions: '',
      defaultOptionsPerCard: 4,
    });
  });
});

describe('the bounds of a course run', () => {
  it('does not start without the consent of the site, or outside it, or past its size', () => {
    const noConsent = setup([], { consent: false });
    expect(noConsent.run.start(noConsent.plan(FULL))).toMatchObject({
      ok: false,
      message: expect.stringMatching(/personal study/) as string,
    });

    const { run, plan, opened } = setup([]);
    expect(run.start(plan([]))).toMatchObject({ ok: false });
    expect(
      run.start(plan([{ ...item('x', 'Elsewhere'), url: 'https://other.example/lesson' }])),
    ).toMatchObject({ ok: false });
    expect(run.start(plan([{ ...item('x', 'A file'), url: 'file:///etc/passwd' }]))).toMatchObject({
      ok: false,
    });
    const many = Array.from({ length: COURSE_LIMITS.maxPages + 1 }, (_, index) =>
      item(`lesson-${String(index)}`, `Lesson ${String(index)}`),
    );
    expect(run.start(plan(many))).toMatchObject({
      ok: false,
      message: expect.stringContaining('40') as string,
    });
    expect(run.start(plan(FULL, { collectionId: 'col_missing' }))).toMatchObject({ ok: false });
    expect(opened).toEqual([]);
    expect(run.getState().phase).toBe('idle');
  });

  it('opens a page once, however often it was ticked', async () => {
    const { run, plan, opened } = setup([
      draftAnswer('Stability is the number of days', 'What is stability?'),
    ]);
    run.start(plan([item('lesson-1', 'Why we forget'), item('lesson-1', 'Again')]));
    await run.settled();
    expect(opened).toEqual([`${SITE}/lesson-1`]);
  });

  it('reads the page on show as it stands, without loading anything', async () => {
    const { context, collection, fake, run, plan, opened, waits } = setup(
      [questionsAnswer(), styleAnswer()],
      { onShow: `${SITE}/quiz` },
    );
    const started = run.start(
      plan([item('quiz', 'Module quiz', 'questions')], { readAsShown: true }),
    );
    expect(started).toEqual({ ok: true });
    await run.settled();
    expect(opened).toEqual([]);
    expect(waits).toEqual([]);
    expect(run.getState()).toMatchObject({
      phase: 'finished',
      summary: { questionsFound: 2, profileChanged: true, waitingCount: 2 },
    });
    expect(fake.requests).toHaveLength(2);
    expect(getCollection(context, collection.id)?.generationProfile.styleInstructions).toMatch(
      /Direct questions/,
    );
    // One page: a plan that names more is not such a run.
    run.clear();
    expect(
      run.start(
        plan([item('quiz', 'Module quiz', 'questions'), item('lesson-1', 'Why we forget')], {
          readAsShown: true,
        }),
      ).ok,
    ).toBe(false);
  });

  it('drafts a page on show about the part the user named, and says how much it read', async () => {
    const lesson = pageOf(`${SITE}/lesson-1`, 'Why we forget', LESSON_1);
    const flipped = {
      ...lesson,
      frames: lesson.frames.map((frame) => ({
        ...frame,
        // The last block is the back of a card: in the page, but not on show.
        blocks: frame.blocks.map((block, at) =>
          at === frame.blocks.length - 1 ? { ...block, hidden: true } : block,
        ),
      })),
    };
    const { fake, run, plan } = setup(
      [draftAnswer('Stability is the number of days', 'What is stability?')],
      { onShow: `${SITE}/lesson-1`, pages: { [`${SITE}/lesson-1`]: flipped } },
    );
    run.start(
      plan([item('lesson-1', 'Why we forget')], {
        readAsShown: true,
        focus: '  only the part about stability  ',
        cardsPerLesson: 2,
      }),
    );
    await run.settled();
    const [read] = run.getState().items;
    expect(read).toMatchObject({ status: 'done', draftCount: 1 });
    expect(read?.readChars).toBe(LESSON_1.replaceAll('\n\n', '').length);
    expect(read?.hiddenChars).toBe(LESSON_1.split('\n\n').at(-1)?.length);
    const sent = JSON.stringify(fake.requests[0]?.messages);
    expect(sent).toContain('Focus: only the part about stability');
    // For the page on show the number is the one the user named, whatever the amount of text.
    expect(sent).toContain('Cards: 2');
    // What the page holds without showing goes to the model, marked as such.
    expect(sent).toContain('[hidden] Difficulty describes');
  });

  it('stops a read of the page on show when the page is on another site by then', async () => {
    const moved = pageOf('https://sso.example.org/login', 'Sign in', LESSON_1);
    const { fake, run, plan } = setup([], {
      onShow: `${SITE}/quiz`,
      pages: { [`${SITE}/quiz`]: moved },
    });
    run.start(plan([item('quiz', 'Module quiz', 'questions')], { readAsShown: true }));
    await run.settled();
    expect(run.getState()).toMatchObject({ phase: 'stopped' });
    expect(fake.requests).toHaveLength(0);
  });

  it('stops when a page ends on another site, and asks nothing', async () => {
    const { fake, run, plan, opened } = setup([]);
    run.start(
      plan([
        item('lesson-1', 'Why we forget'),
        item('locked', 'Members only'),
        item('lesson-2', 'Review logs'),
      ]),
    );
    await run.settled();
    expect(run.getState()).toMatchObject({ phase: 'stopped' });
    expect(run.getState().message).toMatch(/"Members only" ended on another site/);
    expect(opened).toEqual([`${SITE}/lesson-1`, `${SITE}/locked`]);
    expect(fake.requests).toHaveLength(0);
  });

  it('stops when a page moved to another site after it had loaded', async () => {
    const moved = pageOf('https://sso.example.org/login', 'Sign in', LESSON_1);
    const { fake, run, plan, opened } = setup([], {
      pages: { ...PAGES, [`${SITE}/late`]: moved },
    });
    run.start(plan([item('late', 'Late redirect'), item('lesson-2', 'Review logs')]));
    await run.settled();
    expect(run.getState().phase).toBe('stopped');
    expect(run.getState().message).toMatch(/"Late redirect" ended on another site/);
    expect(opened).toEqual([`${SITE}/late`]);
    expect(fake.requests).toHaveLength(0);
  });

  it('ends when the browser cannot open anything, and can be cleared', async () => {
    const { fake, run, plan, opened } = setup([]);
    run.start(plan([item('lesson-1', 'Why we forget'), item('hidden', 'Next'), item('quiz', 'Q')]));
    run.clear();
    expect(run.getState().phase).toBe('visiting');
    await run.settled();
    expect(run.getState()).toMatchObject({
      phase: 'stopped',
      message: 'The browser is not on show.',
    });
    expect(run.getState().items.map((entry) => entry.status)).toEqual([
      'read',
      'waiting',
      'waiting',
    ]);
    expect(opened).toHaveLength(2);
    expect(fake.requests).toHaveLength(0);
    run.clear();
    expect(run.getState()).toMatchObject({ phase: 'idle', items: [] });
  });

  it('goes on after a page that does not load or cannot be read', async () => {
    const { run, plan } = setup([
      draftAnswer('Stability is the number of days', 'What is stability?'),
    ]);
    run.start(
      plan([item('broken', 'Broken'), item('nowhere', 'Unreadable'), item('lesson-1', 'Why')]),
    );
    await run.settled();
    expect(run.getState().items.map((entry) => [entry.status, entry.note])).toEqual([
      ['failed', 'The page did not load.'],
      ['failed', 'The page could not be read.'],
      ['done', null],
    ]);
    expect(run.getState().phase).toBe('finished');
  });

  it('stops when the user says so, before the next page', async () => {
    const { fake, run, plan, opened } = setup([]);
    run.subscribe((state) => {
      if (state.items[0]?.status === 'read') run.stop();
    });
    run.start(plan(FULL));
    await run.settled();
    expect(opened).toEqual([`${SITE}/lesson-1`]);
    expect(run.getState()).toMatchObject({ phase: 'stopped', message: 'The run was stopped.' });
    expect(fake.requests).toHaveLength(0);
    // A new run can start afterwards.
    expect(run.start(plan([item('video', 'Welcome video')]))).toEqual({ ok: true });
    await run.settled();
  });

  it('ends on a failure that every page would meet, and goes on after one that is the page’s own', async () => {
    const noKey = setup([], { key: null });
    noKey.run.start(noKey.plan(FULL));
    await noKey.run.settled();
    expect(noKey.run.getState()).toMatchObject({ phase: 'failed' });
    expect(noKey.run.getState().message).toMatch(/API key/);
    expect(noKey.fake.requests).toHaveLength(0);

    const billing = setup([new ClaudeError('billing')]);
    billing.run.start(
      billing.plan([item('lesson-1', 'Why we forget'), item('lesson-2', 'Review logs')]),
    );
    await billing.run.settled();
    expect(billing.run.getState().phase).toBe('failed');
    expect(billing.fake.requests).toHaveLength(1);

    const oneBad = setup([
      makeResponse({ text: 'not json' }),
      draftAnswer('A review log records the rating', 'What rebuilds the state of a card?'),
    ]);
    oneBad.run.start(
      oneBad.plan([item('lesson-1', 'Why we forget'), item('lesson-2', 'Review logs')]),
    );
    await oneBad.run.settled();
    expect(oneBad.run.getState().phase).toBe('finished');
    expect(oneBad.run.getState().items.map((entry) => entry.status)).toEqual(['failed', 'done']);
  });

  it('groups the pages by module and estimates what a run asks for', () => {
    const pages = [
      { title: 'Catalog', group: null },
      { title: 'A', group: 'Module 1' },
      { title: 'B', group: 'Module 2' },
      { title: 'C', group: 'Module 1' },
    ];
    expect(
      groupCoursePages(pages).map((group) => [group.name, group.pages.map((p) => p.title)]),
    ).toEqual([
      [null, ['Catalog']],
      ['Module 1', ['A', 'C']],
      ['Module 2', ['B']],
    ]);
    expect(estimateCourseRun({ lessons: 2, questionPages: 1, checkQuality: true })).toEqual({
      requests: 6,
      minutes: 1,
    });
    // Without questions the style is not asked for; 40 pages wait 39 pauses of five seconds.
    expect(estimateCourseRun({ lessons: 40, questionPages: 0, checkQuality: false })).toEqual({
      requests: 40,
      minutes: 4,
    });
    expect(estimateCourseRun({ lessons: 0, questionPages: 0, checkQuality: true })).toEqual({
      requests: 0,
      minutes: 1,
    });
  });

  it('asks for cards by the amount of text, within the user’s cap', () => {
    expect(cardsForLesson(500, 10)).toBe(3);
    expect(cardsForLesson(6_000, 10)).toBe(5);
    expect(cardsForLesson(60_000, 10)).toBe(10);
    expect(cardsForLesson(60_000, 6)).toBe(6);
    expect(cardsForLesson(60_000, 99)).toBe(10);
    // A cap below the usual least is the user's word: one or two cards from a lesson.
    expect(cardsForLesson(60_000, 1)).toBe(1);
    expect(cardsForLesson(500, 2)).toBe(2);
    expect(cardsForLesson(500, 0)).toBe(1);
  });
});

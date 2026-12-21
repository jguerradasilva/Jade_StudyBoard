// A course run in the real app (MVP 6, ADR 034): the pages of a small course on the local
// fixture server are listed, ticked and read one by one in the capture browser; the questions of
// the course set the profile of the collection and the lesson is drafted with it. The model is a
// stand-in that answers from a file, and the pause between two pages is shortened for the test.
import { startFixtureServers, type FixtureServers } from '@jade/core/testing/fixture-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCollection, openCreate, openPage, startWithReplay } from './drafting';
import { createUserDataDir, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let replay: ReturnType<typeof createUserDataDir>;
let servers: FixtureServers;
let launched: LaunchedApp | null = null;

beforeEach(async () => {
  userData = createUserDataDir();
  replay = createUserDataDir();
  servers = await startFixtureServers();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  servers.close();
  userData.dispose();
  replay.dispose();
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

const QUESTIONS = {
  json: {
    questions: [
      courseQuestion('What does a review log record?', 'What does a review log record?', true),
      courseQuestion(
        'A learner rates a card Again. What happens to the card next?',
        'A learner rates a card Again',
        false,
      ),
    ],
  },
};

const STYLE = {
  json: {
    styleInstructions: 'Direct questions that open with "What", as in the module quiz.',
    questionStyle: 'direct',
    difficulty: 'foundational',
    explanationLength: 'short',
    questionLanguage: 'en',
    examDomains: [],
  },
};

const LESSON_CARDS = ['What is stability?', 'What does difficulty describe?', 'What fades?'].map(
  (question) => ({
    question,
    options: FOUR.map((id) => ({ id, text: `${question} option ${id}` })),
    correctOptionIds: ['b'],
    explanation: 'The lesson says so.',
    source: { section: '', excerpt: 'Stability is the number of days' },
    tags: ['memory'],
  }),
);

const QUALITY = {
  json: {
    reviews: [1, 2, 3].map((number) => ({
      number,
      verdict: number === 2 ? 'weak' : 'ok',
      problems: number === 2 ? ['Two options could both be right.'] : [],
    })),
  },
};

const coursePanel = (page: LaunchedApp['page']) =>
  page.getByRole('complementary', { name: 'Autonomous mode' });

async function start(answers: (unknown[] | { json: unknown })[]) {
  const started = await startWithReplay(userData.path, replay.path, answers, {
    withKey: true,
    env: { JADE_E2E_COURSE_PAUSE_MS: '50' },
  });
  launched = started;
  return started;
}

/** The course page open, its site confirmed and its pages listed. */
async function listCourse(page: LaunchedApp['page']) {
  await createCollection(page, 'Memory');
  await openCreate(page);
  await openPage(page, servers.courseUrl);
  await page.getByRole('button', { name: 'Autonomous mode' }).click();
  const panel = coursePanel(page);
  // Nothing of the site is read before the user has confirmed it (F23).
  await panel.getByRole('button', { name: 'List the pages of this course' }).click();
  const consent = panel.getByRole('group', { name: 'First read on this site' });
  await consent.getByText('First capture on 127.0.0.1.').waitFor();
  expect(await panel.locator('.course-page').count()).toBe(0);
  await consent.getByRole('button', { name: 'I confirm, list the pages' }).click();
  await panel.getByRole('heading', { name: 'Spaced Repetition Basics' }).waitFor();
  return panel;
}

async function untick(panel: ReturnType<typeof coursePanel>, ...titles: string[]) {
  for (const title of titles) {
    await panel.getByRole('checkbox', { name: title, exact: true }).uncheck();
  }
}

describe('Course run', () => {
  it('reads only the page on show, as it stands, and sets the profile from its questions', async () => {
    const { page, log } = await start([QUESTIONS, STYLE, LESSON_CARDS, QUALITY]);
    await createCollection(page, 'Memory');
    await openCreate(page);
    await openPage(page, servers.courseUrl.replace('index.html', 'quiz-1.html'));
    await page.getByRole('button', { name: 'Autonomous mode' }).click();
    const panel = coursePanel(page);
    // A page that reads like a quiz is taken for a page of questions.
    expect(await panel.getByLabel('This page is').inputValue()).toBe('questions');
    await panel.getByText(/About 2 requests to the model/).waitFor();

    await panel.getByRole('button', { name: 'Read this page' }).click();
    const consent = panel.getByRole('group', { name: 'First read on this site' });
    await consent.getByText('First capture on 127.0.0.1.').waitFor();
    const before = servers.requests.length;
    await consent.getByRole('button', { name: 'I confirm, read this page' }).click();

    await panel.getByRole('heading', { name: 'The run is finished' }).waitFor({ timeout: 60_000 });
    await panel.getByText('2 questions of the course became drafts.').waitFor();
    await panel.getByText('The profile of the collection now follows the questions').waitFor();
    // The page was read where it stood: it was not loaded again, and no other page was opened.
    expect(servers.requests.slice(before).filter((route) => route.startsWith('/course/'))).toEqual(
      [],
    );
    expect(log().requests).toHaveLength(2);
    await panel.getByText(/characters read/).waitFor();

    // The next read is a click away: the user moves on in the course, here to a lesson, and
    // has it read with a focus. The profile the quiz set goes with the request.
    await page
      .getByLabel('Web address')
      .fill(servers.courseUrl.replace('index.html', 'lesson-1.html'));
    await page.getByLabel('Web address').press('Enter');
    await expect.poll(() => servers.requests).toContain('/course/lesson-1.html');
    await panel
      .getByRole('button', { name: 'Read this page' })
      .and(page.locator(':enabled'))
      .waitFor();
    await panel.getByLabel('This page is').selectOption('lesson');
    await panel.getByLabel(/Focus/).fill('only the part about stability');
    const loaded = servers.requests.length;
    await panel.getByRole('button', { name: 'Read this page' }).click();
    await panel.getByText('3 drafts written from the lessons.').waitFor({ timeout: 60_000 });
    expect(servers.requests.slice(loaded).filter((route) => route.startsWith('/course/'))).toEqual(
      [],
    );
    const { requests } = log();
    expect(requests).toHaveLength(4);
    expect(JSON.stringify(requests[2]?.messages)).toContain('Focus: only the part about stability');
    expect(JSON.stringify(requests[2]?.system)).toContain('Direct questions that open with');
  });

  it('reads the ticked pages, sets the profile from the course questions and drafts the lesson', async () => {
    const { page, log } = await start([QUESTIONS, STYLE, LESSON_CARDS, QUALITY]);
    const panel = await listCourse(page);

    // The pages of the course by module; the links that act on the account are not offered.
    await panel.getByText('9 pages found').waitFor();
    expect(await panel.locator('.course-group').allTextContents()).toEqual([
      'Other pages',
      'Module 1: Memory',
      'Module 2: Scheduling',
    ]);
    expect(await panel.getByText('Sign out').count()).toBe(0);
    expect(await panel.getByText('Reset progress').count()).toBe(0);
    // What reads like a quiz is marked as a page of questions; the user can change it.
    expect(await panel.getByLabel('Kind of page: Module 1 quiz').inputValue()).toBe('questions');
    expect(await panel.getByLabel('Kind of page: Why we forget').inputValue()).toBe('lesson');
    expect(await panel.getByRole('checkbox', { name: 'Terms' }).isChecked()).toBe(false);
    await panel.getByText('7 ticked, of at most 40 a run').waitFor();

    await untick(
      panel,
      'Review logs',
      'Desired retention',
      'Check what you learned',
      'Members lesson',
    );
    await panel.getByText('3 ticked, of at most 40 a run').waitFor();
    await panel.getByText(/About 6 requests to the model/).waitFor();
    await panel.getByRole('button', { name: 'Start reading' }).click();

    await panel.getByRole('heading', { name: 'The run is finished' }).waitFor({ timeout: 60_000 });
    const rows = async () => {
      const state: Record<string, string> = {};
      for (const row of await panel.locator('.course-page').all()) {
        const title = (await row.locator('.course-page-title').textContent()) ?? '';
        state[title] = (await row.locator('.course-page-status').textContent()) ?? '';
      }
      return state;
    };
    expect(await rows()).toEqual({
      'Why we forget': '3 drafts',
      'Module 1 quiz': '2 drafts',
      'Welcome video': 'Almost no text on this page: nothing to draft from.',
    });
    await panel.getByText('2 questions of the course became drafts.').waitFor();
    await panel.getByText(/1 has no confirmed answer/).waitFor();
    await panel.getByText('3 drafts written from the lessons.').waitFor();
    await panel.getByText('5 drafts wait for you, 2 marked as weak.').waitFor();

    // Four requests: the questions, their style, the lesson and the check of its drafts. The
    // lesson is drafted with the profile the course just set (F4).
    const { requests } = log();
    expect(requests).toHaveLength(4);
    expect(JSON.stringify(requests[0]?.messages)).toContain('What does a review log record?');
    expect(JSON.stringify(requests[2]?.system)).toContain('Direct questions that open with');
    expect(JSON.stringify(requests[2]?.messages)).toContain('Stability is the number of days');
    await panel.getByText('The profile of the collection now follows the questions').waitFor();

    // Nothing was saved by the run. One action saves the drafts nothing objected to.
    await panel.getByRole('button', { name: 'Save the drafts with no objection' }).click();
    await panel.getByText('3 cards saved. 2 drafts are left for you to look at.').waitFor();
    await panel.getByText('2 drafts wait for you, 2 marked as weak.').waitFor();

    // The profile from before the run can be put back.
    await panel.getByRole('button', { name: 'Put the previous profile back' }).click();
    await panel.getByText('The previous profile is back.').waitFor();

    await panel.getByRole('button', { name: 'Look at the drafts' }).click();
    await page.getByRole('heading', { level: 1, name: /draft/ }).waitFor();
  });

  it('skips a page that fails to load and goes on with the pages after it', async () => {
    servers.failing.add('/course/lesson-2.html');
    const { page, log } = await start([LESSON_CARDS]);
    const panel = await listCourse(page);
    await panel.getByRole('button', { name: 'Untick all' }).click();
    await panel.getByRole('checkbox', { name: 'Why we forget' }).check();
    await panel.getByRole('checkbox', { name: 'Review logs' }).check();
    await panel.getByRole('checkbox', { name: 'Welcome video' }).check();
    await panel.getByRole('checkbox', { name: 'Check the quality of the drafts' }).uncheck();
    await panel.getByRole('button', { name: 'Start reading' }).click();

    await panel.getByRole('heading', { name: 'The run is finished' }).waitFor({ timeout: 60_000 });
    // The browser stayed for the page after the one that failed, and the lesson read before it
    // was drafted.
    expect(servers.requests).toContain('/course/video.html');
    await panel.getByText(/This page could not be loaded/).waitFor();
    await panel.getByText('3 drafts written from the lessons.').waitFor();
    expect(log().requests).toHaveLength(1);
  });

  it('stops at a page that leaves the site of the course, and asks the model nothing', async () => {
    const { page, log } = await start([]);
    const panel = await listCourse(page);
    await panel.getByRole('button', { name: 'Untick all' }).click();
    await panel.getByRole('checkbox', { name: 'Why we forget' }).check();
    await panel.getByRole('checkbox', { name: 'Members lesson' }).check();
    await panel.getByRole('checkbox', { name: 'Terms' }).check();
    await panel.getByRole('button', { name: 'Start reading' }).click();

    await panel.getByRole('heading', { name: 'The run stopped' }).waitFor({ timeout: 60_000 });
    await panel.getByText(/"Members lesson" ended on another site/).waitFor();
    expect(log().requests).toHaveLength(0);
    // The page after it was never opened.
    expect(servers.requests.filter((route) => route === '/terms.html')).toEqual([]);

    await panel.getByRole('button', { name: 'New run' }).click();
    await panel.getByRole('button', { name: /List/ }).waitFor();
  });
});

// The Review screen in the real app: cards saved from drafts are due, an answer is marked in
// words and colours, a rating schedules the card, and the schedule is still there after a
// restart. The cards come from the stand-in for the Claude API of ./drafting.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, enterApp, openCreate, panel, startWithReplay } from './drafting';
import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let replay: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
  replay = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
  replay.dispose();
});

const PASTED = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');

const OPTIONS = [
  'Five minutes, renewed by each read',
  'One hour, fixed',
  'Twenty-four hours',
  'Until the next request',
];
const CORRECT = 'Five minutes, renewed by each read';

const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
const reviewCard = (page: Page) => page.getByRole('region', { name: 'Card' });
const options = (page: Page) => reviewCard(page).locator('.review-option');
const optionTexts = (page: Page) => options(page).locator('.option-text').allTextContents();
const ratings = (page: Page) => page.getByRole('group', { name: 'How well did you know it?' });

/** Two cards in the collection "Notes", saved from drafts. */
async function withTwoCards(more: { json: unknown }[] = []): Promise<Page> {
  launched = await startWithReplay(
    userData.path,
    replay.path,
    [
      [card('How long does a cache entry live?'), card('How long is the default lifetime?')],
      ...more,
    ],
    { withKey: true },
  );
  const { page } = launched;
  await createCollection(page, 'Notes');
  await openCreate(page);
  await page.getByRole('button', { name: 'Paste text' }).click();
  await page.getByLabel('Text to draft cards from').fill(PASTED);
  await panel(page)
    .getByRole('button', { name: /^Draft / })
    .click();
  await page.getByRole('button', { name: 'Save 2 to collection' }).click();
  await page.getByRole('status').getByText('2 cards saved to Notes.').waitFor();
  return page;
}

describe('Review screen', () => {
  it('marks the answer, shows the explanation and schedules the card with the rating', async () => {
    const page = await withTwoCards();
    // F15: the cards of the day, in the sidebar and per collection.
    await sections(page).getByText('2 cards to review today').waitFor({ state: 'attached' });
    await sections(page).getByRole('button', { name: 'Review' }).click();
    await page.getByText('2 due today · 0 reviewed').waitFor();
    expect(
      await page.getByLabel('Collection to review').locator('option').allTextContents(),
    ).toEqual(['All collections · 2 today', 'Notes · 2 today']);

    // F13: the question with its options; nothing says which one is right yet.
    const first = await reviewCard(page).getByRole('heading', { level: 2 }).textContent();
    const shown = await optionTexts(page);
    expect([...shown].sort()).toEqual(OPTIONS);
    expect(await reviewCard(page).getByText('Correct').count()).toBe(0);
    expect(await ratings(page).count()).toBe(0);
    expect(await reviewCard(page).getByText('An entry lasts five minutes').count()).toBe(0);

    // A number key answers. A wrong choice is marked in words, next to the correct option.
    // Held down, the key repeats: the repeats neither rate this card nor answer the next one.
    const wrong = shown.indexOf('One hour, fixed');
    await page.keyboard.down(String(wrong + 1));
    await options(page).nth(wrong).getByText('Your answer').waitFor();
    await page.keyboard.down(String(wrong + 1));
    await page.keyboard.down(String(wrong + 1));
    await page.keyboard.up(String(wrong + 1));
    // Long enough for a rating that should not have happened to come back and show.
    await page.waitForTimeout(400);
    await page.getByText('2 due today · 0 reviewed').waitFor();
    expect(await ratings(page).getByRole('button').count()).toBe(4);
    expect(await options(page).nth(wrong).getAttribute('class')).toContain('wrong');
    const right = options(page).nth(shown.indexOf(CORRECT));
    await right.getByText('Correct').waitFor();
    expect(await right.getAttribute('class')).toContain('correct');
    expect(await reviewCard(page).getByText('Correct', { exact: true }).count()).toBe(1);
    expect(await optionTexts(page)).toEqual(shown);
    await reviewCard(page)
      .getByText('An entry lasts five minutes by default and each read starts that time again.')
      .waitFor();
    await reviewCard(page).getByText('Source · Flip cards').waitFor();
    await reviewCard(page)
      .getByRole('status')
      .getByText(`Not correct. The correct answer: ${CORRECT}.`)
      .waitFor();

    // F14: the four ratings say when the card would come back. 4 is "Easy".
    expect(await ratings(page).getByRole('button').allTextContents()).toEqual([
      expect.stringMatching(/^Again · \d+m$/),
      expect.stringMatching(/^Hard · \d+m$/),
      expect.stringMatching(/^Good · \d+m$/),
      expect.stringMatching(/^Easy · \d+d$/),
    ]);
    await page.keyboard.press('4');
    await page.getByText('1 due today · 1 reviewed').waitFor();
    const second = await reviewCard(page).getByRole('heading', { level: 2 }).textContent();
    expect(second).not.toBe(first);
    expect([...(await optionTexts(page))].sort()).toEqual(OPTIONS);
    await sections(page).getByText('1 cards to review today').waitFor({ state: 'attached' });

    // F28: Space shows the answer without a choice; then a rating by click.
    await page.keyboard.press('Space');
    await reviewCard(page).getByText('Correct', { exact: true }).waitFor();
    expect(await reviewCard(page).getByText('Your answer').count()).toBe(0);
    await ratings(page)
      .getByRole('button', { name: /^Easy · / })
      .click();
    await page.getByText('Done for today. Nothing else is due.').waitFor();
    expect(await sections(page).getByText('cards to review today').count()).toBe(0);

    // Stats (MVP 2): today's two reviews, the first day of a streak, and the chart as a table.
    await sections(page).getByRole('button', { name: 'Stats' }).click();
    const tile = (label: string) => page.locator('.stat-tile').filter({ hasText: label });
    await tile('reviewed today').getByText('2', { exact: true }).waitFor();
    await tile('day in a row').getByText('1', { exact: true }).waitFor();
    await tile('due today').getByText('0', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Show table' }).click();
    expect(await page.locator('.stats-table tbody tr').count()).toBe(30);
    expect(
      await page.locator('.stats-table tbody tr').last().locator('td').last().textContent(),
    ).toBe('2');
    // Readiness by exam domain needs one collection whose profile lists domains (MVP 3).
    await page
      .getByRole('combobox', { name: 'Collection', exact: true })
      .selectOption({ label: 'Notes' });
    await page.getByText(/Add the domains of the exam guide/).waitFor();

    // The reviews carry the id of this device, kept in a file outside the database.
    const device = JSON.parse(readFileSync(join(userData.path, 'device.json'), 'utf8')) as {
      deviceId: string;
    };
    expect(device.deviceId).toMatch(/^dev_[0-9A-HJKMNP-TV-Z]{26}$/);

    // The schedule is in the database: nothing is due after a restart, and the id is the same.
    await launched?.app.close();
    launched = await launchApp(userData.path);
    await enterApp(launched.page);
    await launched.page.getByText('Nothing to review today.').waitFor();
    expect(JSON.parse(readFileSync(join(userData.path, 'device.json'), 'utf8'))).toEqual(device);
  });

  it('marks a right and a wrong answer with a short sound, unless it is turned off (ADR 033)', async () => {
    const page = await withTwoCards();
    // What the page hands to the sound output: the length of each sound, in seconds.
    await page.evaluate(() => {
      const played: number[] = [];
      (window as unknown as { soundsPlayed: number[] }).soundsPlayed = played;
      const node = AudioBufferSourceNode.prototype as {
        start: (this: AudioBufferSourceNode, when?: number) => void;
      };
      const start = node.start;
      node.start = function (when) {
        played.push(this.buffer?.duration ?? 0);
        start.call(this, when);
      };
    });
    const played = () =>
      page.evaluate(() => (window as unknown as { soundsPlayed: number[] }).soundsPlayed);

    await sections(page).getByRole('button', { name: 'Review' }).click();
    await page.getByText('2 due today · 0 reviewed').waitFor();
    // A wrong answer: the longer, lower sound. The rating that follows is silent.
    const shown = await optionTexts(page);
    await options(page).nth(shown.indexOf('One hour, fixed')).click();
    await reviewCard(page).getByText('Your answer').waitFor();
    await expect.poll(played).toHaveLength(1);
    const [wrongSound = 0] = await played();
    await page.keyboard.press('4');
    await page.getByText('1 due today · 1 reviewed').waitFor();
    // A right answer: the other sound.
    await options(page)
      .nth((await optionTexts(page)).indexOf(CORRECT))
      .click();
    await ratings(page).waitFor();
    await expect.poll(played).toHaveLength(2);
    const [, rightSound = 0] = await played();
    expect(wrongSound).toBeGreaterThan(0.2);
    expect(rightSound).toBeGreaterThan(0.2);
    expect(rightSound).toBeLessThan(wrongSound);
    await page.keyboard.press('1');
    await page.getByText('1 due today · 2 reviewed').waitFor();

    // The answer shown without a choice: nothing to be right or wrong about.
    await page.getByRole('button', { name: 'Show the answer' }).click();
    await ratings(page).waitFor();
    await page.keyboard.press('1');
    await page.getByText('1 due today · 3 reviewed').waitFor();
    expect(await played()).toHaveLength(2);

    // Turned off in Settings, an answer is silent. (Turning it back on plays one, to be heard.)
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    const sounds = page.getByRole('checkbox', {
      name: 'Play a short sound for a right and for a wrong answer in a review',
    });
    expect(await sounds.isChecked()).toBe(true);
    await sounds.uncheck();
    await sections(page).getByRole('button', { name: 'Review' }).click();
    await options(page)
      .nth((await optionTexts(page)).indexOf(CORRECT))
      .click();
    await ratings(page).waitFor();
    await page.waitForTimeout(300);
    expect(await played()).toHaveLength(2);
  });

  it('keeps a card rated "Again" in the queue of the day and reviews one collection alone', async () => {
    const page = await withTwoCards();
    await createCollection(page, 'Empty');
    await sections(page).getByRole('button', { name: 'Review' }).click();
    await page.getByText('2 due today · 0 reviewed').waitFor();

    await options(page).first().click();
    await ratings(page)
      .getByRole('button', { name: /^Again · / })
      .click();
    // Rated, and still due today: it comes back after the other card.
    await page.getByText('2 due today · 1 reviewed').waitFor();

    await page.getByLabel('Collection to review').selectOption({ label: 'Empty · 0 today' });
    await page.getByText('This collection has no cards yet.').waitFor();
    await page.getByLabel('Collection to review').selectOption({ label: 'Notes · 2 today' });
    await page.getByText('2 due today · 0 reviewed').waitFor();
    // With one collection on show, its name is not repeated on the card.
    expect(await reviewCard(page).locator('.chip').allTextContents()).toEqual(['prompt caching']);
  });

  it('reviews a question with two answers: select two, then check (F22)', async () => {
    const page = await withTwoCards();
    await page
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: /^Notes/ })
      .click();
    const editor = page.getByRole('complementary', { name: 'Edit card' });
    await page.getByRole('button', { name: 'How long does a cache entry live?' }).click();
    await editor.getByLabel('More than one correct answer').check();
    await editor.getByLabel('Option 2 is correct').check();
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await expect
      .poll(() => editor.getByRole('button', { name: 'Save changes' }).isDisabled())
      .toBe(true);

    await sections(page).getByRole('button', { name: 'Review' }).click();
    await page.getByText('2 due today · 0 reviewed').waitFor();
    // The other card may come first: answer it and go on.
    if (
      (await reviewCard(page).getByRole('heading').textContent()) !==
      'How long does a cache entry live?'
    ) {
      await options(page).first().click();
      await ratings(page)
        .getByRole('button', { name: /^Easy · / })
        .click();
      await page.getByText('1 due today · 1 reviewed').waitFor();
    }
    await reviewCard(page).getByText('Choose 2.').waitFor();
    const check = page.getByRole('button', { name: 'Check' });
    expect(await check.getAttribute('aria-disabled')).toBe('true');
    await reviewCard(page)
      .getByRole('button', { name: /Five minutes, renewed by each read/ })
      .click();
    await reviewCard(page)
      .getByRole('button', { name: /Twenty-four hours/ })
      .click();
    await expect.poll(() => check.getAttribute('aria-disabled')).toBe('false');
    await page.keyboard.press('Enter');
    await reviewCard(page).getByText('Your answer').waitFor();
    await reviewCard(page).getByText('Missed').waitFor();
    expect(await reviewCard(page).locator('.review-option.correct').count()).toBe(2);
    await page
      .getByRole('status')
      .getByText(/^Not correct\. The correct answers: /)
      .waitFor({ state: 'attached' });
  });

  it('asks the tutor after a wrong answer and adds the contrast card it offers', async () => {
    const page = await withTwoCards([
      {
        json: {
          explanation: 'A cache entry is not fixed at one hour: each read renews its five minutes.',
          contrastCards: [
            {
              question: 'What does a read do to a cache entry?',
              options: [
                { id: 'a', text: 'Starts its five minutes again' },
                { id: 'b', text: 'Removes it at once' },
                { id: 'c', text: 'Keeps it for one hour' },
                { id: 'd', text: 'Nothing at all' },
              ],
              correctOptionIds: ['a'],
              explanation: 'A read renews the lifetime of the entry.',
              tags: ['prompt caching'],
            },
          ],
        },
      },
    ]);
    await sections(page).getByRole('button', { name: 'Review' }).click();
    await page.getByText('2 due today · 0 reviewed').waitFor();
    // No tutor before an answer, nor after a right one.
    expect(await page.getByRole('button', { name: 'Why was my answer wrong?' }).count()).toBe(0);
    await reviewCard(page)
      .getByRole('button', { name: /One hour, fixed/ })
      .click();
    await page.getByRole('button', { name: 'Why was my answer wrong?' }).click();
    await page
      .getByRole('region', { name: 'Tutor' })
      .getByText(/each read renews its five minutes/)
      .waitFor();
    await page.getByRole('button', { name: 'Add this card' }).click();
    await page.getByRole('status').getByText('Added to the collection.').waitFor();
    // The new card is new, so it is due today with the others.
    await sections(page).getByText('3 cards to review today').waitFor({ state: 'attached' });
    // The ratings still work as before.
    await ratings(page)
      .getByRole('button', { name: /^Good · / })
      .click();
  });
});

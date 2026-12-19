// The exam simulation (ADR 027) in the real app: the set-up, the focus screen with no feedback,
// the end, the result and the list of past results. The cards come from the stand-in for the
// Claude API of ./drafting.
import type { Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, openCreate, panel, startWithReplay } from './drafting';
import { createUserDataDir, type LaunchedApp } from './launch';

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

const CORRECT = 'Five minutes, renewed by each read';

const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections' });

/** Two cards in the collection "Notes", saved from drafts. */
async function withTwoCards(): Promise<Page> {
  launched = await startWithReplay(
    userData.path,
    replay.path,
    [[card('How long does a cache entry live?'), card('How long is the default lifetime?')]],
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

describe('Exam simulation', () => {
  it('asks without feedback in a screen of its own, then scores and keeps the result', async () => {
    const page = await withTwoCards();
    await sections(page).getByRole('button', { name: 'Exam' }).click();
    await page.getByRole('heading', { level: 1, name: 'Exam simulation' }).waitFor();
    await page.getByText('No simulation finished yet.').waitFor();
    expect(await page.getByRole('checkbox', { name: /Notes/ }).isChecked()).toBe(true);
    await page.getByText('Up to 2 from these collections.').waitFor();

    // More than there are: the simulation asks what there is.
    await page.getByLabel('Questions').fill('40');
    await page.getByText('2 questions · 5 min').waitFor();
    await page.getByRole('button', { name: 'Start the simulation' }).click();

    // Focus: the frame of the app is gone, the clock runs.
    await page.getByText('Question 1 of 2').first().waitFor();
    expect(await page.getByRole('navigation', { name: 'Areas' }).count()).toBe(0);
    expect(await sections(page).count()).toBe(0);
    expect(await page.getByLabel('Time left').textContent()).toMatch(/^[45]:\d\d$/);

    // The first question is answered right; nothing says so.
    const option = page.locator('.review-option', { hasText: CORRECT });
    await option.click();
    await page.locator('.review-option[aria-pressed="true"]', { hasText: CORRECT }).waitFor();
    expect(await page.getByText('Correct').count()).toBe(0);
    expect(await page.locator('.review-option.correct').count()).toBe(0);

    // The second is flagged and left blank.
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByText('Question 2 of 2').first().waitFor();
    await page.keyboard.press('f');
    await page.getByText('Flagged for review').waitFor();
    await page.getByRole('button', { name: 'All questions' }).click();
    await page.getByText('1 of 2 answered · 1 flagged').waitFor();
    await page.getByRole('button', { name: 'Question 2, not answered, flagged' }).waitFor();

    await page.getByRole('button', { name: 'End exam' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'End the exam?' });
    await dialog.getByText('1 question is not answered and will count as wrong.').waitFor();
    await dialog.getByRole('button', { name: 'End and see the result' }).click();

    // The result, in the frame again.
    await page.getByRole('heading', { level: 1, name: 'Result' }).waitFor();
    await page.getByRole('navigation', { name: 'Areas' }).waitFor();
    expect(await page.locator('.exam-score-value').textContent()).toBe('50%');
    await page.getByText('Not passed').waitFor();
    await page.getByText('Pass mark: 70%').waitFor();
    await page.getByRole('button', { name: 'Wrong or not answered' }).click();
    expect(await page.locator('.exam-result-question').count()).toBe(1);
    await page.locator('.exam-result-question summary').click();
    await page.locator('.exam-result-question .review-option.correct').waitFor();

    // A simulation is not a review: both cards are still due.
    await sections(page).getByText('2 cards to review today').waitFor({ state: 'attached' });

    await page.getByRole('button', { name: 'New simulation' }).click();
    const history = page.getByRole('region', { name: 'Past results' });
    await history.getByText('50%').waitFor();
    expect(await history.getByRole('row').count()).toBe(2);
  });

  it('leaves a simulation without a result when asked to', async () => {
    const page = await withTwoCards();
    await sections(page).getByRole('button', { name: 'Exam' }).click();
    await page.getByRole('button', { name: 'Start the simulation' }).click();
    await page.getByText('Question 1 of 2').first().waitFor();

    await page.getByRole('button', { name: 'Leave' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Leave the simulation?' });
    // Escape keeps the simulation.
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Leave' }).click();
    await dialog.getByRole('button', { name: 'Leave without a result' }).click();

    await page.getByRole('heading', { level: 1, name: 'Exam simulation' }).waitFor();
    await page.getByText('No simulation finished yet.').waitFor();
    await sections(page).waitFor();
  });
});

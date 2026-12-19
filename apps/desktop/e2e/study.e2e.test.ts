// The study tools around the cards (ADR 025) in the real app: the sticky notes of the board, the
// calendar and the Pomodoro timer of the rail.
import type { Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createUserDataDir, launchApp, postponeKeySetup, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
});

async function start(): Promise<Page> {
  launched = await launchApp(userData.path);
  await postponeKeySetup(launched.page);
  return launched.page;
}

const areas = (page: Page) => page.getByRole('navigation', { name: 'Areas' });
const SHOTS = process.env.JADE_E2E_SHOTS;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

describe('Board', () => {
  it('is the first screen, with the day and the way to each tool', async () => {
    launched = await launchApp(userData.path);
    const page = launched.page;
    await page.getByRole('button', { name: 'Set up later' }).click();
    await page.getByRole('heading', { level: 1, name: 'Board' }).waitFor();
    const today = page.getByRole('region', { name: /^Today · / });
    await today.getByText('cards to study').waitFor();
    await today.getByText('Nothing planned.', { exact: false }).waitFor();
    await today.getByText('Notebook: no pages yet').waitFor();
    await today.getByText('No exam simulation yet').waitFor();
    // Nothing is due: the Board does not offer a review.
    expect(await today.getByRole('button', { name: 'Review now' }).count()).toBe(0);

    // The agenda leads to the calendar, where an entry for today is made.
    await today.getByRole('button', { name: 'Open calendar' }).click();
    await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor();
    const detail = page.getByRole('complementary', { name: 'Calendar' });
    await detail.getByRole('button', { name: 'New entry' }).click();
    const form = detail.getByRole('form', { name: 'Add an entry' });
    await form.getByLabel('Title').fill('Read chapter 4');
    await form.getByRole('button', { name: 'Save the entry' }).click();
    await detail.getByText('Read chapter 4').waitFor();

    await areas(page).getByRole('button', { name: 'Board' }).click();
    await page
      .getByRole('list', { name: 'Today' })
      .getByText('Read chapter 4', { exact: true })
      .waitFor();

    // The notebook: a page made there is the one the Board offers next.
    await today.getByRole('button', { name: 'Open notebook' }).click();
    await page.getByRole('button', { name: 'New page' }).last().click();
    await page.getByLabel('Page title').fill('Subnets');
    await page.getByRole('complementary', { name: 'Pages' }).getByText('Subnets').waitFor();
    await areas(page).getByRole('button', { name: 'Board' }).click();
    await today.getByText('Notebook: Subnets').waitFor();
    await shot(page, 'board-home');
    await today.getByRole('button', { name: 'Open page' }).click();
    await expect.poll(() => page.getByLabel('Page title').inputValue()).toBe('Subnets');

    // A simulation starts from the cards area, with its panel back in view.
    await areas(page).getByRole('button', { name: 'Board' }).click();
    await today.getByRole('button', { name: 'New simulation' }).click();
    await page.getByRole('heading', { level: 1, name: 'Exam simulation' }).waitFor();
    await page.getByRole('navigation', { name: 'Sections' }).waitFor();
  });

  it('keeps sticky notes: written, coloured, moved and deleted', async () => {
    const page = await start();
    await areas(page).getByRole('button', { name: 'Board' }).click();
    await page.getByRole('heading', { level: 1, name: 'Board' }).waitFor();
    await page.getByText('No notes yet.').waitFor();
    // The side panel of the cards is not part of this area.
    expect(await page.getByRole('navigation', { name: 'Sections' }).count()).toBe(0);

    await page.getByRole('button', { name: 'New note' }).click();
    const first = page.getByLabel('Note text · Note 1 of 1');
    await first.waitFor();
    // The caret is already in the new note.
    await page.keyboard.type('Read chapter 3');
    await page.getByRole('radio', { name: 'Blue' }).click();
    await page.getByRole('radio', { name: 'Blue', checked: true }).waitFor();

    await page.getByRole('button', { name: 'New note' }).click();
    await page.getByLabel('Note text · Note 1 of 2').fill('Exam on Friday');
    expect(await page.getByLabel('Note text · Note 2 of 2').inputValue()).toBe('Read chapter 3');
    await shot(page, 'board');

    // The new note goes first; "Move later" puts it after the other one.
    await page.getByRole('button', { name: 'Move later' }).first().click();
    await expect
      .poll(() => page.getByLabel('Note text · Note 1 of 2').inputValue())
      .toBe('Read chapter 3');

    // What was written is still there after a visit to another area.
    await areas(page).getByRole('button', { name: 'Cards' }).click();
    await page.getByRole('heading', { level: 1, name: 'Review' }).waitFor();
    await areas(page).getByRole('button', { name: 'Board' }).click();
    await expect
      .poll(() => page.getByLabel('Note text · Note 2 of 2').inputValue())
      .toBe('Exam on Friday');

    // A note with text asks before it goes.
    await page.getByRole('button', { name: 'Delete note' }).first().click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete this note?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    expect(await page.getByLabel(/^Note text/).count()).toBe(2);
    await page.getByRole('button', { name: 'Delete note' }).first().click();
    await dialog.getByRole('button', { name: 'Delete the note' }).click();
    await page.getByLabel('Note text · Note 1 of 1').waitFor();
    expect(await page.getByLabel('Note text · Note 1 of 1').inputValue()).toBe('Exam on Friday');
  });
});

describe('Calendar', () => {
  it('adds, changes and removes an entry on a day', async () => {
    const page = await start();
    await areas(page).getByRole('button', { name: 'Calendar' }).click();
    await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor();
    const detail = page.getByRole('complementary', { name: 'Calendar' });
    await detail.getByText('No entries.').waitFor();
    // Today is the day on show, marked in the grid.
    expect(await page.locator('.calendar-day[aria-current="date"]').count()).toBe(1);
    expect(
      await page.locator('.calendar-day[aria-current="date"]').getAttribute('aria-pressed'),
    ).toBe('true');

    await detail.getByRole('button', { name: 'New entry' }).click();
    const form = detail.getByRole('form', { name: 'Add an entry' });
    await form.getByRole('button', { name: 'Save the entry' }).click();
    await form.getByText('Give the entry a title.').waitFor();
    await form.getByLabel('Title').fill('Mock exam');
    await form.getByLabel('Kind').selectOption({ label: 'Exam' });
    await form.getByLabel('Start time').fill('09:30');
    await form.getByLabel('Length (minutes)').fill('90');
    await shot(page, 'calendar-form');
    await form.getByRole('button', { name: 'Save the entry' }).click();

    await detail.getByText('09:30 · 90 min · Exam').waitFor();
    await page.locator('.calendar-day[aria-current="date"] .calendar-entry').waitFor();
    expect(
      await page.locator('.calendar-day[aria-current="date"]').getAttribute('aria-label'),
    ).toMatch(/: 1 entry, 0 cards to study$/);
    await shot(page, 'calendar');

    await detail.getByRole('button', { name: 'Edit Mock exam' }).click();
    const edit = detail.getByRole('form', { name: 'Edit the entry' });
    expect(await edit.getByLabel('Title').inputValue()).toBe('Mock exam');
    await edit.getByLabel('Title').fill('Final exam');
    await edit.getByRole('button', { name: 'Save the entry' }).click();
    await detail.getByText('Final exam').waitFor();

    // Another month and back: the entry is where it was.
    const monthName = await page.locator('.calendar-month').textContent();
    await page.getByRole('button', { name: 'Next month' }).click();
    await expect.poll(() => page.locator('.calendar-month').textContent()).not.toBe(monthName);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await detail.getByText('Final exam').waitFor();

    await detail.getByRole('button', { name: 'Delete Final exam' }).click();
    await page
      .getByRole('alertdialog', { name: 'Delete this entry?' })
      .getByRole('button', { name: 'Delete the entry' })
      .click();
    await detail.getByText('No entries.').waitFor();
  });
});

describe('Pomodoro timer', () => {
  it('counts down from the rail while the user moves between areas', async () => {
    const page = await start();
    const button = areas(page).getByRole('button', { name: /^Pomodoro timer/ });
    await button.waitFor();
    expect(await button.getAttribute('aria-label')).toBe('Pomodoro timer: Focus, 25:00, stopped');

    await button.click();
    const panel = page.getByRole('dialog', { name: 'Pomodoro timer' });
    await panel.getByText('Round 1 of 4').waitFor();
    await panel.getByText('No focus period finished today.').waitFor();
    await panel.getByRole('button', { name: 'Start' }).click();
    await panel.getByRole('button', { name: 'Pause' }).waitFor();
    // The clock moves by itself: the main process counts.
    await expect
      .poll(() => button.getAttribute('aria-label'), { timeout: 10_000 })
      .toMatch(/^Pomodoro timer: Focus, 24:5\d, running$/);
    await shot(page, 'pomodoro');

    // It keeps counting behind another area, with the panel closed.
    await page.keyboard.press('Escape');
    expect(await panel.count()).toBe(0);
    await areas(page).getByRole('button', { name: 'Calendar' }).click();
    await page.getByRole('heading', { level: 1, name: 'Calendar' }).waitFor();
    expect(await button.getAttribute('aria-label')).toMatch(/running$/);

    await button.click();
    await panel.getByRole('button', { name: 'Pause' }).click();
    await panel.getByRole('button', { name: 'Resume' }).waitFor();
    await panel.getByRole('button', { name: 'Reset' }).click();
    await panel.getByRole('button', { name: 'Start' }).waitFor();
    await panel.getByRole('button', { name: 'Skip' }).click();
    await panel.getByText('Short break', { exact: true }).waitFor();
    expect(await button.getAttribute('aria-label')).toBe(
      'Pomodoro timer: Short break, 5:00, stopped',
    );

    // New lengths apply to a phase that has not started.
    await panel.getByText('Lengths').click();
    await panel.getByLabel('Short break (min)').fill('0');
    await panel.getByRole('button', { name: 'Save' }).click();
    await panel.getByText('Short break (min): Use a number from 1 to 60.').waitFor();
    await panel.getByLabel('Short break (min)').fill('10');
    await panel.getByRole('button', { name: 'Save' }).click();
    await panel.getByText('Saved. A period that is running keeps its length.').waitFor();
    expect(await button.getAttribute('aria-label')).toBe(
      'Pomodoro timer: Short break, 10:00, stopped',
    );
  });
});

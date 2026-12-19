// The notebook (ADR 029) in the real app: a page of typed text, ink drawn over it with the
// pen and the highlighter, the eraser, undo, and what is still there after the app restarts.
import type { Locator, Page } from 'playwright-core';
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

/** `again`: the app was already set up in this test, so the first-run screen does not show. */
async function start(again = false): Promise<Page> {
  launched = await launchApp(userData.path);
  if (!again) await postponeKeySetup(launched.page);
  await launched.page
    .getByRole('navigation', { name: 'Areas' })
    .getByRole('button', { name: 'Notebook' })
    .click();
  return launched.page;
}

const SHOTS = process.env.JADE_E2E_SHOTS;

/** Drags the pointer over the sheet. The points are fractions of its width, from its top left. */
async function drag(page: Page, ink: Locator, points: [number, number][]): Promise<void> {
  const box = await ink.boundingBox();
  if (!box) throw new Error('the sheet is not on screen');
  const at = ([x, y]: [number, number]) => [box.x + x * box.width, box.y + y * box.width] as const;
  const [first, ...rest] = points;
  if (!first) return;
  await page.mouse.move(...at(first));
  await page.mouse.down();
  for (const point of rest) await page.mouse.move(...at(point), { steps: 6 });
  await page.mouse.up();
}

describe('Notebook', () => {
  it('writes a page, draws over it, erases, undoes, and keeps it all', async () => {
    const page = await start();
    await page.getByText('No pages yet.', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'New page' }).last().click();

    // The title of a new page is ready to be typed over.
    const title = page.getByLabel('Page title');
    await title.waitFor();
    await page.keyboard.type('OSI model');
    const text = page.getByLabel('Page text');
    await text.fill(
      'Seven layers, top to bottom.\nApplication, presentation, session.\nTransport, network, data link, physical.',
    );
    const pages = page.getByRole('complementary', { name: 'Pages' });
    await pages.getByRole('button', { name: /OSI model.*Seven layers, top to bottom\./ }).waitFor();

    // The pen: one stroke under the first line.
    const ink = page.getByRole('img', { name: /^(No ink|Ink:)/ });
    await page.getByRole('radio', { name: 'Pen' }).click();
    await page.getByRole('radio', { name: 'Blue' }).click();
    await drag(page, ink, [
      [0.06, 0.09],
      [0.2, 0.095],
      [0.36, 0.09],
    ]);
    await page.getByRole('img', { name: 'Ink: 1 stroke' }).waitFor();

    // The highlighter keeps its own colour and width: yellow, over the third line.
    await page.getByRole('radio', { name: 'Highlighter' }).click();
    await page.getByRole('radio', { name: 'Yellow', checked: true }).waitFor();
    await page.getByRole('radio', { name: 'Thick' }).click();
    await drag(page, ink, [
      [0.05, 0.139],
      [0.5, 0.139],
    ]);
    await page.getByRole('img', { name: 'Ink: 2 strokes' }).waitFor();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/notebook.png` });

    // The eraser takes the stroke it crosses; undo gives it back, redo takes it again.
    await page.getByRole('radio', { name: 'Eraser' }).click();
    expect(await page.getByRole('radio', { name: 'Yellow' }).count()).toBe(0);
    await drag(page, ink, [
      [0.2, 0.05],
      [0.2, 0.085],
    ]);
    await page.getByRole('img', { name: 'Ink: 1 stroke' }).waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByRole('img', { name: 'Ink: 2 strokes' }).waitFor();
    await page.getByRole('button', { name: 'Redo' }).click();
    await page.getByRole('img', { name: 'Ink: 1 stroke' }).waitFor();
    await page.getByRole('button', { name: 'Undo' }).click();

    // A second page; the first is saved on the way out and comes back as it was.
    await pages.getByRole('button', { name: 'New page' }).click();
    await expect.poll(() => title.inputValue()).toBe('Untitled page');
    await page.getByRole('img', { name: 'No ink' }).waitFor();
    await pages.getByRole('button', { name: /OSI model/ }).click();
    await page.getByRole('img', { name: 'Ink: 2 strokes' }).waitFor();
    expect(await text.inputValue()).toContain('Application, presentation, session.');

    // Closing the window right after typing loses nothing: the last words are sent on the way.
    await text.press('Control+End');
    await page.keyboard.type(' Mnemonic: All People Seem To Need Data Processing.', { delay: 0 });

    // Still there after the app restarts, on the page the list opens first.
    await launched?.app.close();
    launched = null;
    const again = await start(true);
    await expect.poll(() => again.getByLabel('Page title').inputValue()).toBe('OSI model');
    await again.getByRole('img', { name: 'Ink: 2 strokes' }).waitFor();
    expect(await again.getByLabel('Page text').inputValue()).toContain('Data Processing.');

    // An empty page goes without a question; one with content asks first.
    await again.getByRole('button', { name: /Untitled page/ }).click();
    await expect.poll(() => again.getByLabel('Page title').inputValue()).toBe('Untitled page');
    await again.getByRole('button', { name: 'Delete page' }).click();
    await expect.poll(() => again.getByLabel('Page title').inputValue()).toBe('OSI model');
    await again.getByRole('button', { name: 'Delete page' }).click();
    const dialog = again.getByRole('alertdialog', { name: 'Delete this page?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await again.getByRole('button', { name: 'Delete page' }).click();
    await dialog.getByRole('button', { name: 'Delete the page' }).click();
    await again.getByText('No pages yet.', { exact: false }).waitFor();
  });
});

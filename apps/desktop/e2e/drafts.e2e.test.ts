// The Drafts screen in the real app: decide on drafted cards, edit one, save the kept ones to
// the collection in one action; and, from a captured page, draft again from the same capture,
// find the drafts still there after a restart and discard them. The Claude API is the stand-in
// of ./drafting, so nothing here leaves the machine.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { startFixtureServers, type FixtureServers } from '@jade/core/testing/fixture-server';
import type { Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  captureConfirmed,
  card,
  createCollection,
  enterApp,
  openCreate,
  openPage,
  panel,
  startWithReplay,
} from './drafting';
import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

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

async function start(answers: (unknown[] | { json: unknown })[]) {
  const started = await startWithReplay(userData.path, replay.path, answers, { withKey: true });
  launched = started;
  return started;
}

const PASTED = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');

const rows = (page: Page) => page.locator('.draft-table tbody tr');
const editor = (page: Page) => page.getByRole('complementary', { name: 'Draft' });
const selectedQuestion = (page: Page) =>
  page.locator('.draft-table tbody tr[aria-current="true"] .row-button').textContent();
const keepBoxes = (page: Page) =>
  Promise.all(
    [1, 2, 3].map((number) =>
      page.getByRole('checkbox', { name: `Keep draft ${String(number)}`, exact: true }).isChecked(),
    ),
  );

describe('Drafts screen', () => {
  it('decides with the keyboard, edits a draft and saves the kept ones in one action', async () => {
    const { page } = await start([
      [
        card('How long does a cache entry live?'),
        card('What is rendered first?'),
        {
          ...card('What invalidates the cached prefix?'),
          source: { section: 'Invalidation', excerpt: 'A sentence that the pasted text lacks' },
        },
      ],
    ]);
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(PASTED);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();

    // F11: nothing is a card yet. Every draft starts ticked.
    await page.getByRole('heading', { level: 1, name: '3 drafts · Notes' }).waitFor();
    await page.getByText('From pasted text · nothing is saved until you approve').waitFor();
    expect(await rows(page).count()).toBe(3);
    expect(await keepBoxes(page)).toEqual([true, true, true]);
    await page.getByRole('button', { name: 'Save 3 to collection' }).waitFor();
    // F12: an excerpt that is not in the captured text is pointed out, in the list and the editor.
    expect(await rows(page).getByText('Check the source').count()).toBe(1);
    await editor(page).getByRole('heading', { name: 'Draft 1 of 3 · § Flip cards' }).waitFor();
    expect(await editor(page).getByLabel('Source excerpt').inputValue()).toBe(
      'A cache entry lives for five minutes',
    );

    // The keys work right after the screen appears. J and K move; Space keeps or drops.
    await page.keyboard.press('j');
    await editor(page).getByRole('heading', { name: 'Draft 2 of 3 · § Flip cards' }).waitFor();
    expect(await selectedQuestion(page)).toBe('What is rendered first?');
    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'Save 2 to collection' }).waitFor();
    expect(await keepBoxes(page)).toEqual([true, false, true]);
    // A click on a question selects its draft, and Space is then about that draft.
    await rows(page).nth(2).locator('.row-button').click();
    await editor(page).getByText('This excerpt was not found in the captured text.').waitFor();
    await page.keyboard.press('Space');
    expect(await keepBoxes(page)).toEqual([true, false, false]);
    await page.keyboard.press('Space');
    expect(await keepBoxes(page)).toEqual([true, false, true]);
    await page.keyboard.press('j');
    expect(await selectedQuestion(page)).toBe('What invalidates the cached prefix?');

    // An edit that breaks a rule of a card is refused, in words, and the editor stays put.
    await editor(page).getByLabel('Explanation').fill('');
    await editor(page).getByRole('button', { name: 'Save changes' }).click();
    await editor(page)
      .getByRole('alert')
      .getByText(/explanation/i)
      .waitFor();
    await editor(page).getByLabel('Explanation').press('Escape');
    await page.keyboard.press('k');
    expect(await selectedQuestion(page)).toBe('What invalidates the cached prefix?');
    await editor(page).getByRole('button', { name: 'Revert' }).click();
    expect(await editor(page).getByRole('alert').count()).toBe(0);

    // E edits; while typing, the letters are text and not shortcuts. Moving on stores the edit.
    await page.keyboard.press('k');
    await page.keyboard.press('k');
    await editor(page).getByRole('heading', { name: 'Draft 1 of 3 · § Flip cards' }).waitFor();
    await page.keyboard.press('e');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('How long is a cache entry kept, by default?');
    expect(await editor(page).getByLabel('Question').inputValue()).toBe(
      'How long is a cache entry kept, by default?',
    );
    // A visit to another section does not lose what was typed and not stored yet.
    await page.keyboard.press('Escape');
    const sections = page.getByRole('navigation', { name: 'Sections' });
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
    await sections.getByRole('button', { name: 'Drafts' }).click();
    await editor(page).getByRole('heading', { name: 'Draft 1 of 3 · § Flip cards' }).waitFor();
    expect(await editor(page).getByLabel('Question').inputValue()).toBe(
      'How long is a cache entry kept, by default?',
    );
    await editor(page).getByRole('button', { name: 'Save changes' }).waitFor();
    expect(await rows(page).first().locator('.row-button').textContent()).toBe(
      'How long does a cache entry live?',
    );
    await editor(page).getByRole('radio', { name: 'Option 2 is correct' }).check();
    await editor(page).getByLabel('Option 2', { exact: true }).fill('Five minutes');
    await editor(page).getByLabel('Option 2', { exact: true }).press('Escape');
    await page.keyboard.press('j');
    await editor(page).getByRole('heading', { name: 'Draft 2 of 3 · § Flip cards' }).waitFor();
    expect(await rows(page).first().locator('.row-button').textContent()).toBe(
      'How long is a cache entry kept, by default?',
    );

    // One action saves what is still ticked; the capture and its drafts are gone.
    await page.getByRole('button', { name: 'Save 2 to collection' }).click();
    await page.getByRole('status').getByText('2 cards saved to Notes.').waitFor();
    await page.getByText('No drafts waiting.').waitFor();
    await page.getByRole('button', { name: 'Open the collection' }).click();
    await page.getByRole('heading', { level: 1, name: 'Notes' }).waitFor();
    await page.getByText(/^2 cards · /).waitFor();
  });

  it('drafts again from the same capture, keeps the drafts across a restart and discards them', async () => {
    const { app, page, log } = await start([
      [card('First question, first run?'), card('Second question, first run?')],
      [card('First question, second run?'), card('Second question, second run?')],
    ]);
    await createCollection(page, 'Prompt caching');
    await openCreate(page);
    // "Go" loads the address that was typed, not the one the field showed before.
    await openPage(page, servers.lessonUrl, 'go');
    expect(await page.getByLabel('Web address').inputValue()).toBe(servers.lessonUrl);
    await captureConfirmed(page);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();

    await page.getByRole('heading', { level: 1, name: '2 drafts · Prompt caching' }).waitFor();
    await page.getByText(/^From the capture of .+ · nothing is saved until you approve$/).waitFor();
    await page.getByRole('checkbox', { name: 'Keep draft 2' }).uncheck();
    await page.getByRole('button', { name: 'Save 1 to collection' }).waitFor();
    const captures = join(userData.path, 'captures');
    expect(readdirSync(captures)).toHaveLength(1);

    // F20: all drafts again from the same capture, with what should change (F19).
    await page.getByRole('button', { name: 'Regenerate all' }).click();
    await page.getByLabel('What should change? (optional)').fill('harder questions');
    await page.getByRole('button', { name: 'Regenerate', exact: true }).click();
    await page.getByRole('status').getByText('2 new drafts from the same capture.').waitFor();
    expect(await rows(page).first().locator('.row-button').textContent()).toBe(
      'First question, second run?',
    );
    await page.getByRole('button', { name: 'Save 2 to collection' }).waitFor();
    const { requests } = log();
    expect(requests).toHaveLength(2);
    const [first, second] = requests.map((request) => request.messages[0]?.content ?? []);
    if (!first || !second) throw new Error('expected two requests');
    const textOf = (content: typeof first) => content.map((block) => block.text ?? '').join('\n');
    // The same page text and the same kept images, read back from the device.
    expect(textOf(second)).toContain('Prompt caching stores a prefix');
    expect(first.filter((block) => block.type === 'image').length).toBeGreaterThan(0);
    expect(second.filter((block) => block.type === 'image')).toHaveLength(
      first.filter((block) => block.type === 'image').length,
    );
    expect(textOf(second)).toContain('harder questions');
    expect(textOf(second)).toContain('- Cards: 2\n- Options per card: 4');
    expect(textOf(first)).not.toContain('harder questions');
    expect(JSON.stringify(requests[1]?.system)).toContain('generation_profile');

    // Drafts live in the database: they are there after the app is closed and opened again.
    await app.close();
    launched = await launchApp(userData.path);
    const again = launched.page;
    await enterApp(again);
    await again
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Drafts' })
      .click();
    await again.getByRole('heading', { level: 1, name: '2 drafts · Prompt caching' }).waitFor();
    expect(await rows(again).first().locator('.row-button').textContent()).toBe(
      'First question, second run?',
    );

    // Discarding asks first, then drops the drafts, the capture and its files.
    await again.getByRole('button', { name: 'Discard all' }).click();
    await again.getByRole('button', { name: 'Discard them' }).click();
    await again.getByText('No drafts waiting.').waitFor();
    expect(existsSync(captures) ? readdirSync(captures) : []).toEqual([]);
    await again
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: 'Prompt caching' })
      .click();
    await again.getByText(/^0 cards · /).waitFor();
  });

  it('checks the quality of the drafts and shows what was found on the weak one', async () => {
    const { page, log } = await start([
      [card('How long does a cache entry live?'), card('What is rendered first?')],
      {
        json: {
          reviews: [
            { number: 1, verdict: 'ok', problems: [] },
            { number: 2, verdict: 'weak', problems: ['Two options could both be right.'] },
          ],
        },
      },
    ]);
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(PASTED);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();
    await page.getByRole('heading', { level: 1, name: '2 drafts · Notes' }).waitFor();

    // An edit not yet stored goes into the check and stays in the editor.
    await rows(page).nth(1).locator('.row-button').click();
    await editor(page).getByLabel('Question').fill('What is rendered first, tools or system?');
    await page.getByRole('button', { name: 'Check quality' }).click();
    await page.getByRole('status').getByText('Checked 2 drafts: 1 looks weak.').waitFor();
    expect(JSON.stringify(log().requests[1]?.messages)).toContain('tools or system?');
    expect(await editor(page).getByLabel('Question').inputValue()).toBe(
      'What is rendered first, tools or system?',
    );
    expect(await rows(page).getByText('Weak').count()).toBe(1);
    await rows(page).nth(0).locator('.row-button').click();
    await editor(page).getByText('The quality check found no problem.').waitFor();
    await rows(page).nth(1).locator('.row-button').click();
    await editor(page).getByText('Two options could both be right.').waitFor();
    // The check carries the generation profile, like every request (F4).
    expect(JSON.stringify(log().requests[1]?.system)).toContain('<generation_profile>');
    // Nothing was decided for the user: both drafts are still ticked.
    await page.getByRole('button', { name: 'Save 2 to collection' }).waitFor();
  });
});

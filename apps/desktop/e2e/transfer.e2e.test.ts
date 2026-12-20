// Export and import of a collection in the real app (F17, ADR 008). The system dialogs are
// replaced in the main process for the test, so it picks the paths without a person.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ElectronApplication, Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, openCreate, panel, startWithReplay } from './drafting';
import { createUserDataDir, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let replay: ReturnType<typeof createUserDataDir>;
let files: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
  replay = createUserDataDir();
  files = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
  replay.dispose();
  files.dispose();
});

const PASTED = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');

const collections = (page: Page) => page.getByRole('navigation', { name: 'Collections' });

/** The next save dialog answers `path`; the next open dialog answers `path` (null: cancel). */
async function answerDialogs(app: ElectronApplication, path: string | null): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    const answer = { canceled: chosen === null, filePath: chosen ?? undefined };
    const opened = { canceled: chosen === null, filePaths: chosen === null ? [] : [chosen] };
    dialog.showSaveDialog = (() =>
      Promise.resolve(answer)) as unknown as typeof dialog.showSaveDialog;
    dialog.showOpenDialog = () => Promise.resolve(opened);
  }, path);
}

describe('Export and import', () => {
  it('writes a collection with its reviews and reads it back as a new collection', async () => {
    launched = await startWithReplay(
      userData.path,
      replay.path,
      [[card('How long does a cache entry live?'), card('How long is the default lifetime?')]],
      { withKey: true },
    );
    const { app, page } = launched;
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(PASTED);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();
    await page.getByRole('button', { name: 'Save 2 to collection' }).click();
    await page.getByRole('status').getByText('2 cards saved to Notes.').waitFor();

    // One review, so the history has something in it.
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Review' })
      .click();
    await page.getByText('2 due today · 0 reviewed').waitFor();
    await page.keyboard.press('Space');
    await page.getByRole('group', { name: 'How well did you know it?' }).waitFor();
    await page.keyboard.press('4');
    await page.getByText('1 due today · 1 reviewed').waitFor();

    await collections(page).getByRole('button', { name: 'Notes' }).click();
    await page.getByRole('heading', { level: 1, name: 'Notes' }).waitFor();

    // A cancelled dialog writes nothing.
    const target = join(files.path, 'notes.json');
    await answerDialogs(app, null);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'Export…' }).click();
    await page.getByRole('form', { name: 'Export this collection' }).waitFor();
    expect(existsSync(target)).toBe(false);

    await answerDialogs(app, target);
    await page.getByLabel('Include the review history, so the schedule comes along').check();
    await page.getByRole('button', { name: 'Export…' }).click();
    await page
      .getByRole('status')
      .getByText(/^Exported 2 cards and 1 review to notes-\d{4}-\d{2}-\d{2}\.json\.$/)
      .waitFor({ state: 'attached' });
    const written = JSON.parse(readFileSync(target, 'utf8')) as {
      includesScheduling: boolean;
      cards: unknown[];
      reviewLogs: unknown[];
    };
    expect(written).toMatchObject({ includesScheduling: true });
    expect(written.cards).toHaveLength(2);
    expect(written.reviewLogs).toHaveLength(1);
    expect(readFileSync(target, 'utf8')).not.toContain('sk-ant-');

    // Read back: a new collection, opened, with the review that came along.
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Notes (imported)' }).waitFor();
    await page.getByText('2 cards · 1 due today · 1 source').waitFor();
    expect(await page.locator('.card-table tbody tr td:nth-child(4)').allTextContents()).toContain(
      'Review',
    );
    // The original is still there, next to the copy.
    expect(
      await collections(page)
        .getByRole('button', { name: /^Notes/ })
        .count(),
    ).toBe(2);

    // A file with a broken card is refused as a whole, and the card is named.
    const broken = JSON.parse(readFileSync(target, 'utf8')) as { cards: { question: string }[] };
    const second = broken.cards[1];
    if (!second) throw new Error('expected a card');
    second.question = ' ';
    const brokenPath = join(files.path, 'broken.json');
    writeFileSync(brokenPath, JSON.stringify(broken));
    await answerDialogs(app, brokenPath);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'This file was not imported' });
    await alert.getByText(/^Card 2 \(cards\[1\]\.question\)/).waitFor();
    expect(
      await collections(page)
        .getByRole('button', { name: /imported 2/ })
        .count(),
    ).toBe(0);
  });

  it('keeps the model and the reminder in Settings, and exports and imports from there', async () => {
    launched = await startWithReplay(
      userData.path,
      replay.path,
      [[card('How long does a cache entry live?'), card('How long is the default lifetime?')]],
      { withKey: true },
    );
    const { app, page } = launched;
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(PASTED);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();
    await page.getByRole('button', { name: 'Save 2 to collection' }).click();
    await page.getByRole('status').getByText('2 cards saved to Notes.').waitFor();

    const sections = page.getByRole('navigation', { name: 'Sections' });
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await expect.poll(() => page.getByLabel('Claude Sonnet 5.5 (default)').isChecked()).toBe(true);
    await page.getByLabel('Claude Opus 5.5').check();
    await expect.poll(() => page.getByLabel('At', { exact: true }).isDisabled()).toBe(true);
    await page.getByLabel('Remind me once a day when cards are waiting').check();
    await page.getByLabel('At', { exact: true }).fill('07:30');

    // Kept in the main process: still there after leaving Settings.
    await sections.getByRole('button', { name: 'Review' }).click();
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await expect.poll(() => page.getByLabel('Claude Opus 5.5').isChecked()).toBe(true);
    await expect
      .poll(() => page.getByLabel('Remind me once a day when cards are waiting').isChecked())
      .toBe(true);
    await expect.poll(() => page.getByLabel('At', { exact: true }).inputValue()).toBe('07:30');

    const target = join(files.path, 'from-settings.json');
    await answerDialogs(app, target);
    const exportForm = page.getByRole('form', { name: 'Export a collection' });
    await exportForm.getByRole('button', { name: 'Export…' }).click();
    await page
      .getByRole('status')
      .getByText(/^Exported 2 cards to notes-\d{4}-\d{2}-\d{2}\.json\.$/)
      .waitFor();
    expect(JSON.parse(readFileSync(target, 'utf8'))).toMatchObject({ includesScheduling: false });

    await page.getByRole('button', { name: 'Import a collection…' }).click();
    await page.getByRole('heading', { level: 1, name: 'Notes (imported)' }).waitFor();
  });
});

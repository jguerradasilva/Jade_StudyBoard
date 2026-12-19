// Sync through a folder in the real app (F25, ADR 013): two computers, one folder. The folder
// dialog is replaced in the main process for the test, so it picks the folder without a person.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ElectronApplication, Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCollection } from './drafting';
import { createUserDataDir, launchApp, postponeKeySetup, type LaunchedApp } from './launch';

let first: ReturnType<typeof createUserDataDir>;
let second: ReturnType<typeof createUserDataDir>;
let folder: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  first = createUserDataDir();
  second = createUserDataDir();
  folder = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  first.dispose();
  second.dispose();
  folder.dispose();
});

async function answerFolderDialog(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] });
  }, path);
}

async function chooseSyncFolder(launchedApp: LaunchedApp): Promise<Page> {
  const { app, page } = launchedApp;
  await answerFolderDialog(app, folder.path);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Settings' })
    .click();
  await page.getByRole('button', { name: 'Choose folder' }).click();
  return page;
}

describe('Sync', () => {
  it('carries a collection from one computer to another through the folder', async () => {
    launched = await launchApp(first.path);
    await postponeKeySetup(launched.page);
    await createCollection(launched.page, 'Shared deck');
    const page = await chooseSyncFolder(launched);
    await page.getByText(/Last sync just now\. Sent 1 collection\./).waitFor();
    await page.getByRole('status').getByText('Synced just now').waitFor();

    const written = readdirSync(folder.path);
    expect(written).toHaveLength(1);
    expect(written[0]).toMatch(/^jade-sync-dev_[0-9A-Z]{26}\.json$/);
    expect(readFileSync(join(folder.path, written[0] ?? ''), 'utf8')).toContain('Shared deck');
    await launched.app.close();

    launched = await launchApp(second.path);
    await postponeKeySetup(launched.page);
    const other = await chooseSyncFolder(launched);
    await other.getByText(/Received 1 collection\./).waitFor();
    await other
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: /Shared deck/ })
      .waitFor();
    expect(readdirSync(folder.path)).toHaveLength(2);

    await other.getByRole('button', { name: 'Stop syncing' }).click();
    await other.getByRole('status').getByText('Sync is not set up').waitFor();
  });
});

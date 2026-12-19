import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { _electron, type ElectronApplication, type Page } from 'playwright-core';

const APP_DIR = join(import.meta.dirname, '..');

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
}

/** A fresh directory for the data of one test, removed by `dispose`. */
export function createUserDataDir(): { path: string; dispose: () => void } {
  const path = mkdtempSync(join(tmpdir(), 'jade-e2e-'));
  return {
    path,
    dispose: () => {
      rmSync(path, { recursive: true, force: true });
    },
  };
}

/** Launches the built app (`pnpm build`) with its data in `userDataDir`. */
export async function launchApp(
  userDataDir: string,
  extraArgs: string[] = [],
  extraEnv: Record<string, string> = {},
): Promise<LaunchedApp> {
  // The interface follows the system language (ADR 023): English, unless a test asks for another.
  const lang = extraArgs.some((arg) => arg.startsWith('--lang=')) ? [] : ['--lang=en-US'];
  const args = [APP_DIR, `--user-data-dir=${userDataDir}`, ...lang, ...extraArgs];
  // Test machines only: containers and CI runners do not allow Chromium's process sandbox, and
  // have no GPU. The renderer still runs as a sandboxed renderer (no Node, no preload access).
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu');
  const env: Record<string, string> = { ...extraEnv };
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && !(name in env)) env[name] = value;
  }
  const app = await _electron.launch({ args, env });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

/** Gets past the first-run screen without a key, as a user who wants to look around first. */
export async function postponeKeySetup(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Set up later' }).click();
  await openCards(page);
}

/**
 * The app opens on the Board (ADR 025). Most tests are about the cards: this takes them there,
 * to the review screen, where the app used to open.
 */
export async function openCards(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Areas' })
    .getByRole('button', { name: 'Cards' })
    .click();
  await page.getByRole('navigation', { name: 'Sections' }).waitFor();
}

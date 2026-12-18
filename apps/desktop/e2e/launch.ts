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
export async function launchApp(userDataDir: string): Promise<LaunchedApp> {
  const args = [APP_DIR, `--user-data-dir=${userDataDir}`];
  // Test machines only: containers and CI runners do not allow Chromium's process sandbox, and
  // have no GPU. The renderer still runs as a sandboxed renderer (no Node, no preload access).
  if (process.platform === 'linux') args.push('--no-sandbox', '--disable-gpu');
  const app = await _electron.launch({ args });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

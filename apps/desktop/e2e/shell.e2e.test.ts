import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createUserDataDir,
  launchApp,
  openCards,
  postponeKeySetup,
  type LaunchedApp,
} from './launch';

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

/** Launches the app. `firstRun: false` is a later run: the key question was answered before. */
async function start(options: { firstRun?: boolean } = {}): Promise<LaunchedApp> {
  launched = await launchApp(userData.path);
  if (options.firstRun !== false) await postponeKeySetup(launched.page);
  else await openCards(launched.page);
  return launched;
}

describe('desktop shell', () => {
  it('opens the workspace on its own scheme, with an empty database', async () => {
    const { page } = await start();

    expect(page.url()).toBe('jade://app/index.html');
    expect(await page.title()).toBe('Jade StudyBoard');
    const sections = page.getByRole('navigation', { name: 'Sections' }).getByRole('button');
    expect(await sections.allTextContents()).toEqual([
      'Review',
      'Exam',
      'Create',
      'Drafts',
      'Stats',
    ]);
    const areas = page.getByRole('navigation', { name: 'Areas' }).getByRole('button');
    // The Pomodoro timer sits on the rail, between the areas and Settings.
    expect(await areas.allTextContents()).toEqual([
      'Board',
      'Cards',
      'Browser',
      'Notebook',
      'Calendar',
      'Music',
      '25:00',
      'Settings',
      'Hide',
    ]);
    await page.getByRole('heading', { level: 1, name: 'Review' }).waitFor();
    await page.getByText('There are no cards yet.').waitFor();
    await page.getByText('Sync is not set up').waitFor();
    expect(existsSync(join(userData.path, 'jade.db'))).toBe(true);

    // The colours come from the shared design tokens.
    const brand = await page
      .locator('.rail-logo')
      .evaluate((element) => getComputedStyle(element).color);
    expect(brand).toBe('rgb(0, 168, 107)');
  });

  it('puts the rail and the side panel away together, and remembers it (MVP 5)', async () => {
    const { page, app } = await start();
    const rail = page.getByRole('navigation', { name: 'Areas' });
    const panel = page.getByRole('navigation', { name: 'Sections' });
    const workWidth = async () => (await page.getByRole('main').boundingBox())?.width ?? 0;
    const before = await workWidth();

    // The button of the rail puts both away; a thin handle on the edge brings them back.
    await rail.getByRole('button', { name: 'Hide the side bars (Ctrl+B)' }).click();
    await rail.waitFor({ state: 'detached' });
    await panel.waitFor({ state: 'detached' });
    const handle = page.getByRole('button', { name: 'Show the side bars (Ctrl+B)' });
    expect((await handle.boundingBox())?.width).toBeLessThan(20);
    expect(await workWidth()).toBeGreaterThan(before + 250);
    await handle.click();
    await rail.waitFor();
    await panel.waitFor();
    await handle.waitFor({ state: 'detached' });

    // The shortcut does the same, from a field too, and the choice holds in the next run.
    await page.keyboard.press('Control+b');
    await rail.waitFor({ state: 'detached' });
    await page.keyboard.press('Control+b');
    await page.getByRole('button', { name: '+ New collection' }).click();
    await page.getByLabel('Collection name').fill('Bio');
    await page.keyboard.press('Control+b');
    await rail.waitFor({ state: 'detached' });
    await handle.waitFor();
    await app.close();

    launched = await launchApp(userData.path);
    const again = launched.page;
    await again.getByRole('button', { name: 'Show the side bars (Ctrl+B)' }).waitFor();
    expect(await again.getByRole('navigation', { name: 'Areas' }).count()).toBe(0);
    await again.getByRole('button', { name: 'Show the side bars (Ctrl+B)' }).click();
    await again.getByRole('navigation', { name: 'Areas' }).waitFor();
  });

  it('shows the detail panel on the screens that have one', async () => {
    const { page } = await start();
    const sections = page.getByRole('navigation', { name: 'Sections' });

    await page.getByRole('heading', { level: 1, name: 'Review' }).waitFor();
    expect(await page.getByRole('complementary', { name: 'Capture' }).count()).toBe(0);
    await sections.getByRole('button', { name: 'Create' }).click();
    await page.getByRole('complementary', { name: 'Capture' }).waitFor();
    // The editor of a draft is there when there are drafts (see drafts.e2e.test.ts).
    await sections.getByRole('button', { name: 'Drafts' }).click();
    await page.getByText('No drafts waiting.').waitFor();
    expect(await page.getByRole('complementary', { name: 'Draft' }).count()).toBe(0);
  });

  it('creates a collection through the bridge and keeps it after a restart', async () => {
    const first = await start();
    await first.page.getByRole('button', { name: '+ New collection' }).click();
    await first.page.getByRole('button', { name: 'Create collection' }).click();
    await first.page.getByRole('alert').waitFor();
    expect(await first.page.getByRole('alert').textContent()).not.toBe('');

    await first.page.getByLabel('Collection name').fill('Claude Associate');
    await first.page.getByRole('button', { name: 'Create collection' }).click();
    await first.page.getByRole('heading', { level: 1, name: 'Claude Associate' }).waitFor();
    await first.page.getByText('0 cards · 0 due today').waitFor();
    await first.page.getByRole('complementary', { name: 'Generation profile' }).waitFor();
    await first.app.close();

    const second = await start({ firstRun: false });
    const collections = second.page.getByRole('navigation', { name: 'Collections' });
    await collections.getByRole('button', { name: 'Claude Associate' }).waitFor();
  });
});

describe('security baseline', () => {
  it('runs the window sandboxed, isolated and without Node', async () => {
    const { app, page } = await start();

    // `getLastWebPreferences` is not part of Electron's documented API: if it goes away this
    // returns null and the test fails, which is the signal to find another way to read them.
    const preferences = await app.evaluate(({ BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0]?.webContents as
        { getLastWebPreferences?: () => Record<string, unknown> } | undefined;
      return contents?.getLastWebPreferences?.() ?? null;
    });
    expect(preferences).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
    });

    const page_ = await page.evaluate(() => {
      const scope = globalThis as Record<string, unknown>;
      return {
        require: typeof scope['require'],
        process: typeof scope['process'],
        buffer: typeof scope['Buffer'],
        bridge: Object.keys(scope['jade'] as object),
      };
    });
    expect(page_).toEqual({
      require: 'undefined',
      process: 'undefined',
      buffer: 'undefined',
      bridge: ['invoke', 'on'],
    });
  });

  it('refuses calls that are not in the contract', async () => {
    const { page } = await start();
    const results = await page.evaluate(async () => {
      const invoke = (globalThis as unknown as Window).jade.invoke as (
        channel: string,
        input: unknown,
      ) => Promise<unknown>;
      return {
        unknown: await invoke('fs:readFile', '/etc/passwd'),
        extraField: await invoke('collections:create', { name: 'A', id: 'col_1' }),
        wrongType: await invoke('workspace:summary', { dayEnd: 'never' }),
      };
    });
    expect(results.unknown).toMatchObject({ ok: false, code: 'forbidden' });
    expect(results.extraField).toMatchObject({ ok: false, code: 'invalid-input' });
    expect(results.wrongType).toMatchObject({ ok: false, code: 'invalid-input' });
  });

  it('keeps the window inside the app: no network, no navigation, no new windows', async () => {
    const { app, page } = await start();

    const fetched = await page.evaluate(async () => {
      try {
        await fetch('https://example.com/');
        return 'fetched';
      } catch {
        return 'blocked';
      }
    });
    expect(fetched).toBe('blocked');

    const opened = await page.evaluate(() => window.open('https://example.com/') === null);
    expect(opened).toBe(true);

    await page.evaluate(() => {
      window.location.href = 'https://example.com/';
    });
    await page.waitForTimeout(500);
    expect(page.url()).toBe('jade://app/index.html');
    expect(app.windows()).toHaveLength(1);

    // A path that tries to leave the renderer directory gets nothing.
    const status = await app.evaluate(async ({ net }) => {
      const response = await net.fetch('jade://app/..%2F..%2Fpackage.json');
      return response.status;
    });
    expect(status).toBe(404);
  });
});

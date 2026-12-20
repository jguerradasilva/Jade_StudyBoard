// Study music (ADR 031) in the real app: the saved playlists and the pane of YouTube Music.
// YouTube Music itself is out of reach on purpose (its name is mapped to a closed local port),
// so nothing here leaves the machine; a fixture page of core stands in for a page that loaded.
import { startFixtureServers, type FixtureServers } from '@jade/core/testing/fixture-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createUserDataDir, launchApp, postponeKeySetup, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let servers: FixtureServers;
let launched: LaunchedApp | null = null;

beforeEach(async () => {
  userData = createUserDataDir();
  servers = await startFixtureServers();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  servers.close();
  userData.dispose();
});

/** The pages of the capture session, as the main process holds them, in the window or not. */
function webPages(app: LaunchedApp['app']) {
  return app.evaluate(({ BrowserWindow, session, webContents }) => {
    const captureSession = session.fromPartition('persist:capture');
    const window = BrowserWindow.getAllWindows()[0];
    const inWindow = new Map<number, Electron.Rectangle>();
    for (const view of window?.contentView.children ?? []) {
      if ('webContents' in view) {
        const webView = view as Electron.WebContentsView;
        inWindow.set(webView.webContents.id, webView.getBounds());
      }
    }
    return webContents
      .getAllWebContents()
      .filter((contents) => contents.session === captureSession)
      .map((contents) => ({ url: contents.getURL(), bounds: inWindow.get(contents.id) ?? null }));
  });
}

async function waitForPages(
  app: LaunchedApp['app'],
  accept: (pages: Awaited<ReturnType<typeof webPages>>) => boolean,
) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const found = await webPages(app);
    if (accept(found)) return found;
    if (Date.now() > deadline) throw new Error(`Timed out; the pages are ${JSON.stringify(found)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function area(page: LaunchedApp['page'], name: string) {
  return page.getByRole('navigation', { name: 'Areas' }).getByRole('button', { name });
}

describe('study music', () => {
  it('keeps playlists, and plays on in its pane until the music is stopped', async () => {
    launched = await launchApp(userData.path, [
      '--host-rules=MAP music.youtube.com 127.0.0.1:9',
      '--host-resolver-rules=MAP music.youtube.com 127.0.0.1:9',
    ]);
    const { app, page } = launched;
    await postponeKeySetup(page);
    await area(page, 'Music').click();
    await page.getByText('Nothing saved yet.').waitFor();
    await page.getByText('Play something from the list, or open YouTube Music.').waitFor();

    // Only addresses of the two services are kept, without what trails them.
    await page
      .getByLabel('Address', { exact: true })
      .fill('https://example.com/playlist?list=PLabcdefghijklmnop');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Use an address of YouTube Music' }).waitFor();
    await page
      .getByLabel('Address', { exact: true })
      .fill('https://music.youtube.com/playlist?list=PLabcdefghijklmnop&si=tracking');
    await page.getByLabel('Name (optional)').fill('Lo-fi');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('“Lo-fi” is saved.').waitFor();
    await page
      .getByLabel('Address', { exact: true })
      .fill('spotify:playlist:37i9dQZF1DX8NTLI2TtZa6');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('“Spotify playlist” is saved.').waitFor();
    await page.getByRole('button', { name: 'Open “Spotify playlist” in Spotify' }).waitFor();
    expect(await webPages(app)).toEqual([]);

    // Playing opens the pane. The site is out of reach here, and the screen says so.
    const player = page.getByRole('region', { name: 'YouTube Music' });
    await page.getByRole('button', { name: 'Play “Lo-fi”' }).click();
    await player.getByRole('alert').waitFor();
    await waitForPages(app, (pages) => pages.length === 1);

    // A page that did load is drawn over the stage, beside the list.
    await app.evaluate(async ({ session, webContents }, url) => {
      const captureSession = session.fromPartition('persist:capture');
      const contents = webContents
        .getAllWebContents()
        .find((candidate) => candidate.session === captureSession);
      await contents?.loadURL(url);
    }, servers.lessonUrl);
    const [shown] = await waitForPages(
      app,
      (pages) => pages.length === 1 && pages[0]?.url === servers.lessonUrl && !!pages[0].bounds,
    );
    expect(shown?.bounds?.x).toBeGreaterThan(340);
    expect(shown?.bounds?.height).toBeGreaterThan(200);

    // In another area the pane is off the window and its page lives on, with a way to stop it.
    await area(page, 'Board').click();
    await waitForPages(
      app,
      (pages) => pages.length === 1 && pages[0]?.url === servers.lessonUrl && !pages[0].bounds,
    );
    await page.getByRole('button', { name: 'Stop the music' }).click();
    await waitForPages(app, (pages) => pages.length === 0);
    await page.getByRole('button', { name: 'Stop the music' }).waitFor({ state: 'detached' });

    // The saved entries are still there on the next visit.
    await area(page, 'Music').click();
    await page.getByRole('button', { name: 'Play “Lo-fi”' }).waitFor();
    await page.getByText('Play something from the list, or open YouTube Music.').waitFor();
  });
});

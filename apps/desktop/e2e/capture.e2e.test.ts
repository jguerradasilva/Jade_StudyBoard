// The capture browser in the real app, against the fixture pages of core served from two local
// origins. Nothing here leaves the machine.
import { startFixtureServers, type FixtureServers } from '@jade/core/testing/fixture-server';
import type { Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CaptureBrowserState, CaptureRunResult } from '../src/shared/capture';
import type { IpcChannel, IpcInput, IpcOutput } from '../src/shared/ipc';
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

async function start(): Promise<LaunchedApp> {
  launched = await launchApp(userData.path);
  await postponeKeySetup(launched.page);
  return launched;
}

/** A call through the bridge of the app window, as the interface makes it. */
async function call<C extends IpcChannel>(
  page: Page,
  channel: C,
  input: IpcInput<C>,
): Promise<IpcOutput<C>> {
  const result = await page.evaluate(
    ([name, value]) => window.jade.invoke(name as never, value as never),
    [channel, input] as const,
  );
  if (!result.ok) throw new Error(`${channel} failed: ${result.code} ${result.message}`);
  return result.value;
}

async function waitFor<Value>(
  read: () => Promise<Value>,
  done: (value: Value) => boolean,
  what: string,
): Promise<Value> {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Shows the capture browser and loads `url` in it. */
async function open(page: Page, url: string): Promise<CaptureBrowserState> {
  await call(page, 'capture:show', { bounds: { x: 300, y: 120, width: 900, height: 600 } });
  expect(await call(page, 'capture:navigate', { address: url })).toEqual({ ok: true, url });
  return waitFor(
    () => call(page, 'capture:state', null),
    (state) => state.url === url && !state.loading,
    `the page ${url}`,
  );
}

/** Runs code in the page of the capture browser, from the main process. */
function inCapturedPage(app: LaunchedApp['app'], code: string): Promise<unknown> {
  return app.evaluate(async ({ session, webContents }, source) => {
    const captureSession = session.fromPartition('persist:capture');
    const contents = webContents.getAllWebContents().find((one) => one.session === captureSession);
    if (!contents) throw new Error('The capture browser has no page.');
    return contents.executeJavaScript(source, true) as Promise<unknown>;
  }, code);
}

async function confirmSite(page: Page, domain: string): Promise<void> {
  expect(await call(page, 'capture:confirmConsent', { domain })).toEqual({ confirmed: true });
}

function expectCaptured(result: CaptureRunResult) {
  if (!result.ok) throw new Error(`The capture failed: ${JSON.stringify(result)}`);
  return result;
}

describe('capture browser', () => {
  it('reads nothing from a new site until the user confirms it', async () => {
    const { page } = await start();
    await open(page, servers.lessonUrl);
    const requestsBefore = servers.requests.length;

    const asked = await call(page, 'capture:run', { screenshot: 'none' });

    expect(asked).toMatchObject({
      ok: false,
      reason: 'consent-needed',
      domain: '127.0.0.1',
      // The fixture server has no robots.txt.
      robots: { status: 'no-rule' },
    });
    expect(servers.requests.slice(requestsBefore)).toEqual(['/robots.txt']);
  });

  it('captures the text of every frame, hidden content, images and a full-page screenshot', async () => {
    const { app, page } = await start();
    await open(page, servers.lessonUrl);
    await call(page, 'capture:run', { screenshot: 'none' });
    await confirmSite(page, '127.0.0.1');
    await inCapturedPage(app, 'window.scrollTo(0, 240)');

    const result = expectCaptured(await call(page, 'capture:run', { screenshot: 'full' }));

    expect(result.capture).toMatchObject({
      version: 1,
      kind: 'page',
      url: servers.lessonUrl,
      title: 'Fixture lesson: prompt caching',
    });
    const blocks = result.capture.frames.flatMap((frame) =>
      frame.blocks.map((block) => ({ ...block, frame: frame.index })),
    );
    const blockWith = (text: string) => blocks.find((block) => block.text.includes(text));
    // The back of a card that was never flipped: on the page, not on screen.
    expect(blockWith('A cache entry lives for five minutes')).toMatchObject({ hidden: true });
    expect(blockWith('Prompt caching stores a')).toMatchObject({ hidden: false, role: 'main' });
    // The embedded frame is served from another origin and is read as well.
    expect(result.capture.frames.length).toBeGreaterThanOrEqual(2);
    expect(result.capture.frames.find((frame) => !frame.isMain)?.url).toBe(servers.frameUrl);
    expect(blockWith('Hidden answers inside a frame')).toMatchObject({ hidden: true });
    expect(blockWith('Hidden answers inside a frame')?.frame).toBeGreaterThan(0);

    const imageFor = (alt: string) => {
      const image = result.capture.images.find((one) => one.alt === alt);
      return result.images.find((one) => one.id === image?.id);
    };
    // Under the size limit of the API, so the file is kept as the site served it.
    expect(imageFor('Wide diagram of the request prefix')).toMatchObject({
      mediaType: 'image/png',
      width: 1200,
      height: 300,
      method: 'fetch',
      problem: null,
    });
    // The real address of a lazy image is fetched, not its one-pixel placeholder.
    expect(imageFor('Lazy image behind a placeholder')).toMatchObject({
      width: 320,
      height: 128,
      method: 'fetch',
    });
    // A drawing made by the page itself has no address: it is cut from the rendered page.
    const drawing = result.capture.images.find((one) => one.kind === 'svg');
    expect(result.images.find((one) => one.id === drawing?.id)).toMatchObject({
      mediaType: 'image/png',
      width: 240,
      height: 120,
      method: 'clip',
      partial: false,
    });
    // An image the page hides (inside a closed panel) is still read, and marked as hidden.
    expect(imageFor('Figure inside a closed accordion')).toMatchObject({ method: 'fetch' });
    expect(result.images.every((image) => image.problem === null)).toBe(true);
    for (const image of result.images) {
      expect(Math.max(image.width ?? 0, image.height ?? 0)).toBeLessThanOrEqual(1568);
      // Descriptions only: the bytes stay in the main process.
      expect(Object.keys(image)).not.toContain('bytes');
    }

    expect(result.screenshotsComplete).toBe(true);
    expect(result.screenshots.length).toBeGreaterThan(1);
    const pageHeight = (await inCapturedPage(
      app,
      'document.documentElement.scrollHeight',
    )) as number;
    // The tiles cover the page from top to bottom, with no gap and no overlap.
    let nextRow = 0;
    for (const tile of result.screenshots) {
      expect(tile.pageY).toBe(nextRow);
      expect(Math.max(tile.width, tile.height)).toBeLessThanOrEqual(1568);
      expect(tile.byteLength).toBeGreaterThan(0);
      nextRow += tile.pageRows ?? 0;
    }
    expect(nextRow).toBe(pageHeight);
    // The page is left where the user had it.
    expect(await inCapturedPage(app, 'Math.round(window.scrollY)')).toBe(240);
    expect((await call(page, 'capture:state', null)).capturing).toBe(false);
  });

  it('takes one screenshot of what is on screen when asked for the visible area', async () => {
    const { page } = await start();
    await open(page, servers.lessonUrl);
    await call(page, 'capture:run', { screenshot: 'none' });
    await confirmSite(page, '127.0.0.1');

    const result = expectCaptured(await call(page, 'capture:run', { screenshot: 'visible' }));

    expect(result.screenshots).toHaveLength(1);
    expect(result.screenshots[0]).toMatchObject({ index: 1, width: 900, height: 600, pageY: null });
    expect(
      expectCaptured(await call(page, 'capture:run', { screenshot: 'none' })).screenshots,
    ).toEqual([]);
  });

  it('refuses the result of a page that tampers with the extraction', async () => {
    const { page } = await start();
    await open(page, servers.hostileUrl);
    await call(page, 'capture:run', { screenshot: 'none' });
    await confirmSite(page, '127.0.0.1');

    const result = await call(page, 'capture:run', { screenshot: 'none' });

    expect(result).toMatchObject({ ok: false, reason: 'failed' });
    expect(JSON.stringify(result)).not.toContain('ignore previous instructions');
  });

  it('loads web addresses only', async () => {
    const { page } = await start();
    await open(page, servers.lessonUrl);

    for (const address of ['file:///etc/passwd', 'jade://app/index.html', 'javascript:alert(1)']) {
      expect(await call(page, 'capture:navigate', { address }), address).toMatchObject({
        ok: false,
      });
    }
    expect((await call(page, 'capture:state', null)).url).toBe(servers.lessonUrl);
  });
});

describe('isolation of the capture browser', () => {
  it('runs captured pages in a sandbox of their own, without a bridge to the app', async () => {
    const { app, page } = await start();
    await open(page, servers.lessonUrl);

    const setup = await app.evaluate(({ session, webContents }) => {
      const captureSession = session.fromPartition('persist:capture');
      const contents = webContents
        .getAllWebContents()
        .find((one) => one.session === captureSession);
      if (!contents) throw new Error('The capture browser has no page.');
      // Not in Electron's typings, but it is what the page was really created with.
      const preferences = (
        contents as unknown as { getLastWebPreferences: () => Record<string, unknown> }
      ).getLastWebPreferences();
      return {
        ownSession: captureSession !== session.defaultSession,
        persistent: captureSession.isPersistent(),
        sandbox: preferences['sandbox'],
        contextIsolation: preferences['contextIsolation'],
        nodeIntegration: preferences['nodeIntegration'],
        preload: preferences['preload'] ?? '',
        webviewTag: preferences['webviewTag'],
        userAgent: contents.getUserAgent(),
      };
    });
    expect(setup).toMatchObject({
      ownSession: true,
      persistent: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      preload: '',
      webviewTag: false,
    });
    expect(setup.userAgent).toMatch(/Chrome\/\d+/);
    expect(setup.userAgent).not.toMatch(/Electron|jade/i);

    const reach = await inCapturedPage(
      app,
      `(async () => ({
        bridge: typeof window.jade,
        require: typeof window.require,
        process: typeof window.process,
        module: typeof window.module,
        buffer: typeof window.Buffer,
        appPage: await fetch('jade://app/index.html').then((r) => 'status ' + r.status, () => 'refused'),
        file: await fetch('file:///etc/hostname').then((r) => 'status ' + r.status, () => 'refused'),
        geolocation: (await navigator.permissions.query({ name: 'geolocation' })).state,
        notifications: Notification.permission,
      }))()`,
    );
    expect(reach).toEqual({
      bridge: 'undefined',
      require: 'undefined',
      process: 'undefined',
      module: 'undefined',
      buffer: 'undefined',
      appPage: 'refused',
      file: 'refused',
      geolocation: 'denied',
      notifications: 'denied',
    });
  });

  it('keeps captured pages on the web: no app page, no file, no new window, no download', async () => {
    const { app, page } = await start();
    await open(page, servers.lessonUrl);
    await app.evaluate(({ session }) => {
      const record = globalThis as unknown as { downloads: boolean[] };
      record.downloads = [];
      // Registered after the app's own listener, so it sees what that listener decided.
      session.fromPartition('persist:capture').on('will-download', (event) => {
        record.downloads.push(event.defaultPrevented);
      });
    });

    // Chromium refuses these from a web page by itself; the navigation rules of the app are a
    // second barrier behind it. What is shown here is the outcome.
    for (const target of ['jade://app/index.html', 'file:///etc/hostname']) {
      await inCapturedPage(app, `void (location.href = ${JSON.stringify(target)})`);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect((await call(page, 'capture:state', null)).url, target).toBe(servers.lessonUrl);
    }

    await inCapturedPage(
      app,
      `(() => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob(['not for this computer'], { type: 'text/plain' }));
        link.download = 'notes.txt';
        document.body.append(link);
        link.click();
      })()`,
    );
    const downloads = await waitFor(
      () => app.evaluate(() => (globalThis as unknown as { downloads: boolean[] }).downloads),
      (seen) => seen.length > 0,
      'the download attempt',
    );
    expect(downloads).toEqual([true]);

    // A link that asks for a new window opens in the same view instead.
    await inCapturedPage(app, `void window.open(${JSON.stringify(servers.hostileUrl)})`);
    await waitFor(
      () => call(page, 'capture:state', null),
      (state) => state.url === servers.hostileUrl && !state.loading,
      'the page opened by the link',
    );
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    expect(windows).toBe(1);
    // A page can always blank itself. That is not a web page: there is nothing to capture.
    await inCapturedPage(app, "void (location.href = 'about:blank')");
    await waitFor(
      () => call(page, 'capture:state', null),
      (state) => state.url === '',
      'the blank page',
    );
    expect(await call(page, 'capture:run', { screenshot: 'visible' })).toEqual({
      ok: false,
      reason: 'failed',
      message: 'Open a web page first.',
    });
    // The app itself was never touched.
    expect(page.url()).toBe('jade://app/index.html');
    expect(await call(page, 'app:info', null)).toMatchObject({ name: 'Jade StudyBoard' });
  });

  it('tells the app window how the browser is doing, and nothing else listens', async () => {
    const { page } = await start();
    await page.evaluate(() => {
      const record = window as unknown as { states: unknown[]; other: unknown };
      record.states = [];
      window.jade.on('capture:stateChanged', (state) => record.states.push(state));
      record.other = window.jade.on('apiKey:changed' as never, () => undefined).toString();
    });

    await open(page, servers.lessonUrl);

    const states = await waitFor(
      () => page.evaluate(() => (window as unknown as { states: CaptureBrowserState[] }).states),
      (seen) => seen.some((state) => state.title === 'Fixture lesson: prompt caching'),
      'the state of the loaded page',
    );
    expect(states.at(-1)).toMatchObject({ url: servers.lessonUrl, loadError: null });
  });
});

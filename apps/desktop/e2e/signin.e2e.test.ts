// Google's sign-in in the web panes (ADR 032), in the real app. Google itself is out of reach on
// purpose: its sign-in host is mapped to a server of this test, so what is checked is what the
// app does (the name the browser goes by, where it changes, the refusal notice), not what Google
// answers. Nothing here leaves the machine.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createUserDataDir, launchApp, postponeKeySetup, type LaunchedApp } from './launch';

interface Seen {
  path: string;
  userAgent: string;
  hints: boolean;
}

let userData: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;
let site: Server;
let signIn: Server;
let siteOrigin = '';
const siteSeen: Seen[] = [];
const signInSeen: Seen[] = [];

const SIGN_IN = 'https://accounts.google.com';

/** A page whose title says which name the browser goes by in it, and where it is. */
function page(body: string): string {
  const title =
    "document.title = (navigator.userAgent.includes('Chrome/') ? 'CHROME' : 'PLAIN') + ' ' + location.pathname";
  return `<!doctype html><title>loading</title><body>${body}<script>${title}</script>`;
}

function note(seen: Seen[], request: IncomingMessage): string {
  const path = (request.url ?? '').split('?')[0] ?? '';
  seen.push({
    path,
    userAgent: request.headers['user-agent'] ?? '',
    hints: Object.keys(request.headers).some((name) => name.startsWith('sec-ch-ua')),
  });
  return path;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

beforeEach(async () => {
  userData = createUserDataDir();
  siteSeen.length = 0;
  signInSeen.length = 0;
  // A certificate for this run only; the app is started to accept it.
  const key = join(userData.path, 'sign-in-key.pem');
  const certificate = join(userData.path, 'sign-in-cert.pem');
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2'],
      ...['-keyout', key, '-out', certificate],
      ...['-subj', '/CN=accounts.google.com'],
    ],
    { stdio: 'ignore' },
  );
  site = createHttpServer((request, response) => {
    const path = note(siteSeen, request);
    if (path === '/start') {
      response.writeHead(302, { location: `${SIGN_IN}/v3/signin/identifier?via=site` }).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' }).end(
      page(
        `<a id="go" href="${SIGN_IN}/v3/signin/identifier">Continue with Google</a>
         <a id="start" href="/start">Continue by a redirect</a>
         <a id="next" href="/after">Next</a>`,
      ),
    );
  });
  signIn = createHttpsServer(
    { key: readFileSync(key), cert: readFileSync(certificate) },
    (request, response) => {
      const path = note(signInSeen, request);
      if (path === '/finish') {
        response.writeHead(302, { location: `${siteOrigin}/callback?code=once` }).end();
        return;
      }
      response.writeHead(200, { 'content-type': 'text/html' }).end(
        page(
          `<a id="finish" href="/finish">Sign in</a>
           <a id="refuse" href="/v3/signin/rejected?app_domain=site">Refuse</a>`,
        ),
      );
    },
  );
  siteOrigin = `http://127.0.0.1:${String(await listen(site))}`;
  await listen(signIn);
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  site.close();
  signIn.close();
  userData.dispose();
});

/** The one page of the capture session, as the main process holds it. */
function pane(app: LaunchedApp['app']) {
  return app.evaluate(({ session, webContents }) => {
    const captureSession = session.fromPartition('persist:capture');
    const contents = webContents
      .getAllWebContents()
      .find((candidate) => candidate.session === captureSession);
    if (!contents) return null;
    return {
      url: contents.getURL(),
      title: contents.getTitle(),
      loading: contents.isLoading(),
      userAgent: contents.getUserAgent(),
    };
  });
}

type PaneNow = NonNullable<Awaited<ReturnType<typeof pane>>>;

async function waitForPane(app: LaunchedApp['app'], accept: (now: PaneNow) => boolean) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const now = await pane(app);
    if (now && !now.loading && accept(now)) return now;
    if (Date.now() > deadline) throw new Error(`Timed out; the pane is ${JSON.stringify(now)}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** Clicks a link of the page in the pane, as the user would. */
function follow(app: LaunchedApp['app'], id: string) {
  return app.evaluate(async ({ session, webContents }, link) => {
    const captureSession = session.fromPartition('persist:capture');
    const contents = webContents
      .getAllWebContents()
      .find((candidate) => candidate.session === captureSession);
    await contents?.executeJavaScript(`document.getElementById(${JSON.stringify(link)}).click()`);
  }, id);
}

describe("Google's sign-in in a web pane (ADR 032)", () => {
  it('goes by the sign-in name on the sign-in pages only, and offers the way out', async () => {
    const port = String((signIn.address() as AddressInfo).port);
    launched = await launchApp(userData.path, [
      `--host-resolver-rules=MAP accounts.google.com 127.0.0.1:${port}`,
      // A proxy of the machine would resolve the name itself and reach the real host.
      '--no-proxy-server',
      '--ignore-certificate-errors',
    ]);
    const { app, page: window } = launched;
    await postponeKeySetup(window);
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      (globalThis as { openedOutside?: string[] }).openedOutside = opened;
      shell.openExternal = (url) => {
        opened.push(url);
        return Promise.resolve();
      };
    });
    const openedOutside = () =>
      app.evaluate(() => (globalThis as { openedOutside?: string[] }).openedOutside ?? []);

    await window
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Browser' })
      .click();
    const address = window.getByLabel('Assistant: Web address');
    await address.fill(`${siteOrigin}/login`);
    await address.press('Enter');
    const own = await waitForPane(app, (now) => now.title === 'CHROME /login');
    expect(own.userAgent).toContain(' Chrome/');
    expect(own.userAgent).not.toContain('Electron');

    // A link to the sign-in: the request and the page both go by the name without Chrome.
    await follow(app, 'go');
    const signingIn = await waitForPane(app, (now) => now.title === 'PLAIN /v3/signin/identifier');
    expect(signingIn.url).toBe(`${SIGN_IN}/v3/signin/identifier`);
    expect(signingIn.userAgent).toMatch(/^Mozilla\/5\.0 .*\(KHTML, like Gecko\) Safari\/[\d.]+$/);
    expect(signInSeen.map((seen) => seen.path)).toEqual(['/v3/signin/identifier']);

    // Back on the site with the one-time code: asked for once, and the own name returns.
    await follow(app, 'finish');
    await waitForPane(
      app,
      (now) => now.url === `${siteOrigin}/callback?code=once` && now.userAgent === own.userAgent,
    );
    expect(siteSeen.filter((seen) => seen.path === '/callback')).toHaveLength(1);
    await follow(app, 'next');
    await waitForPane(app, (now) => now.title === 'CHROME /after');
    expect(siteSeen.at(-1)).toMatchObject({ path: '/after', userAgent: own.userAgent });
    await window
      .getByRole('toolbar', { name: 'Assistant' })
      .getByRole('button', { name: 'Open this page in the system browser' })
      .click();
    await expect.poll(openedOutside).toEqual([`${siteOrigin}/after`]);

    // A site that redirects to the sign-in: the page ends up under the sign-in name too.
    await address.fill(`${siteOrigin}/login`);
    await address.press('Enter');
    await waitForPane(app, (now) => now.title === 'CHROME /login');
    await follow(app, 'start');
    const redirected = await waitForPane(app, (now) => now.title === 'PLAIN /v3/signin/identifier');
    expect(redirected.url).toBe(`${SIGN_IN}/v3/signin/identifier?via=site`);
    expect(redirected.userAgent).toBe(signingIn.userAgent);

    // Google never saw the Chrome token, the name of the app or of Electron, nor browser hints.
    expect(signInSeen.length).toBeGreaterThanOrEqual(3);
    for (const seen of signInSeen) {
      expect(seen, seen.path).toEqual({ ...seen, userAgent: signingIn.userAgent, hints: false });
    }
    // No other site saw the sign-in name on a page of its own, apart from the return above.
    for (const seen of siteSeen.filter((entry) => entry.path !== '/callback')) {
      expect(seen.userAgent, seen.path).toBe(own.userAgent);
    }

    // Google refuses all the same: the app says so and offers the page the user came from.
    await follow(app, 'refuse');
    await waitForPane(app, (now) => now.url.startsWith(`${SIGN_IN}/v3/signin/rejected`));
    await window.getByText('Google did not accept the sign-in inside this browser.').waitFor();
    await window.getByRole('button', { name: 'Open in the system browser' }).click();
    await expect.poll(openedOutside).toEqual([`${siteOrigin}/after`, `${siteOrigin}/login`]);

    // Leaving the refusal takes the notice away.
    await address.fill(`${siteOrigin}/login`);
    await address.press('Enter');
    await waitForPane(app, (now) => now.title === 'CHROME /login');
    await window
      .getByText('Google did not accept the sign-in inside this browser.')
      .waitFor({ state: 'detached' });
  });
});

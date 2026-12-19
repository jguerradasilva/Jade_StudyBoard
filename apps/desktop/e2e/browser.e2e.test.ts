// The study browser (ADR 024) in the real app: the lesson and the assistant side by side, against
// the fixture pages of core. Nothing here leaves the machine.
import { startFixtureServers, type FixtureServers } from '@jade/core/testing/fixture-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, openCreate, panel } from './drafting';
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

const LESSON = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');

/** The pages of the two panes, as the main process holds them: address and place in the window. */
function panes(app: LaunchedApp['app']) {
  return app.evaluate(({ BrowserWindow, session }) => {
    const captureSession = session.fromPartition('persist:capture');
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return [];
    return window.contentView.children
      .filter((view) => 'webContents' in view)
      .map((view) => view as Electron.WebContentsView)
      .filter((view) => view.webContents.session === captureSession)
      .map((view) => ({ url: view.webContents.getURL(), bounds: view.getBounds() }));
  });
}

async function waitForPanes(app: LaunchedApp['app'], count: number) {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const found = await panes(app);
    if (found.length === count && found.every((pane) => pane.url !== '')) return found;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${String(count)} panes`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function openBrowser(page: LaunchedApp['page']) {
  return page
    .getByRole('navigation', { name: 'Areas' })
    .getByRole('button', { name: 'Browser' })
    .click();
}

describe('the study browser', () => {
  it('shows the lesson and the assistant side by side, each with its own page', async () => {
    launched = await launchApp(userData.path);
    const { app, page } = launched;
    await postponeKeySetup(page);
    await openBrowser(page);
    await page
      .getByRole('region', { name: 'Lesson' })
      .getByText('Open the lesson you are')
      .waitFor();
    await page.getByText('Open a chat next to the lesson.').waitFor();
    for (const name of ['Claude', 'ChatGPT', 'Gemini']) {
      await page
        .getByRole('group', { name: 'Open a chat' })
        .getByRole('button', { name })
        .waitFor();
    }

    const lesson = page.getByLabel('Lesson: Web address');
    await lesson.fill(servers.lessonUrl);
    await lesson.press('Enter');
    const assistant = page.getByLabel('Assistant: Web address');
    await assistant.fill(servers.hostileUrl);
    await assistant.press('Enter');

    const [left, right] = (await waitForPanes(app, 2)).sort((a, b) => a.bounds.x - b.bounds.x);
    expect(left?.url).toBe(servers.lessonUrl);
    expect(right?.url).toBe(servers.hostileUrl);
    // Side by side: the assistant starts where the lesson ends.
    expect((left?.bounds.x ?? 0) + (left?.bounds.width ?? 0)).toBeLessThanOrEqual(
      right?.bounds.x ?? 0,
    );

    // One pane at a time takes the other out of the window.
    await page
      .getByRole('group', { name: 'Panes on show' })
      .getByRole('button', { name: 'Lesson' })
      .click();
    expect((await waitForPanes(app, 1))[0]?.url).toBe(servers.lessonUrl);

    // The lesson is the page Create captures.
    await page.getByRole('button', { name: 'Create cards from this page' }).click();
    await page.getByRole('button', { name: 'Capture page' }).waitFor();
    expect(await page.getByLabel('Web address', { exact: true }).inputValue()).toBe(
      servers.lessonUrl,
    );
  });

  it('answers a prompt of the chat mode next to the assistant', async () => {
    launched = await launchApp(userData.path);
    const { app, page } = launched;
    await page.getByRole('button', { name: 'Use the Claude chat instead' }).click();
    await page.getByRole('navigation', { name: 'Sections' }).waitFor();

    // A chat is already open in the assistant pane (a local page stands in for it).
    await openBrowser(page);
    const assistant = page.getByLabel('Assistant: Web address');
    await assistant.fill(servers.lessonUrl);
    await assistant.press('Enter');
    await waitForPanes(app, 1);

    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Cards' })
      .click();
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(LESSON);
    await panel(page).getByRole('button', { name: 'Draft 10 cards' }).click();

    const dialog = page.getByRole('dialog', { name: 'Ask Claude in the chat' });
    await dialog.waitFor();
    // While the dialog is on show, no web view covers it.
    expect(await panes(app)).toEqual([]);
    await dialog.getByRole('button', { name: 'Open the chat here' }).click();
    await dialog.waitFor({ state: 'detached' });

    const bar = page.getByRole('region', { name: 'Ask Claude in the chat' });
    await bar.waitFor();
    expect((await waitForPanes(app, 1))[0]?.url).toBe(servers.lessonUrl);
    await bar.getByRole('button', { name: 'Copy prompt' }).click();
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toContain('five minutes');

    const reply = [
      '```json',
      JSON.stringify({ cards: [card('How long does a cache entry live?')] }),
      '```',
    ].join('\n');
    await bar.getByLabel('Copy the whole reply of Claude and paste it here.').fill(reply);
    await bar.getByRole('button', { name: 'Use this answer' }).click();
    await page.getByRole('heading', { level: 1, name: '1 draft · Notes' }).waitFor();
  });
});

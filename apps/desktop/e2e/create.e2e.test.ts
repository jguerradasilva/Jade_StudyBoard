// The Create screen in the real app: open a page of the local fixture server in the capture
// browser, confirm the site, choose what to keep and draft cards. The Claude API is a stand-in
// that answers from a file (JADE_E2E_CLAUDE_REPLAY), so nothing here leaves the machine and the
// key typed below is never sent anywhere.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { startFixtureServers, type FixtureServers } from '@jade/core/testing/fixture-server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  FAKE_KEY,
  captureConfirmed,
  card,
  createCollection,
  openCreate,
  openPage,
  panel,
  startWithReplay,
} from './drafting';
import { createUserDataDir, type LaunchedApp } from './launch';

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

/** Where the capture browser is in the window, from the main process. Empty: not on show. */
function browserBounds(app: LaunchedApp['app']) {
  return app.evaluate(({ BrowserWindow }) =>
    (BrowserWindow.getAllWindows()[0]?.contentView.children ?? []).map((child) =>
      child.getBounds(),
    ),
  );
}

/** Starts the app with the stand-in for the Claude API, which will give `answers` in order. */
async function start(answers: unknown[][], options: { withKey: boolean }) {
  const started = await startWithReplay(userData.path, replay.path, answers, options);
  launched = started;
  return started;
}

describe('Create screen', () => {
  it('captures a page after the site is confirmed and drafts from the kept parts', async () => {
    const { app, page, log } = await start([[card('How long does a cache entry live?')]], {
      withKey: true,
    });
    await createCollection(page, 'Prompt caching');
    await openCreate(page);

    // F4: the panel shows the collection and its active profile.
    expect(await panel(page).getByLabel('Collection').inputValue()).not.toBe('');
    await panel(page).getByText('exam style · English · 4 options').waitFor();
    expect(await browserBounds(app)).toEqual([]);

    await openPage(page, servers.lessonUrl);
    // The browser sits exactly on the stage, next to the panel and never over it.
    const stage = await page.locator('.browser-stage').boundingBox();
    if (!stage) throw new Error('expected the stage');
    expect(await browserBounds(app)).toEqual([
      {
        x: Math.round(stage.x),
        y: Math.round(stage.y),
        width: Math.round(stage.width),
        height: Math.round(stage.height),
      },
    ]);
    expect(await page.getByLabel('Web address').inputValue()).toBe(servers.lessonUrl);

    // F23: the first capture on a site asks first, with what robots.txt says as information.
    await page.getByRole('button', { name: 'Capture page' }).click();
    const consent = panel(page).getByRole('group', { name: 'First capture on this site' });
    await consent.getByText('First capture on 127.0.0.1.').waitFor();
    await consent.getByText(/robots\.txt .* This is information only\./).waitFor();
    // Nothing was read yet: there is no part to choose from.
    expect(await panel(page).locator('.part').count()).toBe(0);
    await consent.getByRole('button', { name: 'I confirm, capture' }).click();

    // F9: the captured parts, with what is kept by default.
    await page.getByRole('heading', { name: 'Captured from this page' }).waitFor();
    const parts = panel(page).locator('.part');
    const kept = async () => {
      const state: Record<string, boolean> = {};
      for (const part of await parts.all()) {
        const label = (await part.locator('.part-label').textContent()) ?? '';
        state[label] = await part.getByRole('checkbox').isChecked();
      }
      return state;
    };
    const defaults = await kept();
    expect(defaults).toMatchObject({
      'Page text': true,
      'Hidden content': true,
      'Embedded content': true,
      'Wide diagram of the request prefix': true,
      Screenshot: false,
      'Menus and footer': false,
    });
    // Pictures of the image parts arrive from the main process as data addresses.
    await parts.locator('img.part-thumbnail').first().waitFor();
    expect(await parts.locator('img.part-thumbnail').first().getAttribute('src')).toMatch(
      /^data:image\//,
    );

    await parts.filter({ hasText: 'Hidden content' }).getByRole('checkbox').uncheck();
    for (const part of await parts.filter({ has: page.locator('img') }).all()) {
      await part.getByRole('checkbox').uncheck();
    }
    await parts
      .filter({ hasText: 'Wide diagram of the request prefix' })
      .getByRole('checkbox')
      .check();
    await panel(page).getByLabel('Focus').fill('only the flip cards');
    // F10: the options default comes from the profile; the count can be changed.
    expect(await panel(page).getByLabel('Options per card').inputValue()).toBe('4');
    await panel(page).getByRole('spinbutton', { name: 'Cards' }).fill('3');
    await panel(page).getByRole('button', { name: 'Draft 3 cards' }).click();

    // The drafts are stored and the app moves on to Drafts.
    await page.getByRole('heading', { level: 1, name: '1 draft · Prompt caching' }).waitFor();
    expect(await browserBounds(app)).toEqual([]);

    const { requests } = log();
    expect(requests).toHaveLength(1);
    const request = requests[0];
    if (!request) throw new Error('expected a request');
    const content = request.messages[0]?.content ?? [];
    const text = content.map((block) => block.text ?? '').join('\n');
    expect(content.filter((block) => block.type === 'image')).toHaveLength(1);
    expect(text).toContain('Prompt caching stores a prefix');
    expect(text).toContain('Lesson inside a frame');
    expect(text).not.toContain('[hidden]');
    expect(text).not.toContain('Fixture footer');
    expect(text).toContain('only the flip cards');
    expect(text).toContain('- Cards: 3\n- Options per card: 4');
    expect(JSON.stringify(request.system)).toContain('generation_profile');
    expect(JSON.stringify(request)).not.toContain(FAKE_KEY);

    // The kept image is on disk next to the database, for drafting again later.
    const captures = join(userData.path, 'captures');
    const [captureId = ''] = readdirSync(captures);
    const manifest = JSON.parse(
      readFileSync(join(captures, captureId, 'manifest.json'), 'utf8'),
    ) as { images: unknown[]; screenshots: unknown[] };
    expect(manifest.images).toHaveLength(1);
    expect(manifest.screenshots).toEqual([]);
  });

  it('marks the saved cards whose excerpt is gone when the page is captured again', async () => {
    const gone = {
      ...card('What did the old version of the page say?'),
      source: { section: '', excerpt: 'A sentence that is not on the page any more' },
    };
    const { page, log } = await start([[card('How long does a cache entry live?'), gone]], {
      withKey: true,
    });
    await createCollection(page, 'Prompt caching');
    await openCreate(page);
    await openPage(page, servers.lessonUrl);
    await captureConfirmed(page);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();
    await page.getByRole('button', { name: 'Save 2 to collection' }).click();
    await page.getByRole('status').getByText('2 cards saved to Prompt caching.').waitFor();

    // The same page again: the site was confirmed before, so it is read at once.
    await openCreate(page);
    await openPage(page, servers.lessonUrl);
    await page.getByRole('button', { name: 'Capture page' }).click();
    await page.getByRole('heading', { name: 'Captured from this page' }).waitFor();
    // The cards are checked as soon as the page is read: no draft request is needed for it.
    await panel(page)
      .getByText('This page changed: 1 saved card quotes text that is not on it any more.', {
        exact: false,
      })
      .waitFor();
    expect(log().requests).toHaveLength(1);

    await page
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: 'Prompt caching' })
      .click();
    await page
      .getByText('1 card quotes text that was not on the page when it was captured again')
      .waitFor();
    const rows = page.locator('.card-table tbody tr');
    expect(await rows.count()).toBe(2);
    expect(await rows.filter({ hasText: 'Page changed' }).count()).toBe(1);
    await page.getByRole('button', { name: 'Show them' }).click();
    await rows
      .filter({ hasText: 'How long does a cache entry live?' })
      .waitFor({ state: 'detached' });
    await rows.first().locator('.row-button').click();
    await page.getByText(/the excerpt of this card was not on it/).waitFor();
    await page.getByRole('button', { name: 'Mark as checked' }).click();
    await page.getByText('No card is marked any more.').waitFor();
    await page.getByRole('button', { name: 'Show all cards' }).click();
    await rows.nth(1).waitFor();
    expect(await rows.filter({ hasText: 'Page changed' }).count()).toBe(0);
  });

  it('keeps the capture through a visit to Settings, and says when the API fails', async () => {
    const { app, page, log } = await start([], { withKey: true });
    await createCollection(page, 'Prompt caching');
    await openCreate(page);
    await openPage(page, servers.lessonUrl);
    await captureConfirmed(page);
    const partCount = await panel(page).locator('.part').count();
    expect(partCount).toBeGreaterThan(4);

    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
    // The browser is not drawn over another section.
    expect(await browserBounds(app)).toEqual([]);

    await openCreate(page);
    expect(await browserBounds(app)).toHaveLength(1);
    expect(await panel(page).locator('.part').count()).toBe(partCount);

    // The stand-in has no answer: the API is "not available".
    await panel(page).getByRole('button', { name: 'Draft 10 cards' }).click();
    await panel(page)
      .getByRole('alert')
      .getByText('The Claude API is not available right now. Try again in a moment.')
      .waitFor();
    expect(log().requests).toHaveLength(1);
    // Nothing was stored, and the capture is still there to try again.
    expect(await panel(page).locator('.part').count()).toBe(partCount);
    await page.getByRole('button', { name: 'Drafts' }).click();
    await page.getByText('No drafts waiting.').waitFor();
    expect(existsSync(join(userData.path, 'captures'))).toBe(false);
  });

  it('drafts from pasted text, without a page or a question about a site', async () => {
    const { app, page, log } = await start([[card('How long does a cache entry live?')]], {
      withKey: true,
    });
    await createCollection(page, 'Notes');
    await openCreate(page);

    // Ctrl+Shift+V opens the paste box.
    await page.keyboard.press('Control+Shift+V');
    const box = page.getByLabel('Text to draft cards from');
    await box.waitFor();
    expect(
      await page.getByRole('button', { name: 'Paste text' }).getAttribute('aria-pressed'),
    ).toBe('true');
    const draft = panel(page).getByRole('button', { name: 'Draft 10 cards' });
    expect(await draft.isDisabled()).toBe(true);

    await box.fill(
      [
        'A cache entry lives for five minutes and each read renews it.',
        'Tools are rendered first, then the system prompt, then the messages.',
        'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
      ].join('\n\n'),
    );
    await draft.click();

    await page.getByRole('heading', { level: 1, name: '1 draft · Notes' }).waitFor();
    expect(await browserBounds(app)).toEqual([]);
    const { requests } = log();
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests[0]?.messages)).toContain('Tools are rendered first');
  });

  it('says that drafting needs an API key and leads to Settings', async () => {
    const { page, log } = await start([[card('Unused')]], { withKey: false });
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill('Some text to draft from.');

    await panel(page)
      .getByText('Drafting needs your Anthropic API key, or the Claude chat chosen in Settings.')
      .waitFor();
    expect(
      await panel(page)
        .getByRole('button', { name: /^Draft / })
        .isDisabled(),
    ).toBe(true);
    await panel(page).getByRole('button', { name: 'Open Settings' }).click();
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
    expect(log()).toEqual({ keyChecks: 0, requests: [] });
  });

  it('asks for a collection before anything can be drafted', async () => {
    const { page } = await start([], { withKey: true });
    await openCreate(page);
    await panel(page).getByText('Create a collection in the sidebar first').waitFor();
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill('Some text to draft from.');
    expect(
      await panel(page)
        .getByRole('button', { name: /^Draft / })
        .isDisabled(),
    ).toBe(true);
  });
});

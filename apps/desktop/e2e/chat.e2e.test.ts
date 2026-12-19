// The chat mode (ADR 022): drafting through the Claude chat by copy and paste, with no key. The
// stand-in for the API is there to show that no request goes to it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, openCreate, panel, startWithReplay } from './drafting';
import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let replay: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
  replay = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
  replay.dispose();
});

const LESSON = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');

describe('the Claude chat mode', () => {
  it('drafts from an answer pasted back from the chat, with no key and no API request', async () => {
    launched = await launchApp(userData.path);
    const { app, page } = launched;
    await page.getByRole('button', { name: 'Use the Claude chat instead' }).click();
    await page.getByRole('navigation', { name: 'Sections' }).waitFor();

    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(LESSON);
    await panel(page).getByRole('button', { name: 'Draft 10 cards' }).click();

    const dialog = page.getByRole('dialog', { name: 'Ask Claude in the chat' });
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Copy prompt' }).click();
    await dialog.getByRole('button', { name: 'Copied' }).waitFor();
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    expect(copied).toContain('<generation_profile>');
    expect(copied).toContain('Tools are rendered first');
    expect(copied).toContain('```json');

    // A reply that is not the asked JSON is refused, and the prompt stays.
    const answer = dialog.getByLabel("Copy Claude's whole reply and paste it here.");
    await answer.fill('Sure! Which topic should the cards cover?');
    await dialog.getByRole('button', { name: 'Use this answer' }).click();
    await dialog.getByRole('alert').waitFor();

    const reply = [
      'Here are your cards:',
      '```json',
      JSON.stringify({ cards: [card('How long does a cache entry live?')] }, null, 2),
      '```',
    ].join('\n');
    await answer.fill(reply);
    await dialog.getByRole('button', { name: 'Use this answer' }).click();

    await page.getByRole('heading', { level: 1, name: '1 draft · Notes' }).waitFor();
    expect(await dialog.count()).toBe(0);
  });

  it('is chosen in Settings, and Cancel ends the request without drafts', async () => {
    const started = await startWithReplay(userData.path, replay.path, [], { withKey: false });
    launched = started;
    const { page, log } = started;
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.getByLabel('Claude chat (copy and paste)').check();
    // The API key and the model belong to the API: they are not offered in the chat mode.
    await page.getByRole('heading', { name: 'Model' }).waitFor({ state: 'detached' });
    expect(await page.getByRole('heading', { name: 'Anthropic API key' }).count()).toBe(0);

    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(LESSON);
    await panel(page).getByRole('button', { name: 'Draft 10 cards' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ask Claude in the chat' });
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'detached' });
    // A cancel is quiet: the capture is still there to draft again.
    await panel(page)
      .getByRole('button', { name: 'Draft 10 cards' })
      .and(page.locator(':enabled'))
      .waitFor();
    expect(await panel(page).getByRole('alert').count()).toBe(0);
    expect(log()).toEqual({ keyChecks: 0, requests: [] });
  });
});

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
    const answer = dialog.getByLabel('Copy the whole reply of Claude and paste it here.');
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
      .getByRole('navigation', { name: 'Areas' })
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

  it('follows the provider chosen in Settings: its key, its model, its chat (ADR 028)', async () => {
    const started = await startWithReplay(userData.path, replay.path, [], { withKey: false });
    launched = started;
    const { page, log } = started;
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.getByRole('heading', { name: 'Anthropic API key' }).waitFor();
    await page.getByLabel('ChatGPT (OpenAI)').check();

    // Each provider has a key of its own, and a model picked from what the key can use.
    const key = page.getByRole('region', { name: 'OpenAI API key' });
    await key.getByText('No API key on this computer yet', { exact: false }).waitFor();
    await page.getByText('No model chosen yet.').waitFor();
    await page.getByText('Add your key first', { exact: false }).waitFor();
    await key.getByRole('button', { name: 'Add key' }).click();
    await key.getByLabel('API key').fill('sk-proj-e2e-not-a-real-key-000000000000');
    await key.getByRole('button', { name: 'Verify & save' }).click();
    await key.getByText('The key works.').waitFor();
    await page.getByText('Model in use: gpt-e2e').waitFor();
    await page.getByRole('button', { name: 'Choose another model' }).click();
    await expect
      .poll(() => page.getByRole('combobox', { name: 'Model' }).inputValue())
      .toBe('gpt-e2e');

    // The chat mode names the chat of the same provider.
    await page.getByLabel('ChatGPT chat (copy and paste)').check();
    await page.getByRole('heading', { name: 'OpenAI API key' }).waitFor({ state: 'detached' });
    await createCollection(page, 'Notes');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(LESSON);
    await panel(page).getByRole('button', { name: 'Draft 10 cards' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ask ChatGPT in the chat' });
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Open ChatGPT' }).waitFor();
    await dialog.getByLabel('Copy the whole reply of ChatGPT and paste it here.').fill('Hello!');
    await dialog.getByRole('button', { name: 'Use this answer' }).click();
    await dialog.getByText('Copy the whole reply of ChatGPT', { exact: false }).last().waitFor();
    await dialog.getByRole('alert').waitFor();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'detached' });

    // Back to Claude: its own key section, and nothing was asked of the Claude API meanwhile.
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.getByLabel('Claude (Anthropic)').check();
    await page.getByLabel('Anthropic API key', { exact: true }).check();
    await page.getByRole('heading', { name: 'Anthropic API key' }).waitFor();
    expect(log()).toEqual({ keyChecks: 0, requests: [] });
  });
});

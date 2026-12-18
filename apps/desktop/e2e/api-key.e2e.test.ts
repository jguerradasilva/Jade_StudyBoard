import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

// These tests never enter a key that could be sent to the API: the path that checks and stores a
// key is covered by the unit tests of the main process, with a stand-in for the API.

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

async function start(): Promise<LaunchedApp> {
  launched = await launchApp(userData.path);
  return launched;
}

describe('API key setup', () => {
  it('asks for the key on the first run and says where it will be kept', async () => {
    const { page } = await start();

    await page.getByRole('heading', { level: 1, name: 'Connect your Anthropic API key' }).waitFor();
    expect(await page.getByRole('navigation').count()).toBe(0);
    const input = page.getByLabel('API key');
    expect(await input.getAttribute('type')).toBe('password');
    await page
      .getByText('No account and no Jade server: requests go straight to Anthropic.')
      .waitFor();

    const status = await page.evaluate(() => window.jade.invoke('apiKey:status', null));
    expect(status).toMatchObject({ ok: true, value: { hasKey: false, setupPostponed: false } });
    const storage = status.ok ? status.value.storage : null;
    await page
      .getByText(
        storage === 'vault'
          ? 'Stored only on this computer, in the system keychain.'
          : 'This system has no keychain, so the key is kept only until you close the app.',
      )
      .waitFor();
  });

  it('refuses text that cannot be a key before any request, and stores nothing', async () => {
    const { page } = await start();

    await page.getByRole('button', { name: 'Verify & continue' }).click();
    expect(await page.getByRole('alert').textContent()).toBe('Enter your API key.');

    await page.getByLabel('API key').fill('not a key');
    await page.getByRole('button', { name: 'Verify & continue' }).click();
    await page.getByText('This does not look like an API key.', { exact: false }).waitFor();

    await page.getByRole('heading', { level: 1, name: 'Connect your Anthropic API key' }).waitFor();
    expect(readdirSync(userData.path)).not.toContain('api-key.bin');
  });

  it('lets the user set the key up later, and does not ask again on the next run', async () => {
    const first = await start();
    await first.page.getByRole('button', { name: 'Set up later' }).click();
    await first.page.getByRole('heading', { level: 1, name: 'Review' }).waitFor();
    await first.app.close();

    const second = await start();
    await second.page.getByRole('heading', { level: 1, name: 'Review' }).waitFor();
    expect(await second.page.getByRole('heading', { name: 'Connect your' }).count()).toBe(0);
  });

  it('offers Test and Add in Settings, and keeps the key out of the database', async () => {
    const { page } = await start();
    await page.getByRole('button', { name: 'Set up later' }).click();
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Settings' })
      .click();

    const section = page.getByRole('region', { name: 'Anthropic API key' });
    await section.getByText('No API key on this computer yet.', { exact: false }).waitFor();
    expect(await section.getByRole('button', { name: 'Test key' }).isDisabled()).toBe(true);

    await section.getByRole('button', { name: 'Add key' }).click();
    await section.getByLabel('API key').fill('two words');
    await section.getByRole('button', { name: 'Verify & save' }).click();
    await section.getByRole('alert').waitFor();
    await section.getByRole('button', { name: 'Cancel' }).click();
    await section.getByRole('button', { name: 'Add key' }).waitFor();

    const tested = await page.evaluate(() => window.jade.invoke('apiKey:test', null));
    expect(tested).toMatchObject({ ok: true, value: { ok: false, kind: 'missing' } });

    // What was typed is nowhere on disk.
    for (const name of ['jade.db', 'jade.db-wal']) {
      const file = join(userData.path, name);
      const text = readdirSync(userData.path).includes(name) ? readFileSync(file, 'latin1') : '';
      expect(text.includes('two words'), name).toBe(false);
    }
  });
});

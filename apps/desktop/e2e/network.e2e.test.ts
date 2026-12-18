import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createUserDataDir, launchApp, postponeKeySetup, type LaunchedApp } from './launch';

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

describe('local-first', () => {
  it('makes no network request of its own: not at start-up, not when text is typed', async () => {
    // Chromium writes every request of every part of the browser to this log, including the
    // ones that do not go through a window (component updates, spell-check dictionaries).
    const netLog = join(userData.path, 'net-log.json');
    launched = await launchApp(userData.path, [`--log-net-log=${netLog}`]);
    const { app, page } = launched;

    await page.getByLabel('API key').fill('typed, never sent');
    await postponeKeySetup(page);
    await page.getByRole('button', { name: '+ New collection' }).click();
    await page.getByLabel('Collection name').fill('Speling mistaek');
    await page.getByRole('button', { name: 'Create collection' }).click();
    await page.getByRole('heading', { level: 1, name: 'Speling mistaek' }).waitFor();
    // Background requests start a little after what triggers them.
    await page.waitForTimeout(4000);
    await app.close();
    launched = null;

    const log = readFileSync(netLog, 'utf8');
    const urls = [...log.matchAll(/"url":"([^"]+)"/g)].map((match) => match[1] ?? '');
    const hosts = [...log.matchAll(/"host":"([^"]+)"/g)].map((match) => match[1]);
    // The log is really there (it starts with Chromium's table of constants)...
    expect(log).toContain('"constants"');
    // ...and it names no address outside the app.
    expect([...new Set(urls.filter((url) => !url.startsWith('jade://app/')))]).toEqual([]);
    expect([...new Set(hosts)]).toEqual([]);
  });
});

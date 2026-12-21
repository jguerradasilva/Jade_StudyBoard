// What the tests of the Create and Drafts screens share: the stand-in for the Claude API
// (JADE_E2E_CLAUDE_REPLAY, answers from a file) and the steps that lead to a set of drafts.
// Nothing here leaves the machine, and the key typed below is never sent anywhere.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Page } from 'playwright-core';
import { expect } from 'vitest';

import { launchApp, postponeKeySetup, openCards } from './launch';

export const FAKE_KEY = 'sk-ant-api03-e2e-not-a-real-key-000000000000';

export function card(question: string) {
  return {
    question,
    options: [
      { id: 'a', text: 'Five minutes, renewed by each read' },
      { id: 'b', text: 'One hour, fixed' },
      { id: 'c', text: 'Until the next request' },
      { id: 'd', text: 'Twenty-four hours' },
    ],
    correctOptionIds: ['a'],
    explanation: 'An entry lasts five minutes by default and each read starts that time again.',
    source: { section: 'Flip cards', excerpt: 'A cache entry lives for five minutes' },
    tags: ['prompt caching'],
  };
}

export interface ReplayLog {
  keyChecks: number;
  requests: { system: unknown; messages: { content: { type: string; text?: string }[] }[] }[];
}

/**
 * Starts the app with the stand-in for the Claude API, which gives `answers` in order (each one a
 * list of cards, or `{ json }` for any other answer) and then answers as an API that is not
 * available.
 */
export async function startWithReplay(
  userDataPath: string,
  replayPath: string,
  answers: (unknown[] | { json: unknown })[],
  options: { withKey: boolean; env?: Record<string, string> },
) {
  const file = join(replayPath, 'answers.json');
  writeFileSync(
    file,
    JSON.stringify({
      answers: answers.map((answer) => ({
        model: 'claude-sonnet-5-5',
        stopReason: 'end_turn',
        refusalCategory: null,
        text: JSON.stringify(Array.isArray(answer) ? { cards: answer } : answer.json),
        fallbackUsed: false,
        usage: {
          inputTokens: 1,
          outputTokens: 1,
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: 0,
        },
      })),
    }),
  );
  const launched = await launchApp(userDataPath, [], {
    ...options.env,
    JADE_E2E_CLAUDE_REPLAY: file,
  });
  const { page } = launched;
  const log = (): ReplayLog =>
    existsSync(`${file}.log.json`)
      ? (JSON.parse(readFileSync(`${file}.log.json`, 'utf8')) as ReplayLog)
      : { keyChecks: 0, requests: [] };
  if (options.withKey) {
    await page.getByLabel('API key').fill(FAKE_KEY);
    await page.getByRole('button', { name: 'Verify & continue' }).click();
    await openCards(page);
    // The stand-in checked the key: the real API was not asked.
    expect(log().keyChecks).toBe(1);
  } else {
    await postponeKeySetup(page);
  }
  return { ...launched, log };
}

/**
 * Gets into an app that was started again on data it already has. Where the machine has no
 * keychain the key lived in memory only, so the first-run screen is back and is postponed.
 */
export async function enterApp(page: Page): Promise<void> {
  const areas = page.getByRole('navigation', { name: 'Areas' });
  const later = page.getByRole('button', { name: 'Set up later' });
  await areas.or(later).first().waitFor();
  if (await later.isVisible()) await later.click();
  await openCards(page);
}

export async function createCollection(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'New collection' }).click();
  await page.getByLabel('Collection name').fill(name);
  await page.getByRole('button', { name: 'Create collection' }).click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
}

export async function openCreate(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Create' })
    .click();
  await page.getByRole('toolbar', { name: 'Capture browser' }).waitFor();
}

/** Opens `url` in the capture browser, with Enter in the address field or a click on "Go". */
export async function openPage(
  page: Page,
  url: string,
  by: 'enter' | 'go' = 'enter',
): Promise<void> {
  await page.getByLabel('Web address').fill(url);
  if (by === 'enter') await page.getByLabel('Web address').press('Enter');
  // Held down for a moment, as a person's click is: the field loses the focus on the way down,
  // and what the page does about that has time to happen before the button is released.
  else await page.getByRole('button', { name: 'Go', exact: true }).click({ delay: 200 });
  // The capture button is usable once the page has loaded.
  await page.getByRole('button', { name: 'Capture page' }).and(page.locator(':enabled')).waitFor();
}

export async function captureConfirmed(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Capture page' }).click();
  await page.getByRole('button', { name: 'I confirm, capture' }).click();
  await page.getByRole('heading', { name: 'Captured from this page' }).waitFor();
}

export const panel = (page: Page) => page.getByRole('complementary', { name: 'Capture' });

// Video and audio on a card in the real app (ADR 030): a file is attached and plays in the
// window from the app itself, a link opens the player window, and a collection with media
// travels as a zip package. The system dialogs are replaced in the main process for the test.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { readZipDirectory } from '@jade/core';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, enterApp, openCreate, panel, startWithReplay } from './drafting';
import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let replay: ReturnType<typeof createUserDataDir>;
let files: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
  replay = createUserDataDir();
  files = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
  replay.dispose();
  files.dispose();
});

/** Set to a directory to keep pictures of the screens this test goes through. */
const SHOTS = process.env.JADE_E2E_SHOTS;

const PASTED = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');
const QUESTION = 'How long does a cache entry live?';
// A reserved name that never resolves: the player window opens and nothing is fetched.
const REMOTE = 'https://media.invalid/clips/lesson.mp3';

/** Half a second of silence as a WAV file: small, and a real file the player can read. */
function silentWav(): Buffer {
  const rate = 8000;
  const samples = rate / 2;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + samples * 2, 4);
  header.write('WAVEfmt ', 8, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(samples * 2, 40);
  return Buffer.concat([header, Buffer.alloc(samples * 2)]);
}

async function answerDialogs(app: ElectronApplication, path: string): Promise<void> {
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: false, filePath: chosen });
    dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [chosen] });
  }, path);
}

const editor = (page: Page) => page.getByRole('complementary', { name: 'Edit card' });
const questionMedia = (page: Page) =>
  editor(page).getByRole('group', { name: 'Video or audio with the question' });
const explanationMedia = (page: Page) =>
  editor(page).getByRole('group', { name: 'Video or audio with the explanation' });

/** The length of the audio on screen, in seconds, once the player has read the file. */
async function audioSeconds(page: Page): Promise<number> {
  return page
    .locator('audio.media-audio')
    .first()
    .evaluate(
      (element) =>
        new Promise<number>((resolve) => {
          const audio = element as HTMLAudioElement;
          if (audio.readyState >= 1) {
            resolve(audio.duration);
            return;
          }
          audio.addEventListener('loadedmetadata', () => {
            resolve(audio.duration);
          });
          audio.addEventListener('error', () => {
            resolve(-1);
          });
        }),
    );
}

describe('Card media', () => {
  it('attaches a file and a link to a card, plays them, and carries them in a package', async () => {
    launched = await startWithReplay(userData.path, replay.path, [[card(QUESTION)]], {
      withKey: true,
    });
    const { app, page } = launched;
    await createCollection(page, 'Listening');
    await openCreate(page);
    await page.getByRole('button', { name: 'Paste text' }).click();
    await page.getByLabel('Text to draft cards from').fill(PASTED);
    await panel(page)
      .getByRole('button', { name: /^Draft / })
      .click();
    await page.getByRole('button', { name: 'Save 1 to collection' }).click();
    await page.getByRole('status').getByText('1 card saved to Listening.').waitFor();
    await page
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: 'Listening' })
      .click();
    await page.getByRole('button', { name: QUESTION }).click();

    // A file that is not media is refused, with the reason.
    const fake = join(files.path, 'page.mp3');
    writeFileSync(fake, '<html></html>');
    await answerDialogs(app, fake);
    await questionMedia(page).getByRole('button', { name: 'Add a file…' }).click();
    await questionMedia(page)
      .getByRole('alert')
      .getByText(/does not hold what its name says/)
      .waitFor();

    // A real one is kept by the app and plays in the window, from the app itself.
    const clip = join(files.path, 'clip.wav');
    writeFileSync(clip, silentWav());
    await answerDialogs(app, clip);
    await questionMedia(page).getByRole('button', { name: 'Add a file…' }).click();
    await questionMedia(page).getByText('clip.wav · audio · 8 KB').waitFor();
    expect(await audioSeconds(page)).toBeCloseTo(0.5, 1);
    const [stored] = await page
      .locator('audio.media-audio')
      .evaluateAll((elements) => elements.map((element) => (element as HTMLAudioElement).src));
    expect(stored).toMatch(/^jade:\/\/app\/media\/[0-9a-f]{64}\.wav$/);

    // A link the app cannot play is refused; one it can is kept.
    await explanationMedia(page).getByRole('button', { name: 'Add a link' }).click();
    await page.getByLabel('Address of the video or audio').fill('https://example.com/lesson');
    await explanationMedia(page).getByRole('button', { name: 'Add', exact: true }).click();
    await explanationMedia(page)
      .getByRole('alert')
      .getByText(/YouTube address/)
      .waitFor();
    await page.getByLabel('Address of the video or audio').fill(REMOTE);
    await page.keyboard.press('Enter');
    await explanationMedia(page).getByText('Audio on the web · media.invalid').waitFor();
    if (SHOTS) await page.screenshot({ path: join(SHOTS, 'media-editor.png') });
    // The list marks the card, and the text of the card was not touched by any of this.
    await page.locator('.card-table').getByText('media', { exact: true }).waitFor();
    expect(await editor(page).getByRole('textbox', { name: 'Question' }).inputValue()).toBe(
      QUESTION,
    );

    // In a review the audio comes with the question; the link only after the answer, and it
    // plays in a window of its own, which goes away with the card.
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Review' })
      .click();
    await page.getByRole('heading', { level: 2, name: QUESTION }).waitFor();
    expect(await audioSeconds(page)).toBeCloseTo(0.5, 1);
    expect(await page.getByText('Audio on the web').count()).toBe(0);
    await page.keyboard.press('Space');
    await page.getByText('Audio on the web').waitFor();
    if (SHOTS) await page.screenshot({ path: join(SHOTS, 'media-review.png') });
    const opening = app.waitForEvent('window');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const player = await opening;
    expect(app.windows()).toHaveLength(2);
    const closing = player.waitForEvent('close');
    await page.keyboard.press('4');
    await closing;
    expect(app.windows()).toHaveLength(1);

    // The collection travels as a package: the JSON and the file, under the name of its hash.
    await page
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: 'Listening' })
      .click();
    const target = join(files.path, 'listening.zip');
    await answerDialogs(app, target);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await page.getByRole('button', { name: 'Export…' }).click();
    await page
      .getByRole('status')
      .getByText(
        /^Exported 1 card to listening-\d{4}-\d{2}-\d{2}\.zip\. 1 media file is in the package\.$/,
      )
      .waitFor({ state: 'attached' });
    const bytes = readFileSync(target);
    const names = (
      await readZipDirectory({
        size: bytes.length,
        read: (offset, length) => Promise.resolve(bytes.subarray(offset, offset + length)),
      })
    ).map((entry) => entry.name);
    expect(names).toEqual(['collection.json', expect.stringMatching(/^media\/[0-9a-f]{64}\.wav$/)]);
    expect(existsSync(`${target}.part`)).toBe(false);

    // Read back as a new collection, with its media.
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Listening (imported)' }).waitFor();
    await page.getByRole('button', { name: QUESTION }).click();
    await questionMedia(page).getByText('clip.wav · audio · 8 KB').waitFor();
    await explanationMedia(page).getByText('Audio on the web · media.invalid').waitFor();
    expect(await audioSeconds(page)).toBeCloseTo(0.5, 1);

    // Without the file on this computer (a card that came by sync before its file did), the
    // card says so where the player would be. A new start: the window keeps what it played.
    await app.close();
    rmSync(join(userData.path, 'media'), { recursive: true, force: true });
    launched = await launchApp(userData.path);
    const again = launched.page;
    await enterApp(again);
    await again
      .getByRole('navigation', { name: 'Collections' })
      .getByRole('button', { name: 'Listening (imported)' })
      .click();
    await again.getByRole('button', { name: QUESTION }).click();
    await questionMedia(again)
      .getByRole('note')
      .getByText(/“clip\.wav” is not on this computer yet/)
      .waitFor();

    // Removing the media takes it off the card.
    await questionMedia(again).getByRole('button', { name: 'Remove' }).click();
    await questionMedia(again).getByRole('button', { name: 'Add a file…' }).waitFor();
  });
});

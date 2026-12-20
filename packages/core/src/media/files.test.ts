import { describe, expect, it } from 'vitest';

import { createCards, deleteCard, setCardMedia } from '../db/repositories/cards';
import { createCollection } from '../db/repositories/collections';
import { mediaFileName } from '../schema/media';
import { createTestDatabase } from '../testing/db';
import { makeCard, makeMediaBytes } from '../testing/fixtures';
import {
  attachMediaFile,
  checkMediaFile,
  createMemoryMediaStore,
  listMediaInUse,
  readMediaLink,
  sha256Hex,
  sweepMediaFiles,
} from './files';

describe('sha256Hex', () => {
  it('matches the known hashes', () => {
    expect(sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('checkMediaFile', () => {
  const head = makeMediaBytes('mp4');

  it('accepts a file whose name and first bytes agree', () => {
    expect(checkMediaFile({ name: 'clip.mp4', bytes: 2000, head })).toEqual({
      ok: true,
      format: 'mp4',
    });
    // The same container holds an audio-only file.
    expect(checkMediaFile({ name: 'voice.M4A', bytes: 2000, head })).toMatchObject({
      format: 'm4a',
    });
  });

  it('refuses an empty file, a large one, another kind of file, and a name that lies', () => {
    const messageOf = (input: Parameters<typeof checkMediaFile>[0]) => {
      const result = checkMediaFile(input);
      return result.ok ? null : result.message;
    };
    expect(messageOf({ name: 'clip.mp4', bytes: 0, head })).toMatch(/empty/);
    expect(messageOf({ name: 'clip.mp4', bytes: 50 * 1024 * 1024 + 1, head })).toMatch(
      /larger than 50 MB/,
    );
    expect(messageOf({ name: 'clip.mov', bytes: 2000, head })).toMatch(/mp4, webm, mp3/);
    expect(messageOf({ name: 'clip.mp3', bytes: 2000, head })).toMatch(/\.mp3/);
    const script = new TextEncoder().encode('<script>alert(1)</script>');
    expect(messageOf({ name: 'clip.mp4', bytes: script.length, head: script })).toMatch(/\.mp4/);
  });
});

describe('attachMediaFile', () => {
  it('keeps the file under its hash and describes it for the card', async () => {
    const store = createMemoryMediaStore();
    const bytes = makeMediaBytes('mp3', 3, 500);
    const result = await attachMediaFile(store, { name: 'C:\\clips\\verb.mp3', bytes });
    if (!result.ok) throw new Error(result.message);
    expect(result.media).toEqual({
      kind: 'file',
      format: 'mp3',
      sha256: sha256Hex(bytes),
      bytes: 500,
      name: 'verb.mp3',
    });
    expect(await store.read(result.media)).toEqual(bytes);

    // The same file attached again is one file.
    await attachMediaFile(store, { name: '/home/me/other name.mp3', bytes });
    expect(store.size()).toBe(1);
  });

  it('stores nothing from a file it refuses', async () => {
    const store = createMemoryMediaStore();
    const result = await attachMediaFile(store, {
      name: 'page.mp4',
      bytes: new TextEncoder().encode('<html></html>'),
    });
    expect(result.ok).toBe(false);
    expect(store.size()).toBe(0);
  });
});

describe('readMediaLink', () => {
  it('reads an address the user typed, with spaces around it', () => {
    expect(readMediaLink('  https://youtu.be/dQw4w9WgXcQ \n')).toEqual({
      ok: true,
      media: { kind: 'link', url: 'https://youtu.be/dQw4w9WgXcQ' },
    });
    const refused = readMediaLink('https://example.com/lesson');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toMatch(/YouTube address/);
  });
});

describe('media files in use', () => {
  function setup() {
    const test = createTestDatabase();
    const store = createMemoryMediaStore();
    const collection = createCollection(test.context, { name: 'Listening' });
    const { question, options, correctOptionIds, explanation, source, tags } = makeCard(1);
    const content = { question, options, correctOptionIds, explanation, source, tags };
    const [first, second] = createCards(test.context, collection.id, [content, content]);
    if (!first || !second) throw new Error('cards were not created');
    const attach = async (seed: number) => {
      const result = await attachMediaFile(store, {
        name: `clip-${String(seed)}.mp3`,
        bytes: makeMediaBytes('mp3', seed),
      });
      if (!result.ok) throw new Error(result.message);
      return result.media;
    };
    return { ...test, store, first, second, attach };
  }

  it('lists each file once, of live cards only, links left out', async () => {
    const { context, first, second, attach } = setup();
    const shared = await attach(1);
    const own = await attach(2);
    setCardMedia(context, first.id, 'question', shared);
    setCardMedia(context, first.id, 'explanation', {
      kind: 'link',
      url: 'https://youtu.be/dQw4w9WgXcQ',
    });
    setCardMedia(context, second.id, 'question', shared);
    setCardMedia(context, second.id, 'explanation', own);
    expect(listMediaInUse(context).map(mediaFileName).sort()).toEqual(
      [shared, own].map(mediaFileName).sort(),
    );

    deleteCard(context, second.id);
    expect(listMediaInUse(context)).toEqual([shared]);
  });

  it('sweeps the files no card names, and only those', async () => {
    const { context, store, first, attach } = setup();
    const kept = await attach(1);
    const replaced = await attach(2);
    await attach(3); // Attached in an editor that was closed without saving.
    setCardMedia(context, first.id, 'question', replaced);
    setCardMedia(context, first.id, 'question', kept);

    expect(await sweepMediaFiles(context, store)).toBe(2);
    expect(await store.list()).toEqual([{ sha256: kept.sha256, format: 'mp3' }]);
    expect(await sweepMediaFiles(context, store)).toBe(0);
  });
});

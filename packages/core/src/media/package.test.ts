import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import type { MediaFile } from '../schema/media';
import { createSink, makeMediaBytes, sourceOf } from '../testing/fixtures';
import { attachMediaFile, createMemoryMediaStore } from './files';
import {
  looksLikeZip,
  openCollectionPackage,
  PACKAGE_JSON_NAME,
  writeCollectionPackage,
} from './package';
import { readZipDirectory } from './zip';

const TEXT = JSON.stringify({ schemaVersion: 2, note: 'ação' });
const encode = (text: string) => new TextEncoder().encode(text);

async function attached(store: ReturnType<typeof createMemoryMediaStore>, seed: number) {
  const format = seed % 2 === 0 ? 'mp4' : 'mp3';
  const bytes = makeMediaBytes(format, seed, 300);
  const result = await attachMediaFile(store, { name: `clip.${format}`, bytes });
  if (!result.ok) throw new Error(result.message);
  return { media: result.media, bytes };
}

async function packed(files: MediaFile[], store: ReturnType<typeof createMemoryMediaStore>) {
  const out = createSink();
  const counts = await writeCollectionPackage({ text: TEXT, files, store, sink: out.sink });
  return { bytes: out.bytes(), counts };
}

async function opened(bytes: Uint8Array) {
  const result = await openCollectionPackage(sourceOf(bytes), 1_000_000);
  if (!result.ok) throw new Error(result.message);
  return result;
}

describe('collection package', () => {
  it('carries the export file and the media files to another device', async () => {
    const here = createMemoryMediaStore();
    const first = await attached(here, 1);
    const second = await attached(here, 2);
    const { bytes, counts } = await packed([first.media, second.media], here);
    expect(counts).toEqual({ written: 2, missing: 0 });
    expect(looksLikeZip(bytes)).toBe(true);
    expect((await readZipDirectory(sourceOf(bytes))).map((entry) => entry.name)).toEqual([
      PACKAGE_JSON_NAME,
      `media/${first.media.sha256}.mp3`,
      `media/${second.media.sha256}.mp4`,
    ]);

    const there = createMemoryMediaStore();
    const result = await opened(bytes);
    expect(result.text).toBe(TEXT);
    expect(there.size()).toBe(0);
    expect(await result.storeMedia([first.media, second.media], there)).toEqual({ missing: 0 });
    expect(await there.read(first.media)).toEqual(first.bytes);
    expect(await there.read(second.media)).toEqual(second.bytes);
  });

  it('leaves out a file this device lacks, and says how many', async () => {
    const here = createMemoryMediaStore();
    const first = await attached(here, 1);
    const elsewhere = await attached(createMemoryMediaStore(), 3);
    const { bytes, counts } = await packed([first.media, elsewhere.media], here);
    expect(counts).toEqual({ written: 1, missing: 1 });

    const there = createMemoryMediaStore();
    const result = await opened(bytes);
    expect(await result.storeMedia([first.media, elsewhere.media], there)).toEqual({ missing: 1 });
    expect(there.size()).toBe(1);
  });

  it('stores only the files the cards name', async () => {
    const here = createMemoryMediaStore();
    const first = await attached(here, 1);
    const second = await attached(here, 2);
    const { bytes } = await packed([first.media, second.media], here);
    const there = createMemoryMediaStore();
    await (await opened(bytes)).storeMedia([second.media], there);
    expect(await there.list()).toEqual([{ sha256: second.media.sha256, format: 'mp4' }]);
  });

  it('opens a package that was unpacked and zipped again inside one folder', async () => {
    const here = createMemoryMediaStore();
    const first = await attached(here, 1);
    const made = zipSync({
      'my collection/collection.json': encode(TEXT),
      [`my collection/media/${first.media.sha256}.mp3`]: first.bytes,
      'my collection/.DS_Store': encode('x'),
    });
    const there = createMemoryMediaStore();
    const result = await opened(made);
    expect(result.text).toBe(TEXT);
    expect(await result.storeMedia([first.media], there)).toEqual({ missing: 0 });
  });

  it('does not store a file that is not what its name says', async () => {
    const here = createMemoryMediaStore();
    const first = await attached(here, 1);
    const page = encode('<html><script>alert(1)</script></html>');
    const made = zipSync({
      'collection.json': encode(TEXT),
      // Other bytes under the name of the file the card names.
      [`media/${first.media.sha256}.mp3`]: page,
    });
    const there = createMemoryMediaStore();
    expect(await (await opened(made)).storeMedia([first.media], there)).toEqual({ missing: 1 });
    expect(there.size()).toBe(0);
  });

  it('refuses a file that is not a package', async () => {
    const notZip = await openCollectionPackage(sourceOf(encode('PK but not really a zip')), 1000);
    expect(notZip).toMatchObject({ ok: false });
    if (!notZip.ok) expect(notZip.message).toMatch(/not a package/);

    const other = await openCollectionPackage(
      sourceOf(zipSync({ 'notes.txt': encode('x') })),
      1000,
    );
    if (other.ok) throw new Error('accepted');
    expect(other.message).toMatch(/no collection\.json/);

    // A collection.json larger than the caller reads.
    const large = zipSync({ 'collection.json': encode('x'.repeat(5000)) });
    expect(await openCollectionPackage(sourceOf(large), 1000)).toMatchObject({ ok: false });
  });

  it('tells a zip from an export file of JSON by its first bytes', () => {
    expect(looksLikeZip(encode('{"schemaVersion":1}'))).toBe(false);
    expect(looksLikeZip(encode('  \n{'))).toBe(false);
    expect(looksLikeZip(new Uint8Array(0))).toBe(false);
  });
});

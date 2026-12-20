import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';

import { createSink, sourceOf } from '../testing/fixtures';
import {
  crc32,
  createZipWriter,
  readZipDirectory,
  readZipEntry,
  utf8Decode,
  ZipFormatError,
} from './zip';

const encode = (text: string) => new TextEncoder().encode(text);
const LONG = 'Tools are rendered first. '.repeat(400);

async function written(
  entries: { name: string; bytes: Uint8Array; compress?: boolean }[],
): Promise<Uint8Array> {
  const out = createSink();
  const zip = createZipWriter(out.sink);
  for (const entry of entries) {
    await zip.add(entry.name, entry.bytes, { compress: entry.compress ?? false });
  }
  await zip.end();
  return out.bytes();
}

describe('crc32', () => {
  it('matches the known value of the check string', () => {
    expect(crc32(encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe('zip writer', () => {
  it('writes a file another zip reader opens, stored and deflated', async () => {
    const media = new Uint8Array(5000).map((_, index) => (index * 37) & 0xff);
    const bytes = await written([
      { name: 'collection.json', bytes: encode(LONG), compress: true },
      { name: 'media/clip.mp4', bytes: media },
      { name: 'media/ação – 日本.mp3', bytes: encode('x') },
      { name: 'empty.txt', bytes: new Uint8Array(0), compress: true },
    ]);
    const read = unzipSync(bytes);
    expect(Object.keys(read)).toEqual([
      'collection.json',
      'media/clip.mp4',
      'media/ação – 日本.mp3',
      'empty.txt',
    ]);
    expect(utf8Decode(read['collection.json'] ?? new Uint8Array(0))).toBe(LONG);
    expect(read['media/clip.mp4']).toEqual(media);
    // The text was deflated, the media stored as it is.
    expect(bytes.length).toBeLessThan(media.length + 1000);
    expect(bytes.length).toBeGreaterThan(media.length);
  });

  it('refuses a second entry of the same name and anything after the end', async () => {
    const out = createSink();
    const zip = createZipWriter(out.sink);
    await zip.add('a.txt', encode('a'));
    await expect(zip.add('a.txt', encode('b'))).rejects.toThrow();
    await zip.end();
    await expect(zip.add('b.txt', encode('b'))).rejects.toThrow();
  });
});

describe('zip reader', () => {
  it('reads what the writer wrote', async () => {
    const source = sourceOf(
      await written([
        { name: 'collection.json', bytes: encode(LONG), compress: true },
        { name: 'media/a.mp3', bytes: encode('audio') },
      ]),
    );
    const entries = await readZipDirectory(source);
    expect(entries.map((entry) => [entry.name, entry.size])).toEqual([
      ['collection.json', LONG.length],
      ['media/a.mp3', 5],
    ]);
    const [json, audio] = entries;
    if (!json || !audio) throw new Error('entries are missing');
    expect(utf8Decode(await readZipEntry(source, json, 1_000_000))).toBe(LONG);
    expect(utf8Decode(await readZipEntry(source, audio, 1_000_000))).toBe('audio');
  });

  it('reads a file made by another zip tool, with a comment at the end', async () => {
    const made = zipSync(
      { 'collection.json': encode(LONG), 'media/a.mp3': [encode('audio'), { level: 0 }] },
      { comment: 'made elsewhere' },
    );
    const source = sourceOf(made);
    const entries = await readZipDirectory(source);
    const byName = new Map(entries.map((entry) => [entry.name, entry]));
    const json = byName.get('collection.json');
    const audio = byName.get('media/a.mp3');
    if (!json || !audio) throw new Error('entries are missing');
    expect(utf8Decode(await readZipEntry(source, json, 1_000_000))).toBe(LONG);
    expect(utf8Decode(await readZipEntry(source, audio, 1_000_000))).toBe('audio');
  });

  it('refuses what is not a zip', async () => {
    await expect(readZipDirectory(sourceOf(encode('{"schemaVersion":1}')))).rejects.toThrow(
      ZipFormatError,
    );
    await expect(readZipDirectory(sourceOf(new Uint8Array(4000)))).rejects.toThrow(ZipFormatError);
    const cut = (await written([{ name: 'a.txt', bytes: encode(LONG) }])).subarray(0, 200);
    await expect(readZipDirectory(sourceOf(cut))).rejects.toThrow(ZipFormatError);
  });

  it('refuses a directory the file says is huge, without reading it', async () => {
    // The end record of a file of 3 GB that claims one entry and a directory of 2 GB.
    const size = 3 * 1024 * 1024 * 1024;
    const end = new Uint8Array(22);
    const view = new DataView(end.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, 1, true);
    view.setUint16(10, 1, true);
    view.setUint32(12, 2 * 1024 * 1024 * 1024, true);
    view.setUint32(16, 0, true);
    const reads: number[] = [];
    const source = {
      size,
      read: (offset: number, length: number) => {
        reads.push(length);
        const bytes = new Uint8Array(length);
        if (offset + length === size) bytes.set(end, length - end.length);
        return Promise.resolve(bytes);
      },
    };
    await expect(readZipDirectory(source)).rejects.toThrow(ZipFormatError);
    // Only the tail was read: nothing of the size the file claimed was asked for.
    expect(reads).toHaveLength(1);
    expect(Math.max(...reads)).toBeLessThan(100_000);
  });

  it('refuses an entry larger than the caller allows, before reading it', async () => {
    const source = sourceOf(
      await written([{ name: 'a.txt', bytes: encode(LONG), compress: true }]),
    );
    const [entry] = await readZipDirectory(source);
    if (!entry) throw new Error('entry is missing');
    await expect(readZipEntry(source, entry, 100)).rejects.toThrow(ZipFormatError);
  });

  it('refuses an entry whose bytes were changed, and one that lies about its size', async () => {
    const bytes = await written([{ name: 'a.bin', bytes: encode('audio audio audio') }]);
    const changed = bytes.slice();
    // The data of the only entry starts after its local header: 30 bytes and the name.
    changed[30 + 'a.bin'.length] = 0x41;
    const source = sourceOf(changed);
    const [entry] = await readZipDirectory(source);
    if (!entry) throw new Error('entry is missing');
    await expect(readZipEntry(source, entry, 1000)).rejects.toThrow(ZipFormatError);

    // A deflated entry that says it is small and inflates to much more.
    const bomb = sourceOf(await written([{ name: 'a.txt', bytes: encode(LONG), compress: true }]));
    const [packed] = await readZipDirectory(bomb);
    if (!packed) throw new Error('entry is missing');
    await expect(readZipEntry(bomb, { ...packed, size: 10 }, 1000)).rejects.toThrow(ZipFormatError);
  });
});

describe('utf8Decode', () => {
  it('reads text of every width, and long text', () => {
    const text = `ação – 日本 🎧 ${'a'.repeat(70_000)}`;
    expect(utf8Decode(encode(text))).toBe(text);
    expect(utf8Decode(new Uint8Array(0))).toBe('');
  });
});

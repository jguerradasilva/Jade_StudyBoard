import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createFileMediaStore } from './media-store';

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'jade-media-'));
  directories.push(root);
  // The directory does not exist until the first file is written.
  const directory = join(root, 'media');
  return { directory, store: createFileMediaStore(directory) };
}

const file = { sha256: 'ab'.repeat(32), format: 'mp3' as const };
const bytes = new Uint8Array(1000).map((_, index) => index % 251);

async function textOf(stream: ReadableStream<Uint8Array>): Promise<number[]> {
  const out: number[] = [];
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out.push(...value);
  }
}

describe('media store of the desktop', () => {
  it('keeps a file under its name, lists it and removes it', async () => {
    const { directory, store } = setup();
    expect(await store.list()).toEqual([]);
    expect(await store.has(file)).toBe(false);

    await store.write(file, bytes);
    expect(await store.has(file)).toBe(true);
    expect(await store.read(file)).toEqual(bytes);
    expect(readdirSync(directory)).toEqual([`${file.sha256}.mp3`]);
    expect(await store.list()).toEqual([file]);

    // The same file again changes nothing: the name says what it holds.
    await store.write(file, new Uint8Array([1, 2, 3]));
    expect(await store.read(file)).toEqual(bytes);

    await store.remove(file);
    expect(await store.has(file)).toBe(false);
    await store.remove(file);
  });

  it('lists only the files it wrote', async () => {
    const { directory, store } = setup();
    await store.write(file, bytes);
    writeFileSync(join(directory, 'notes.txt'), 'x');
    writeFileSync(join(directory, `${'cd'.repeat(32)}.mp4.123-1.part`), 'x');
    expect(await store.list()).toEqual([file]);
  });

  it('refuses a name that could leave the directory', async () => {
    const { store } = setup();
    const outside = { sha256: '../../jade', format: 'mp3' as const };
    await expect(store.write(outside, bytes)).rejects.toThrow();
    await expect(store.has(outside)).rejects.toThrow();
    expect(await store.open('../jade.db')).toBeNull();
    expect(await store.open('notes.txt')).toBeNull();
  });

  it('opens a file for the player, by ranges', async () => {
    const { store } = setup();
    expect(await store.open(`${file.sha256}.mp3`)).toBeNull();
    await store.write(file, bytes);
    const opened = await store.open(`${file.sha256}.mp3`);
    if (!opened) throw new Error('the file was not opened');
    expect(opened.size).toBe(1000);
    expect(opened.contentType).toBe('audio/mpeg');
    expect(await textOf(opened.stream(0, 999))).toEqual([...bytes]);
    expect(await textOf(opened.stream(200, 209))).toEqual([...bytes.subarray(200, 210)]);
  });
});

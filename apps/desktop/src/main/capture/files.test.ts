import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createCaptureFiles } from './files';
import type { StoredImage } from './service';

const png: StoredImage = {
  mediaType: 'image/png',
  bytes: new Uint8Array([1, 2, 3]),
  width: 10,
  height: 20,
};
const jpeg: StoredImage = {
  mediaType: 'image/jpeg',
  bytes: new Uint8Array([4, 5]),
  width: 30,
  height: 40,
};
const gif: StoredImage = {
  mediaType: 'image/gif',
  bytes: new Uint8Array([6]),
  width: null,
  height: null,
};

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'jade-capture-files-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('capture files', () => {
  it('writes each image and screenshot with a manifest, in a folder per capture', async () => {
    const files = createCaptureFiles(join(directory, 'captures'));
    await files.save('cap_01JADE', {
      images: [
        { id: 3, image: png },
        { id: 7, image: gif },
      ],
      screenshots: [jpeg, jpeg],
    });

    const folder = join(directory, 'captures', 'cap_01JADE');
    expect((await readdir(folder)).sort()).toEqual([
      'image-3.png',
      'image-7.gif',
      'manifest.json',
      'screenshot-1.jpg',
      'screenshot-2.jpg',
    ]);
    expect([...(await readFile(join(folder, 'image-3.png')))]).toEqual([1, 2, 3]);
    expect(JSON.parse(await readFile(join(folder, 'manifest.json'), 'utf8'))).toEqual({
      version: 1,
      images: [
        { id: 3, file: 'image-3.png', mediaType: 'image/png', width: 10, height: 20 },
        { id: 7, file: 'image-7.gif', mediaType: 'image/gif', width: null, height: null },
      ],
      screenshots: [
        { index: 1, file: 'screenshot-1.jpg', mediaType: 'image/jpeg', width: 30, height: 40 },
        { index: 2, file: 'screenshot-2.jpg', mediaType: 'image/jpeg', width: 30, height: 40 },
      ],
    });
  });

  it('replaces the files of a capture that is saved again, and makes no folder for nothing', async () => {
    const files = createCaptureFiles(directory);
    await files.save('cap_A', { images: [{ id: 1, image: png }], screenshots: [jpeg] });
    await files.save('cap_A', { images: [{ id: 2, image: png }], screenshots: [] });
    expect((await readdir(join(directory, 'cap_A'))).sort()).toEqual([
      'image-2.png',
      'manifest.json',
    ]);

    await files.save('cap_B', { images: [], screenshots: [] });
    expect(await readdir(directory)).toEqual(['cap_A']);
  });

  it('removes the files of one capture and leaves the others', async () => {
    const files = createCaptureFiles(directory);
    await files.save('cap_A', { images: [{ id: 1, image: png }], screenshots: [] });
    await files.save('cap_B', { images: [{ id: 1, image: png }], screenshots: [] });
    await files.remove('cap_A');
    await files.remove('cap_never_saved');
    expect(await readdir(directory)).toEqual(['cap_B']);
  });

  it('reads the files back as they were saved', async () => {
    const files = createCaptureFiles(directory);
    const saved = {
      images: [
        { id: 3, image: png },
        { id: 7, image: gif },
      ],
      screenshots: [jpeg],
    };
    await files.save('cap_A', saved);

    expect(await files.load('cap_A')).toEqual(saved);
    expect(await files.load('cap_without_files')).toEqual({ images: [], screenshots: [] });
  });

  it('does not follow a manifest that names a file outside the folder', async () => {
    const files = createCaptureFiles(directory);
    await files.save('cap_A', { images: [{ id: 1, image: png }], screenshots: [] });
    const manifest = join(directory, 'cap_A', 'manifest.json');
    const tampered = JSON.parse(await readFile(manifest, 'utf8')) as {
      images: { file: string }[];
    };
    for (const file of ['../../secret.png', '/etc/passwd', 'image-1.png/../../x.png']) {
      tampered.images[0] = { ...tampered.images[0], file };
      await writeFile(manifest, JSON.stringify(tampered));
      await expect(files.load('cap_A'), file).rejects.toThrow();
    }
  });

  it('refuses an id that could leave its folder', async () => {
    const files = createCaptureFiles(join(directory, 'captures'));
    for (const id of ['../outside', 'a/b', '..', '', 'cap A', 'x'.repeat(65)]) {
      await expect(
        files.save(id, { images: [{ id: 1, image: png }], screenshots: [] }),
      ).rejects.toThrow('not a capture id');
      await expect(files.remove(id)).rejects.toThrow('not a capture id');
      await expect(files.load(id)).rejects.toThrow('not a capture id');
    }
    expect(await readdir(directory)).toEqual([]);
  });
});

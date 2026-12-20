import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAX_SYNC_FILE_BYTES } from '@jade/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createSyncAccess, createSyncMediaAccess, describeSyncError } from './sync-access';

let folder = '';

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'jade-sync-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

describe('sync folder on disk', () => {
  it('reads only the sync files', async () => {
    writeFileSync(join(folder, 'jade-sync-dev_a.json'), '{"a":1}');
    writeFileSync(join(folder, 'jade-sync-dev_a (1).json'), '{"b":1}');
    writeFileSync(join(folder, 'notes.json'), '{}');
    const files = await createSyncAccess().list(folder);
    expect(files.map((file) => file.name).sort()).toEqual([
      'jade-sync-dev_a (1).json',
      'jade-sync-dev_a.json',
    ]);
  });

  it('skips a file larger than the limit', async () => {
    writeFileSync(join(folder, 'jade-sync-big.json'), Buffer.alloc(MAX_SYNC_FILE_BYTES + 1));
    expect(await createSyncAccess().list(folder)).toEqual([]);
  });

  it('replaces the file and leaves no temporary file', async () => {
    const access = createSyncAccess();
    await access.write(folder, 'jade-sync-dev_a.json', 'one');
    await access.write(folder, 'jade-sync-dev_a.json', 'two');
    expect(readFileSync(join(folder, 'jade-sync-dev_a.json'), 'utf8')).toBe('two');
    expect(readdirSync(folder)).toEqual(['jade-sync-dev_a.json']);
  });

  it('says a missing folder in words', async () => {
    const error = await createSyncAccess()
      .list(join(folder, 'gone'))
      .catch((caught: unknown) => caught);
    expect(describeSyncError(error)).toMatch(/cannot be found/);
  });
});

describe('media subfolder of the sync folder (ADR 030)', () => {
  const NAME = `${'ab'.repeat(32)}.mp3`;
  const bytes = new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]);

  it('lists nothing before any device wrote there, then makes the subfolder', async () => {
    const access = createSyncMediaAccess();
    expect(await access.list(folder)).toEqual([]);
    await access.write(folder, NAME, bytes);
    await access.write(folder, NAME, bytes);
    expect(readdirSync(join(folder, 'media'))).toEqual([NAME]);
    expect(await access.list(folder)).toEqual([{ name: NAME, bytes: bytes.length }]);
    expect(await access.read(folder, NAME)).toEqual(bytes);
  });

  it('lists only media files of the app', async () => {
    mkdirSync(join(folder, 'media'));
    writeFileSync(join(folder, 'media', 'holiday.mp4'), 'x');
    writeFileSync(join(folder, 'media', '.jade-123456.tmp'), 'x');
    mkdirSync(join(folder, 'media', `${'cd'.repeat(32)}.mp4`));
    expect(await createSyncMediaAccess().list(folder)).toEqual([]);
  });

  it('refuses any other name, and does not make a sync folder that is gone', async () => {
    const access = createSyncMediaAccess();
    await expect(access.write(folder, '../escape.mp3', bytes)).rejects.toThrow();
    await expect(access.read(folder, '../jade-sync-dev_a.json')).rejects.toThrow();
    const gone = join(folder, 'gone');
    await expect(access.write(gone, NAME, bytes)).rejects.toThrow();
    expect(readdirSync(folder)).toEqual([]);
  });
});

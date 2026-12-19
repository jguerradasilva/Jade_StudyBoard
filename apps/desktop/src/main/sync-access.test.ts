import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAX_SYNC_FILE_BYTES } from '@jade/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createSyncAccess, describeSyncError } from './sync-access';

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

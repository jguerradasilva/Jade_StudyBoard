import { describe, expect, it } from 'vitest';

import { createCollection, listCollections } from '../db/repositories/collections';
import type { ThisDevice } from '../sync/store';
import { createTestDatabase } from '../testing/db';
import { ulid } from '../testing/fixtures';
import {
  createFolderSyncer,
  describeSyncTime,
  getSyncFolder,
  getSyncStatus,
  isSyncFileName,
  setSyncFolder,
  syncFileName,
  syncFolder,
  syncSummary,
  type SyncFolderFile,
} from './sync-folder';

function device(number: number, platform: 'desktop' | 'android') {
  const database = createTestDatabase({ randomStart: number * 1_000_000 });
  const info: ThisDevice = {
    id: `dev_${ulid(number)}`,
    name: platform === 'desktop' ? 'Windows PC' : 'Pixel',
    platform,
  };
  return { ...database, info };
}

/** A folder of files: what each device lists, and what it writes back. */
function run(target: ReturnType<typeof device>, folder: Map<string, string>) {
  const files: SyncFolderFile[] = [...folder].map(([name, text]) => ({ name, text }));
  const result = syncFolder(target.context, { device: target.info, files });
  if (result.ok && result.write) folder.set(result.write.fileName, result.write.text);
  return result;
}

describe('sync folder', () => {
  it('names one file per device and reads conflict copies', () => {
    const name = syncFileName(`dev_${ulid(1)}`);
    expect(name).toBe(`jade-sync-dev_${ulid(1)}.json`);
    expect(isSyncFileName(name)).toBe(true);
    expect(isSyncFileName(name.replace('.json', ' (1).json'))).toBe(true);
    expect(isSyncFileName('notes.json')).toBe(false);
    expect(() => syncFileName('../evil')).toThrow();
  });

  it('carries a collection from one device to the other, each writing only its own file', () => {
    const desktop = device(1, 'desktop');
    const phone = device(2, 'android');
    const folder = new Map<string, string>();
    createCollection(desktop.context, { name: 'Claude Associate' });

    const first = run(desktop, folder);
    expect(first.ok && first.message).toBe('Sent 1 collection.');
    const second = run(phone, folder);
    expect(second.ok && second.message).toBe('Received 1 collection.');
    expect(listCollections(phone.context).map((entry) => entry.name)).toEqual(['Claude Associate']);
    expect([...folder.keys()].sort()).toEqual(
      [syncFileName(desktop.info.id), syncFileName(phone.info.id)].sort(),
    );

    // The desktop learns of the phone and lists it in its own file once; then nothing changes.
    run(desktop, folder);
    expect(run(phone, folder).ok).toBe(true);
    const again = run(desktop, folder);
    expect(again.ok && again.write).toBeNull();
    expect(again.ok && again.message).toBe('Everything was already in sync.');

    const status = getSyncStatus(desktop.context, desktop.info.id);
    expect(status.devices.map((entry) => [entry.name, entry.isThisDevice])).toEqual([
      ['Windows PC', true],
      ['Pixel', false],
    ]);
  });

  it('refuses its own damaged file, writes nothing and records why', () => {
    const desktop = device(1, 'desktop');
    setSyncFolder(desktop.context, '/drive/Jade');
    const folder = new Map([[syncFileName(desktop.info.id), '{ not json']]);
    const result = run(desktop, folder);
    expect(result.ok).toBe(false);
    expect(folder.get(syncFileName(desktop.info.id))).toBe('{ not json');
    expect(getSyncStatus(desktop.context, desktop.info.id).lastSync).toMatchObject({ ok: false });
  });

  it('skips a damaged file of another device and says so', () => {
    const desktop = device(1, 'desktop');
    const folder = new Map([[`jade-sync-dev_${ulid(9)}.json`, 'oops']]);
    const result = run(desktop, folder);
    expect(result.ok && result.message).toContain('1 file was skipped');
  });

  it('forgets the folder and its last sync when syncing stops', () => {
    const desktop = device(1, 'desktop');
    setSyncFolder(desktop.context, '/drive/Jade');
    run(desktop, new Map());
    expect(getSyncStatus(desktop.context, desktop.info.id).lastSync).not.toBeNull();
    setSyncFolder(desktop.context, null);
    expect(getSyncFolder(desktop.context)).toBeNull();
    setSyncFolder(desktop.context, '/drive/Other');
    expect(getSyncStatus(desktop.context, desktop.info.id).lastSync).toBeNull();
  });
});

describe('folder syncer', () => {
  function memoryFolder() {
    const files = new Map<string, string>();
    const access = {
      failList: null as Error | null,
      lists: 0,
      list: () => {
        access.lists += 1;
        if (access.failList) return Promise.reject(access.failList);
        return Promise.resolve([...files].map(([name, text]) => ({ name, text })));
      },
      write: (_folder: string, name: string, text: string) => {
        files.set(name, text);
        return Promise.resolve();
      },
    };
    return { files, access };
  }

  it('does nothing until a folder is chosen, then writes its own file', async () => {
    const desktop = device(1, 'desktop');
    const { files, access } = memoryFolder();
    const syncer = createFolderSyncer({
      context: desktop.context,
      device: desktop.info,
      access,
      describeError: () => 'The folder cannot be read.',
    });
    await syncer.run();
    expect(access.lists).toBe(0);
    setSyncFolder(desktop.context, '/drive/Jade');
    const status = await syncer.run();
    expect([...files.keys()]).toEqual([syncFileName(desktop.info.id)]);
    expect(status).toMatchObject({ folder: '/drive/Jade', running: false });
    expect(status.lastSync?.ok).toBe(true);
  });

  it('runs one sync at a time', async () => {
    const desktop = device(1, 'desktop');
    const { access } = memoryFolder();
    setSyncFolder(desktop.context, '/drive/Jade');
    const syncer = createFolderSyncer({
      context: desktop.context,
      device: desktop.info,
      access,
      describeError: () => 'x',
    });
    await Promise.all([syncer.run(), syncer.run()]);
    expect(access.lists).toBe(1);
  });

  it('tells the interface after a sync, once the sync no longer counts as running', async () => {
    const desktop = device(1, 'desktop');
    const { access } = memoryFolder();
    const seen: boolean[] = [];
    const syncer = createFolderSyncer({
      context: desktop.context,
      device: desktop.info,
      access,
      describeError: () => 'x',
      onSynced: () => seen.push(syncer.status().running),
    });
    await syncer.run();
    expect(seen).toEqual([]);
    setSyncFolder(desktop.context, '/drive/Jade');
    await syncer.run();
    expect(seen).toEqual([false]);
  });

  it('records a folder that cannot be read', async () => {
    const desktop = device(1, 'desktop');
    const { access } = memoryFolder();
    access.failList = new Error('ENOENT');
    setSyncFolder(desktop.context, '/drive/Jade');
    const syncer = createFolderSyncer({
      context: desktop.context,
      device: desktop.info,
      access,
      describeError: () => 'The sync folder cannot be found.',
    });
    const status = await syncer.run();
    expect(status.lastSync).toMatchObject({
      ok: false,
      message: 'The sync folder cannot be found.',
    });
  });
});

describe('sync status line', () => {
  const now = new Date('2026-12-19T12:00:00.000Z');
  it('describes each state', () => {
    expect(syncSummary({ folder: null, lastSync: null, running: false }, now).text).toBe(
      'Sync is not set up',
    );
    expect(
      syncSummary(
        {
          folder: '/d',
          lastSync: { at: '2026-12-19T11:58:00.000Z', ok: true, message: '' },
          running: false,
        },
        now,
      ),
    ).toEqual({ tone: 'ok', text: 'Synced 2 min ago' });
    expect(
      syncSummary(
        {
          folder: '/d',
          lastSync: { at: '2026-12-19T11:58:00.000Z', ok: false, message: '' },
          running: false,
        },
        now,
      ).tone,
    ).toBe('problem');
    expect(describeSyncTime('2026-12-19T09:00:00.000Z', now)).toBe('3 h ago');
    expect(describeSyncTime('2026-12-10T09:00:00.000Z', now)).toBe('on 2026-12-10');
  });
});

// The sync folder on the desktop (F25, ADR 013): a local folder the cloud provider's app keeps in
// step. Reads only the sync files of the folder and writes only this device's file, through a
// temporary file renamed over it, so the provider never uploads half a file.
import { randomBytes } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  isSyncFileName,
  MAX_SYNC_FILE_BYTES,
  parseMediaFileName,
  SYNC_MEDIA_FOLDER,
  type SyncFolderAccess,
  type SyncMediaAccess,
} from '@jade/core';
import { mainMessages } from './messages';

export function createSyncAccess(): SyncFolderAccess {
  return {
    list: async (folder) => {
      const entries = await readdir(folder, { withFileTypes: true });
      const files = [];
      for (const entry of entries) {
        if (!entry.isFile() || !isSyncFileName(entry.name)) continue;
        const path = join(folder, entry.name);
        if ((await stat(path)).size > MAX_SYNC_FILE_BYTES) continue;
        files.push({ name: entry.name, text: await readFile(path, 'utf8') });
      }
      return files;
    },
    write: async (folder, fileName, text) => {
      // A name without "jade-sync-": the provider and the next sync ignore it if it stays behind.
      const temporary = join(folder, `.jade-${randomBytes(6).toString('hex')}.tmp`);
      try {
        await writeFile(temporary, text, 'utf8');
        await rename(temporary, join(folder, fileName));
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    },
  };
}

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | null)?.code;

/**
 * The `media` subfolder of the sync folder (ADR 030): the media files of the cards, under the
 * names they have in the app. Only names of that form are listed, read or written.
 */
export function createSyncMediaAccess(): SyncMediaAccess {
  const pathOf = (folder: string, name: string): string => {
    if (parseMediaFileName(name) === null) throw new Error('not a media file name');
    return join(folder, SYNC_MEDIA_FOLDER, name);
  };
  return {
    list: async (folder) => {
      const directory = join(folder, SYNC_MEDIA_FOLDER);
      let entries;
      try {
        entries = await readdir(directory, { withFileTypes: true });
      } catch (error) {
        // No device has put a media file in this folder yet.
        if (codeOf(error) === 'ENOENT') return [];
        throw error;
      }
      const files = [];
      for (const entry of entries) {
        if (!entry.isFile() || parseMediaFileName(entry.name) === null) continue;
        files.push({ name: entry.name, bytes: (await stat(join(directory, entry.name))).size });
      }
      return files;
    },
    read: async (folder, name) => new Uint8Array(await readFile(pathOf(folder, name))),
    write: async (folder, name, bytes) => {
      const target = pathOf(folder, name);
      const directory = join(folder, SYNC_MEDIA_FOLDER);
      // Not recursive: a sync folder that is gone is not made again by this.
      await mkdir(directory).catch((error: unknown) => {
        if (codeOf(error) !== 'EEXIST') throw error;
      });
      // Under another name first, so the provider never uploads half a file as the file.
      const temporary = join(directory, `.jade-${randomBytes(6).toString('hex')}.tmp`);
      try {
        await writeFile(temporary, bytes);
        await rename(temporary, target);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    },
  };
}

/** Why the folder could not be used, in words. The path and the system message stay here. */
export function describeSyncError(error: unknown): string {
  const code = codeOf(error);
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return mainMessages().syncFolderMissing;
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return mainMessages().syncFolderDenied;
  }
  if (code === 'ENOSPC') return mainMessages().syncDiskFull;
  return mainMessages().syncFolderFailed;
}

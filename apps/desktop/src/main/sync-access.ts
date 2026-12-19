// The sync folder on the desktop (F25, ADR 013): a local folder the cloud provider's app keeps in
// step. Reads only the sync files of the folder and writes only this device's file, through a
// temporary file renamed over it, so the provider never uploads half a file.
import { randomBytes } from 'node:crypto';
import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { isSyncFileName, MAX_SYNC_FILE_BYTES, type SyncFolderAccess } from '@jade/core';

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

/** Why the folder could not be used, in words. The path and the system message stay here. */
export function describeSyncError(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return 'The sync folder cannot be found. Check that the drive is connected, or choose the folder again.';
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return 'Jade Flashcards may not read or write the sync folder. Check its permissions.';
  }
  if (code === 'ENOSPC') return 'The disk of the sync folder is full.';
  return 'The sync folder could not be read or written.';
}

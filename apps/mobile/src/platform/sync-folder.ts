// The sync folder on Android (F25, ADR 013): a folder of the user's cloud drive, picked once
// through the system picker, which keeps the permission across restarts. Reads only the sync
// files of the folder and writes only this phone's file.
import { isSyncFileName, MAX_SYNC_FILE_BYTES, type SyncFolderAccess } from '@jade/core';
import { Directory, File } from 'expo-file-system';

export const syncAccess: SyncFolderAccess = {
  list: async (folder) => {
    const files = [];
    for (const entry of new Directory(folder).list()) {
      if (!(entry instanceof File) || !isSyncFileName(entry.name)) continue;
      if (entry.size > MAX_SYNC_FILE_BYTES) continue;
      files.push({ name: entry.name, text: await entry.text() });
    }
    return files;
  },
  write: async (folder, fileName, text) => {
    // The Storage Access Framework has no rename over a file, so the file is written in place.
    // The merge tolerates a file another device reads half-written: it is refused as invalid
    // and read again on the next sync.
    const directory = new Directory(folder);
    const existing = directory
      .list()
      .find((entry): entry is File => entry instanceof File && entry.name === fileName);
    const file = existing ?? directory.createFile(fileName, 'application/json');
    await file.write(text);
  },
};

/** Asks for the folder with the system picker. Null when the user backed out. */
export async function pickSyncFolder(): Promise<string | null> {
  try {
    const directory = await Directory.pickDirectoryAsync();
    return directory.uri;
  } catch {
    return null;
  }
}

/** Why the folder could not be used, in words. */
export function describeSyncError(): string {
  return 'The sync folder could not be read or written. Check that it still exists, or choose it again.';
}

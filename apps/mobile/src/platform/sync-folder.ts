// The sync folder on Android (F25, ADR 013): a folder of the user's cloud drive, picked once
// through the system picker, which keeps the permission across restarts. Reads only the sync
// files of the folder and writes only this phone's file.
import {
  isSyncFileName,
  MAX_SYNC_FILE_BYTES,
  parseMediaFileName,
  SYNC_MEDIA_FOLDER,
  type SyncFolderAccess,
  type SyncMediaAccess,
} from '@jade/core';
import { Directory, File } from 'expo-file-system';
import { t } from '../i18n';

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

/** The `media` subfolder of the sync folder, made when `create` asks and it is not there. */
function mediaFolder(folder: string, create: boolean): Directory | null {
  const root = new Directory(folder);
  const found = root
    .list()
    .find(
      (entry): entry is Directory => entry instanceof Directory && entry.name === SYNC_MEDIA_FOLDER,
    );
  if (found) return found;
  return create ? root.createDirectory(SYNC_MEDIA_FOLDER) : null;
}

function mediaFileIn(directory: Directory, name: string): File | null {
  return (
    directory.list().find((entry): entry is File => entry instanceof File && entry.name === name) ??
    null
  );
}

/**
 * The media files of the cards in the sync folder (ADR 030), under the names they have in the
 * app. Only names of that form are listed, read or written.
 */
export const syncMediaAccess: SyncMediaAccess = {
  list: (folder) => {
    const directory = mediaFolder(folder, false);
    if (directory === null) return Promise.resolve([]);
    const files = [];
    for (const entry of directory.list()) {
      if (!(entry instanceof File) || parseMediaFileName(entry.name) === null) continue;
      files.push({ name: entry.name, bytes: entry.size });
    }
    return Promise.resolve(files);
  },
  read: async (folder, name) => {
    const directory = mediaFolder(folder, false);
    const file = directory === null ? null : mediaFileIn(directory, name);
    if (file === null) throw new Error('the media file is not in the folder');
    return file.bytes();
  },
  write: async (folder, name, bytes) => {
    if (parseMediaFileName(name) === null) throw new Error('not a media file name');
    const directory = mediaFolder(folder, true);
    if (directory === null) throw new Error('the media folder could not be made');
    // A type without an extension of its own: the provider keeps the name as it is given. As
    // with the sync file there is no rename over a file here; a device that reads the file
    // half written sees that it does not match its name and takes it on a later sync.
    const file =
      mediaFileIn(directory, name) ?? directory.createFile(name, 'application/octet-stream');
    await file.write(bytes);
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
  return t().settings.syncError;
}

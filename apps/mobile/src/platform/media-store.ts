// The media files of the cards on the phone (ADR 030): a directory of the app's own files, each
// file named by what it holds. Core decides what goes in and what is swept; this only reads and
// writes. Nothing here is in the cloud backup (ADR 011): the files come back by sync.
import { mediaFileName, parseMediaFileName, type MediaFileRef, type MediaStore } from '@jade/core';
import { Directory, File, Paths } from 'expo-file-system';

const PARTIAL = '.part';

function folder(): Directory {
  return new Directory(Paths.document, 'media');
}

function fileOf(file: MediaFileRef): File {
  // The name is built from the hash and the format, never taken from outside.
  return new File(folder(), mediaFileName(file));
}

/** The address of the media directory, with its closing slash: the base of the player's page. */
export function mediaFolderUri(): string {
  const uri = folder().uri;
  return uri.endsWith('/') ? uri : `${uri}/`;
}

export const mediaStore: MediaStore = {
  has: (file) => Promise.resolve(fileOf(file).exists),
  read: (file) => fileOf(file).bytes(),
  write: async (file, bytes) => {
    const directory = folder();
    if (!directory.exists) directory.create({ intermediates: true });
    const target = fileOf(file);
    if (target.exists) return;
    // Written under another name first: a file with its final name is always whole.
    const partial = new File(directory, `${mediaFileName(file)}${PARTIAL}`);
    if (partial.exists) partial.delete();
    partial.create();
    try {
      await partial.write(bytes);
      partial.rename(mediaFileName(file));
    } catch (error) {
      if (partial.exists) partial.delete();
      throw error;
    }
  },
  remove: (file) => {
    const target = fileOf(file);
    if (target.exists) target.delete();
    return Promise.resolve();
  },
  list: () => {
    const directory = folder();
    if (!directory.exists) return Promise.resolve([]);
    const files: MediaFileRef[] = [];
    for (const entry of directory.list()) {
      if (!(entry instanceof File)) continue;
      // What a write left half done when the app was closed.
      if (entry.name.endsWith(PARTIAL)) {
        entry.delete();
        continue;
      }
      const parsed = parseMediaFileName(entry.name);
      if (parsed !== null) files.push(parsed);
    }
    return Promise.resolve(files);
  },
};

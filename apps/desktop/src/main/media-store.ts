// The video and audio files of the cards (ADR 030), as files in a directory next to the
// database. Each is named by the hash of its bytes, so a name says what the file holds and can
// never leave the directory. They never enter the database or the sync file.
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import {
  MEDIA_CONTENT_TYPES,
  mediaFileName,
  parseMediaFileName,
  type MediaFileRef,
  type MediaStore,
} from '@jade/core';

export interface FileMediaStore extends MediaStore {
  /**
   * A stored file by its name, for the player of the app window: its size, its content type and
   * a way to read a range of it. Null when the name is not one the store writes, or the file is
   * not on this computer.
   */
  open: (name: string) => Promise<StoredMedia | null>;
}

export interface StoredMedia {
  size: number;
  contentType: string;
  /** The bytes from `start` to `end`, both included. */
  stream: (start: number, end: number) => ReadableStream<Uint8Array>;
}

export function createFileMediaStore(directory: string): FileMediaStore {
  const pathOf = (file: MediaFileRef): string => {
    const name = mediaFileName(file);
    // The name is rebuilt from what it parses to: nothing else reaches the file system.
    if (parseMediaFileName(name) === null) throw new Error('not a media file name');
    return join(directory, name);
  };
  const sizeOf = async (path: string): Promise<number | null> => {
    try {
      const info = await stat(path);
      return info.isFile() ? info.size : null;
    } catch {
      return null;
    }
  };
  let written = 0;

  return {
    has: async (file) => (await sizeOf(pathOf(file))) !== null,
    read: async (file) => new Uint8Array(await readFile(pathOf(file))),
    write: async (file, bytes) => {
      const path = pathOf(file);
      if ((await sizeOf(path)) !== null) return;
      await mkdir(directory, { recursive: true });
      // Written under another name first: a file with a media name is always whole.
      written += 1;
      const partial = `${path}.${String(process.pid)}-${String(written)}.part`;
      try {
        await writeFile(partial, bytes);
        await rename(partial, path);
      } finally {
        await rm(partial, { force: true });
      }
    },
    remove: async (file) => {
      await rm(pathOf(file), { force: true });
    },
    list: async () => {
      let names: string[];
      try {
        names = await readdir(directory);
      } catch {
        return [];
      }
      return names.flatMap((name) => {
        const file = parseMediaFileName(name);
        return file ? [file] : [];
      });
    },
    open: async (name) => {
      const file = parseMediaFileName(name);
      if (!file) return null;
      const path = pathOf(file);
      const size = await sizeOf(path);
      if (size === null) return null;
      return {
        size,
        contentType: MEDIA_CONTENT_TYPES[file.format],
        stream: (start, end) =>
          Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>,
      };
    },
  };
}

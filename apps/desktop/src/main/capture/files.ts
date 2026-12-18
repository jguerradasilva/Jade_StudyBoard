// The images and screenshots of a stored capture, as files next to the database. They are kept
// while the capture has drafts, so cards can be drafted again from the same capture (F20), and
// they never enter the database, an export or the sync file.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ImageMediaType } from '@jade/core';

import type { StoredImage } from './service';

export interface CaptureFileSet {
  images: readonly { id: number; image: StoredImage }[];
  /** In page order. */
  screenshots: readonly StoredImage[];
}

export interface CaptureFiles {
  /** Writes the files of a capture. Replaces what was there for the same capture. */
  save: (captureId: string, files: CaptureFileSet) => Promise<void>;
  remove: (captureId: string) => Promise<void>;
}

const EXTENSIONS: Record<ImageMediaType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

/** An id is used as a folder name: nothing but the characters core's ids are made of. */
const SAFE_ID = /^[A-Za-z0-9_]{1,64}$/;

export function createCaptureFiles(directory: string): CaptureFiles {
  const folderOf = (captureId: string): string => {
    if (!SAFE_ID.test(captureId)) throw new Error('not a capture id');
    return join(directory, captureId);
  };
  return {
    save: async (captureId, files) => {
      const folder = folderOf(captureId);
      await rm(folder, { recursive: true, force: true });
      if (files.images.length === 0 && files.screenshots.length === 0) return;
      await mkdir(folder, { recursive: true });
      const describe = (file: string, image: StoredImage) => ({
        file,
        mediaType: image.mediaType,
        width: image.width,
        height: image.height,
      });
      const images = [];
      for (const { id, image } of files.images) {
        const file = `image-${String(id)}.${EXTENSIONS[image.mediaType]}`;
        await writeFile(join(folder, file), image.bytes);
        images.push({ id, ...describe(file, image) });
      }
      const screenshots = [];
      for (const [index, image] of files.screenshots.entries()) {
        const file = `screenshot-${String(index + 1)}.${EXTENSIONS[image.mediaType]}`;
        await writeFile(join(folder, file), image.bytes);
        screenshots.push({ index: index + 1, ...describe(file, image) });
      }
      // Written last: a folder without it is an unfinished save.
      await writeFile(
        join(folder, 'manifest.json'),
        JSON.stringify({ version: 1, images, screenshots }, null, 2),
      );
    },
    remove: async (captureId) => {
      await rm(folderOf(captureId), { recursive: true, force: true });
    },
  };
}

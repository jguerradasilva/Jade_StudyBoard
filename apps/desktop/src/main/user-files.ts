// Files the user picks with the system dialogs: where an export is written, which file an
// import reads and which video or audio goes on a card. The renderer never sees a path; it only
// learns whether a file was picked.
import { open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { MEDIA_FORMATS, type ZipSource } from '@jade/core';
import type { BrowserWindow, OpenDialogOptions } from 'electron';
import { dialog } from 'electron';

/** A picked file read by ranges. `close` must be called when the reading is over. */
export interface OpenedFile {
  source: ZipSource;
  close: () => Promise<void>;
}

export type PickedMedia =
  { ok: true; name: string; bytes: Uint8Array } | { ok: false; reason: 'too-large' } | null;

export interface UserFiles {
  /** Asks where to save `text`. False when the user cancelled. */
  save: (suggestedName: string, text: string) => Promise<boolean>;
  /**
   * Asks where to save a package (ADR 030) and lets `write` fill it piece by piece. The file
   * appears under its name only when it is whole. False when the user cancelled.
   */
  savePackage: (
    suggestedName: string,
    write: (sink: (chunk: Uint8Array) => Promise<void>) => Promise<void>,
  ) => Promise<boolean>;
  /** Asks for an export file, JSON or package, and opens it. Null when the user cancelled. */
  openImport: () => Promise<OpenedFile | null>;
  /** Asks for a video or audio file and reads it. Null when the user cancelled. */
  openMedia: (maxBytes: number) => Promise<PickedMedia>;
}

const JSON_FILTER = [{ name: 'JSON', extensions: ['json'] }];
const PACKAGE_FILTER = [{ name: 'Zip', extensions: ['zip'] }];
const IMPORT_FILTER = [{ name: 'Jade StudyBoard', extensions: ['json', 'zip'] }];
const MEDIA_FILTER = [{ name: 'Video, audio', extensions: [...MEDIA_FORMATS] }];

export function createUserFiles(window: () => BrowserWindow | null): UserFiles {
  const pickSave = async (suggestedName: string, filters: typeof JSON_FILTER) => {
    const parent = window();
    const options = { defaultPath: suggestedName, filters };
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    return result.canceled || !result.filePath ? null : result.filePath;
  };
  const pickOpen = async (filters: typeof JSON_FILTER) => {
    const parent = window();
    const options: OpenDialogOptions = { properties: ['openFile'], filters };
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    const path = result.filePaths[0];
    return result.canceled || path === undefined ? null : path;
  };

  return {
    save: async (suggestedName, text) => {
      const path = await pickSave(suggestedName, JSON_FILTER);
      if (path === null) return false;
      await writeFile(path, text, 'utf8');
      return true;
    },
    savePackage: async (suggestedName, write) => {
      const path = await pickSave(suggestedName, PACKAGE_FILTER);
      if (path === null) return false;
      const partial = `${path}.part`;
      const handle = await open(partial, 'w');
      try {
        await write(async (chunk) => {
          await handle.write(chunk);
        });
        await handle.close();
        await rename(partial, path);
      } catch (error) {
        await handle.close().catch(() => undefined);
        await rm(partial, { force: true });
        throw error;
      }
      return true;
    },
    openImport: async () => {
      const path = await pickOpen(IMPORT_FILTER);
      if (path === null) return null;
      const handle = await open(path, 'r');
      const { size } = await handle.stat();
      return {
        source: {
          size,
          read: async (offset, length) => {
            const buffer = new Uint8Array(Math.max(0, Math.min(length, size - offset)));
            const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
            return buffer.subarray(0, bytesRead);
          },
        },
        close: () => handle.close(),
      };
    },
    openMedia: async (maxBytes) => {
      const path = await pickOpen(MEDIA_FILTER);
      if (path === null) return null;
      // Checked before reading: a film picked by mistake is not loaded into memory.
      if ((await stat(path)).size > maxBytes) return { ok: false, reason: 'too-large' };
      return { ok: true, name: basename(path), bytes: new Uint8Array(await readFile(path)) };
    },
  };
}

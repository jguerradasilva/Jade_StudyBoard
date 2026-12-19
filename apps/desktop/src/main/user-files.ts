// Files the user picks with the system dialogs: where an export is written and which file an
// import reads. The renderer never sees a path; it only learns whether a file was picked.
import { readFile, stat, writeFile } from 'node:fs/promises';

import type { BrowserWindow } from 'electron';
import { dialog } from 'electron';

export type OpenedText = { ok: true; text: string } | { ok: false; reason: 'too-large' } | null;

export interface UserFiles {
  /** Asks where to save `text`. False when the user cancelled. */
  save: (suggestedName: string, text: string) => Promise<boolean>;
  /** Asks for a JSON file and reads it. Null when the user cancelled. */
  openText: (maxBytes: number) => Promise<OpenedText>;
}

const JSON_FILTER = [{ name: 'JSON', extensions: ['json'] }];

export function createUserFiles(window: () => BrowserWindow | null): UserFiles {
  return {
    save: async (suggestedName, text) => {
      const parent = window();
      const options = { defaultPath: suggestedName, filters: JSON_FILTER };
      const result = parent
        ? await dialog.showSaveDialog(parent, options)
        : await dialog.showSaveDialog(options);
      if (result.canceled || !result.filePath) return false;
      await writeFile(result.filePath, text, 'utf8');
      return true;
    },
    openText: async (maxBytes) => {
      const parent = window();
      const options = { properties: ['openFile' as const], filters: JSON_FILTER };
      const result = parent
        ? await dialog.showOpenDialog(parent, options)
        : await dialog.showOpenDialog(options);
      const path = result.filePaths[0];
      if (result.canceled || path === undefined) return null;
      if ((await stat(path)).size > maxBytes) return { ok: false, reason: 'too-large' };
      return { ok: true, text: await readFile(path, 'utf8') };
    },
  };
}

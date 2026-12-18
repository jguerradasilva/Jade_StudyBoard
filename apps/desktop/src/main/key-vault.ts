// Where the user's API key lives on the desktop: encrypted by the system keychain (Electron's
// safeStorage) in a file of its own, outside the database, exports and the sync file. The key is
// read here, in the main process, and handed to the Claude client per call. It is never sent to
// the renderer and never logged.
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** The part of Electron's `safeStorage` that the vault uses. */
export interface KeyCipher {
  /** False when the system has no keychain to protect the key with. */
  isAvailable: () => Promise<boolean>;
  encrypt: (plain: string) => Promise<Uint8Array>;
  decrypt: (data: Uint8Array) => Promise<{ text: string; shouldReEncrypt: boolean }>;
}

/**
 * - `vault`: encrypted by the system keychain and kept between runs.
 * - `session`: this system has no keychain, so the key is kept in memory until the app closes
 *   and nothing is written to disk.
 */
export type KeyStorage = 'vault' | 'session';

export interface KeyVault {
  storage: () => Promise<KeyStorage>;
  has: () => Promise<boolean>;
  /** The key, for a call to the Claude API. Null when there is none. */
  read: () => Promise<string | null>;
  store: (key: string) => Promise<void>;
}

export function createKeyVault(file: string, cipher: KeyCipher): KeyVault {
  // Only used when there is no keychain.
  let sessionKey: string | null = null;

  const write = async (key: string): Promise<void> => {
    const data = await cipher.encrypt(key);
    await mkdir(dirname(file), { recursive: true });
    // Written next to the file and moved over it, so a crash cannot leave half a key behind.
    const temporary = `${file}.tmp`;
    await writeFile(temporary, data, { mode: 0o600 });
    await rename(temporary, file);
  };

  const read = async (): Promise<string | null> => {
    if (!(await cipher.isAvailable())) return sessionKey;
    let data: Uint8Array;
    try {
      data = await readFile(file);
    } catch {
      return null;
    }
    try {
      const { text, shouldReEncrypt } = await cipher.decrypt(data);
      if (text === '') return null;
      // The keychain rotated its key: store the same API key under the new one.
      if (shouldReEncrypt) await write(text).catch(() => undefined);
      return text;
    } catch {
      // The file is damaged, or it was encrypted by another user or machine: as good as no key.
      return null;
    }
  };

  return {
    storage: async () => ((await cipher.isAvailable()) ? 'vault' : 'session'),
    has: async () => (await read()) !== null,
    read,
    store: async (key) => {
      if (await cipher.isAvailable()) {
        await write(key);
        sessionKey = null;
      } else {
        sessionKey = key;
        // A file left from a time when the keychain worked would be a second, stale key.
        await rm(file, { force: true });
      }
    },
  };
}

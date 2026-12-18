import { safeStorage } from 'electron';

import type { KeyCipher } from './key-vault';

/** The system keychain, through Electron's safeStorage. Use after the app is ready. */
export const systemKeyCipher: KeyCipher = {
  isAvailable: async () => {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
    // On Linux without a keyring, Chromium encrypts with a password that is the same on every
    // machine. That is not a vault, so the key is not written to disk there.
    return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text';
  },
  encrypt: (plain) => safeStorage.encryptStringAsync(plain),
  decrypt: async (data) => {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(data));
    return { text: result, shouldReEncrypt };
  },
};

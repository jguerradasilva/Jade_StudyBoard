// The Anthropic API key lives only in the Android Keystore, through expo-secure-store (F1). It is
// never written to the database, never logged and never part of an export, a backup or the sync
// file: expo-secure-store's storage is left out of Android Auto Backup (app.json, F24).
import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';

const KEY = 'jade.anthropicApiKey';

export interface KeyVault {
  read: () => Promise<string | null>;
  store: (key: string) => Promise<void>;
  remove: () => Promise<void>;
}

export const keyVault: KeyVault = {
  read: async () => {
    const value = await getItemAsync(KEY);
    return value === null || value === '' ? null : value;
  },
  store: (key) => setItemAsync(KEY, key),
  remove: () => deleteItemAsync(KEY),
};

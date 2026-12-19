// The API keys live only in the Android Keystore, through expo-secure-store (F1): one entry per
// provider (ADR 028). A key is never written to the database, never logged and never part of an
// export, a backup or the sync file: expo-secure-store's storage is left out of Android Auto
// Backup (app.json, F24).
import type { Provider } from '@jade/core';
import { deleteItemAsync, getItemAsync, setItemAsync } from 'expo-secure-store';

/** The first one keeps the name it had before there were others. */
const ENTRIES: Record<Provider, string> = {
  anthropic: 'jade.anthropicApiKey',
  openai: 'jade.openaiApiKey',
  gemini: 'jade.geminiApiKey',
};

export interface KeyVault {
  read: () => Promise<string | null>;
  store: (key: string) => Promise<void>;
  remove: () => Promise<void>;
}

/** Where the key of one provider is kept. */
export function keyVaultOf(provider: Provider): KeyVault {
  const entry = ENTRIES[provider];
  return {
    read: async () => {
      const value = await getItemAsync(entry);
      return value === null || value === '' ? null : value;
    },
    store: (key) => setItemAsync(entry, key),
    remove: () => deleteItemAsync(entry),
  };
}

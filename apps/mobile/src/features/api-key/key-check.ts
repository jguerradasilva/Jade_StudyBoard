// Checking and storing a key: the rules are core's (`parseApiKey`, `validateApiKey`); this only
// puts them in order. No React Native here, so it is tested in Node.
import { parseApiKey, validateApiKey, type ClaudeApi } from '@jade/core';

import type { KeyVault } from '../../platform/key-vault';
import { t } from '../../i18n';

export type KeyResult = { ok: true } | { ok: false; message: string };

export interface KeyServices {
  vault: KeyVault;
  createClaudeApi: (apiKey: string) => ClaudeApi;
}

/** Checks the key with the API and stores it only when the API accepts it. */
export async function saveKey(input: string, services: KeyServices): Promise<KeyResult> {
  const parsed = parseApiKey(input);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const check = await validateApiKey(services.createClaudeApi(parsed.key));
  if (!check.ok) return { ok: false, message: check.error.message };
  await services.vault.store(parsed.key);
  return { ok: true };
}

/** Checks the stored key with the API. */
export async function testStoredKey(services: KeyServices): Promise<KeyResult> {
  const key = await services.vault.read();
  if (key === null) return { ok: false, message: t().apiKey.noKeyStored };
  const check = await validateApiKey(services.createClaudeApi(key));
  return check.ok ? { ok: true } : { ok: false, message: check.error.message };
}

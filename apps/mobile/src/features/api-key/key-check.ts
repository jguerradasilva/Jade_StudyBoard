// Checking and storing a key: the rules are core's (`parseApiKey`, `validateApiKey`); this only
// puts them in order. No React Native here, so it is tested in Node.
import {
  ClaudeError,
  parseApiKey,
  validateApiKey,
  type ClaudeApi,
  type ListedProvider,
  type Provider,
} from '@jade/core';

import type { KeyVault } from '../../platform/key-vault';
import { t } from '../../i18n';

export type KeyResult = { ok: true } | { ok: false; message: string };

export interface KeyServices {
  /** Whose key this is (ADR 028). */
  provider: Provider;
  /** The vault of that provider. */
  vault: KeyVault;
  createClaudeApi: (apiKey: string, provider: Provider) => ClaudeApi;
  /** The models OpenAI or Gemini lists for a key: asking for them is the check of the key. */
  listModels: (apiKey: string, provider: ListedProvider) => Promise<string[]>;
  /** Told what the provider listed for a key that works, to pick a model to start with. */
  onModels?: (provider: ListedProvider, models: string[]) => void;
}

async function check(key: string, services: KeyServices): Promise<KeyResult> {
  const { provider } = services;
  if (provider === 'anthropic') {
    const result = await validateApiKey(services.createClaudeApi(key, provider));
    return result.ok ? { ok: true } : { ok: false, message: result.error.message };
  }
  try {
    const models = await services.listModels(key, provider);
    services.onModels?.(provider, models);
    return { ok: true };
  } catch (error) {
    const known = error instanceof ClaudeError ? error : new ClaudeError('network', { provider });
    return { ok: false, message: known.message };
  }
}

/** Checks the key with the API and stores it only when the API accepts it. */
export async function saveKey(input: string, services: KeyServices): Promise<KeyResult> {
  const parsed = parseApiKey(input);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const result = await check(parsed.key, services);
  if (result.ok) await services.vault.store(parsed.key);
  return result;
}

/** Checks the stored key with the API. */
export async function testStoredKey(services: KeyServices): Promise<KeyResult> {
  const key = await services.vault.read();
  if (key === null) return { ok: false, message: t().apiKey.noKeyStored };
  return check(key, services);
}

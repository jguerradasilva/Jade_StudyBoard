import {
  adoptSuggestedModel,
  getDevicePreferences,
  type DbContext,
  type Provider,
} from '@jade/core';
import { useCallback, useEffect, useState } from 'react';

import { createClaudeApi, listModels } from '../../platform/claude';
import { keyVaultOf } from '../../platform/key-vault';
import type { KeyServices } from './key-check';

/** Whether a key of the provider is stored. Null while the Keystore is being read. */
export function useHasApiKey(provider: Provider): { hasKey: boolean | null; refresh: () => void } {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const refresh = useCallback(() => {
    keyVaultOf(provider)
      .read()
      .then(
        (key) => {
          setHasKey(key !== null);
        },
        () => {
          setHasKey(false);
        },
      );
  }, [provider]);
  useEffect(() => {
    setHasKey(null);
    refresh();
  }, [refresh]);
  return { hasKey, refresh };
}

/** The provider chosen on this phone, as it is now. */
export function providerNow(context: DbContext): Provider {
  return getDevicePreferences(context).provider;
}

/** What checking and storing a key of a provider needs on this phone. */
export function keyServices(context: DbContext, provider: Provider): KeyServices {
  return {
    provider,
    vault: keyVaultOf(provider),
    createClaudeApi,
    listModels,
    // The first key of OpenAI or Gemini that works also picks the model to start with.
    onModels: (listed, models) => {
      adoptSuggestedModel(context, listed, models);
    },
  };
}

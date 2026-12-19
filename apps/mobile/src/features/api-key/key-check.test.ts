import { ClaudeError } from '@jade/core';
import { createFakeClaudeApi } from '@jade/core/testing/fake-claude';
import { describe, expect, it } from 'vitest';

import type { KeyVault } from '../../platform/key-vault';
import { saveKey, testStoredKey } from './key-check';

const KEY = 'sk-ant-api03-test-key-0123456789';

function memoryVault(initial: string | null = null) {
  let stored = initial;
  const vault: KeyVault = {
    read: () => Promise.resolve(stored),
    store: (key) => {
      stored = key;
      return Promise.resolve();
    },
    remove: () => {
      stored = null;
      return Promise.resolve();
    },
  };
  return { vault, stored: () => stored };
}

describe('API key on the phone (F1)', () => {
  it('stores a key only after the API accepted it', async () => {
    const memory = memoryVault();
    const fake = createFakeClaudeApi();
    const used: string[] = [];
    const result = await saveKey(`  ${KEY}\n`, {
      vault: memory.vault,
      createClaudeApi: (key) => {
        used.push(key);
        return fake.api;
      },
    });
    expect(result).toEqual({ ok: true });
    expect(used).toEqual([KEY]);
    expect(memory.stored()).toBe(KEY);
  });

  it('keeps nothing when the API refuses the key or cannot be reached', async () => {
    for (const error of [new ClaudeError('invalid-key'), new Error('offline')]) {
      const memory = memoryVault();
      const fake = createFakeClaudeApi([error]);
      const result = await saveKey(KEY, { vault: memory.vault, createClaudeApi: () => fake.api });
      expect(result.ok).toBe(false);
      expect(memory.stored()).toBeNull();
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });

  it('refuses text that is not a key without calling the API', async () => {
    const memory = memoryVault();
    const fake = createFakeClaudeApi();
    expect(await saveKey('  ', { vault: memory.vault, createClaudeApi: () => fake.api })).toEqual({
      ok: false,
      message: 'Enter your API key.',
    });
    expect(fake.keyChecks()).toBe(0);
  });

  it('tests the stored key', async () => {
    const fake = createFakeClaudeApi();
    expect(
      await testStoredKey({ vault: memoryVault(KEY).vault, createClaudeApi: () => fake.api }),
    ).toEqual({ ok: true });
    expect(
      await testStoredKey({ vault: memoryVault().vault, createClaudeApi: () => fake.api }),
    ).toEqual({ ok: false, message: 'There is no API key on this phone.' });
  });
});

import { ClaudeError } from '@jade/core';
import { createFakeClaudeApi } from '@jade/core/testing/fake-claude';
import { describe, expect, it } from 'vitest';

import type { KeyVault } from '../../platform/key-vault';
import { saveKey, testStoredKey, type KeyServices } from './key-check';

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

/** The services of a phone whose provider is Claude, unless told otherwise. */
function services(vault: KeyVault, overrides: Partial<KeyServices> = {}): KeyServices {
  return {
    provider: 'anthropic',
    vault,
    createClaudeApi: () => createFakeClaudeApi().api,
    listModels: () => Promise.reject(new Error('not asked for Claude')),
    ...overrides,
  };
}

describe('API key on the phone (F1)', () => {
  it('stores a key only after the API accepted it', async () => {
    const memory = memoryVault();
    const fake = createFakeClaudeApi();
    const used: string[] = [];
    const result = await saveKey(
      `  ${KEY}\n`,
      services(memory.vault, {
        createClaudeApi: (key) => {
          used.push(key);
          return fake.api;
        },
      }),
    );
    expect(result).toEqual({ ok: true });
    expect(used).toEqual([KEY]);
    expect(memory.stored()).toBe(KEY);
  });

  it('keeps nothing when the API refuses the key or cannot be reached', async () => {
    for (const error of [new ClaudeError('invalid-key'), new Error('offline')]) {
      const memory = memoryVault();
      const fake = createFakeClaudeApi([error]);
      const result = await saveKey(
        KEY,
        services(memory.vault, { createClaudeApi: () => fake.api }),
      );
      expect(result.ok).toBe(false);
      expect(memory.stored()).toBeNull();
      expect(JSON.stringify(result)).not.toContain(KEY);
    }
  });

  it('refuses text that is not a key without calling the API', async () => {
    const memory = memoryVault();
    const fake = createFakeClaudeApi();
    expect(
      await saveKey('  ', services(memory.vault, { createClaudeApi: () => fake.api })),
    ).toEqual({ ok: false, message: 'Enter your API key.' });
    expect(fake.keyChecks()).toBe(0);
  });

  it('tests the stored key', async () => {
    const fake = createFakeClaudeApi();
    expect(
      await testStoredKey(services(memoryVault(KEY).vault, { createClaudeApi: () => fake.api })),
    ).toEqual({ ok: true });
    expect(await testStoredKey(services(memoryVault().vault))).toEqual({
      ok: false,
      message: 'There is no API key on this phone.',
    });
  });

  it('checks a key of OpenAI or Gemini by listing its models (ADR 028)', async () => {
    const openAiKey = `sk-proj-${'aB3'.repeat(16)}`;
    const memory = memoryVault();
    const asked: [string, string][] = [];
    const told: [string, string[]][] = [];
    const openai = services(memory.vault, {
      provider: 'openai',
      // The Claude API never sees the key of another provider.
      createClaudeApi: () => {
        throw new Error('the Claude API was asked');
      },
      listModels: (key, provider) => {
        asked.push([provider, key]);
        return Promise.resolve(['gpt-5.2', 'gpt-5.2-mini']);
      },
      onModels: (provider, models) => {
        told.push([provider, models]);
      },
    });
    expect(await saveKey(` ${openAiKey} `, openai)).toEqual({ ok: true });
    expect(memory.stored()).toBe(openAiKey);
    expect(asked).toEqual([['openai', openAiKey]]);
    expect(told).toEqual([['openai', ['gpt-5.2', 'gpt-5.2-mini']]]);
    expect(await testStoredKey(openai)).toEqual({ ok: true });

    // A key the provider refuses is not stored, and the message says whose key it was.
    const refused = memoryVault();
    const result = await saveKey(
      openAiKey,
      services(refused.vault, {
        provider: 'gemini',
        listModels: () => Promise.reject(new ClaudeError('invalid-key', { provider: 'gemini' })),
      }),
    );
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).toContain('Google');
    expect(JSON.stringify(result)).not.toContain(openAiKey);
    expect(refused.stored()).toBeNull();
  });
});

import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createKeyVault, type KeyCipher } from './key-vault';

const KEY = 'sk-ant-api03-test-key-0123456789';

/** A reversible stand-in for the keychain: the stored bytes never contain the key as text. */
function fakeCipher(options: { available?: boolean; generation?: number } = {}) {
  const state = { available: options.available ?? true, generation: options.generation ?? 1 };
  const cipher: KeyCipher = {
    isAvailable: () => Promise.resolve(state.available),
    encrypt: (plain) =>
      Promise.resolve(
        Buffer.from(`v${String(state.generation)}:${Buffer.from(plain).toString('hex')}`),
      ),
    decrypt: (data) => {
      const [version, hex] = Buffer.from(data).toString().split(':');
      if (!version?.startsWith('v') || hex === undefined) {
        return Promise.reject(new Error('cannot decrypt'));
      }
      return Promise.resolve({
        text: Buffer.from(hex, 'hex').toString(),
        shouldReEncrypt: version !== `v${String(state.generation)}`,
      });
    },
  };
  return { cipher, state };
}

let directory: string;
let file: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'jade-vault-'));
  file = join(directory, 'nested', 'api-key.bin');
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('key vault with a system keychain', () => {
  it('keeps the last key when saves overlap, and leaves no temporary file behind', async () => {
    const { cipher } = fakeCipher();
    // Encryption that finishes in the opposite order of the calls, as a keychain may.
    let pending = 0;
    const slowCipher: KeyCipher = {
      ...cipher,
      encrypt: async (plain) => {
        pending += 1;
        await new Promise((resolve) => setTimeout(resolve, 30 - pending * 10));
        return cipher.encrypt(plain);
      },
    };
    const vault = createKeyVault(file, slowCipher);

    const results = await Promise.allSettled([
      vault.store(`${KEY}-first`),
      vault.store(`${KEY}-second`),
      vault.store(`${KEY}-third`),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    expect(await vault.read()).toBe(`${KEY}-third`);
    expect(readdirSync(join(directory, 'nested'))).toEqual(['api-key.bin']);
  });

  it('does not bring an older key back when the keychain rotates during a save', async () => {
    const { cipher, state } = fakeCipher();
    const vault = createKeyVault(file, cipher);
    await vault.store(`${KEY}-old`);
    state.generation = 2;

    // The read finds the old key under the old keychain key while a new key is being stored.
    const [read] = await Promise.all([vault.read(), vault.store(`${KEY}-new`)]);

    expect([`${KEY}-old`, `${KEY}-new`]).toContain(read);
    expect(await vault.read()).toBe(`${KEY}-new`);
    expect(readFileSync(file).toString().startsWith('v2:')).toBe(true);
  });

  it('has no key at first', async () => {
    const vault = createKeyVault(file, fakeCipher().cipher);
    expect(await vault.storage()).toBe('vault');
    expect(await vault.has()).toBe(false);
    expect(await vault.read()).toBeNull();
  });

  it('stores the key encrypted, readable by the owner only, and reads it back after a restart', async () => {
    const { cipher } = fakeCipher();
    await createKeyVault(file, cipher).store(KEY);

    const stored = readFileSync(file);
    expect(stored.includes(KEY)).toBe(false);
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(directory, 'nested'))).toEqual(['api-key.bin']);

    const afterRestart = createKeyVault(file, cipher);
    expect(await afterRestart.has()).toBe(true);
    expect(await afterRestart.read()).toBe(KEY);
  });

  it('replaces the key', async () => {
    const vault = createKeyVault(file, fakeCipher().cipher);
    await vault.store(KEY);
    await vault.store('sk-ant-api03-another-key-9876543210');
    expect(await vault.read()).toBe('sk-ant-api03-another-key-9876543210');
  });

  it('treats a file it cannot decrypt as no key', async () => {
    const vault = createKeyVault(file, fakeCipher().cipher);
    await vault.store(KEY);
    writeFileSync(file, 'damaged');
    expect(await vault.has()).toBe(false);
    expect(await vault.read()).toBeNull();
  });

  it('encrypts the key again when the keychain says its own key changed', async () => {
    const { cipher, state } = fakeCipher();
    const vault = createKeyVault(file, cipher);
    await vault.store(KEY);
    state.generation = 2;

    expect(await vault.read()).toBe(KEY);
    expect(readFileSync(file).toString().startsWith('v2:')).toBe(true);
  });
});

describe('key vault without a system keychain', () => {
  it('keeps the key in memory only, until the app closes', async () => {
    const { cipher } = fakeCipher({ available: false });
    const vault = createKeyVault(file, cipher);
    expect(await vault.storage()).toBe('session');

    await vault.store(KEY);
    expect(await vault.read()).toBe(KEY);
    expect(readdirSync(directory)).toEqual([]);

    const afterRestart = createKeyVault(file, cipher);
    expect(await afterRestart.has()).toBe(false);
  });

  it('removes a key file left from when the keychain worked', async () => {
    const { cipher, state } = fakeCipher();
    const vault = createKeyVault(file, cipher);
    await vault.store(KEY);
    state.available = false;

    expect(await vault.has()).toBe(false);
    await vault.store('sk-ant-api03-another-key-9876543210');
    expect(readdirSync(join(directory, 'nested'))).toEqual([]);
  });
});

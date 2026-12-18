import { describe, expect, it } from 'vitest';

import { parseApiKey } from './key';

describe('parseApiKey', () => {
  it('removes the spaces and line breaks around a pasted key', () => {
    expect(parseApiKey('  sk-ant-api03-abc_DEF-123\n')).toEqual({
      ok: true,
      key: 'sk-ant-api03-abc_DEF-123',
    });
  });

  it('does not insist on a prefix: the format is not ours to fix', () => {
    expect(parseApiKey('some-future-key-format.123')).toMatchObject({ ok: true });
  });

  it('asks for a key when there is none', () => {
    expect(parseApiKey('')).toEqual({ ok: false, message: 'Enter your API key.' });
    expect(parseApiKey(' \n\t ')).toMatchObject({ ok: false, message: 'Enter your API key.' });
  });

  it('refuses text that cannot be a key, without repeating it', () => {
    for (const input of [
      'sk-ant-api03 abc',
      'sk-ant-\napi03',
      'sk-ant-chavé',
      'sk-ant-\u0000',
      `sk-ant-${'a'.repeat(600)}`,
    ]) {
      const result = parseApiKey(input);
      expect(result.ok, input).toBe(false);
      if (!result.ok) expect(result.message).not.toContain('sk-ant');
    }
  });
});

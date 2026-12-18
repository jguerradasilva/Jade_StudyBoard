// What can be said about an API key before asking the API. Kept loose on purpose: the format of
// the keys is Anthropic's to change, so only text that cannot be a key at all is turned away.

const MAX_KEY_LENGTH = 512;

export type ParsedApiKey = { ok: true; key: string } | { ok: false; message: string };

/**
 * Cleans what the user pasted (spaces and line breaks around the key) and refuses text that no
 * HTTP header could carry. The message never repeats the input.
 */
export function parseApiKey(input: string): ParsedApiKey {
  const key = input.trim();
  if (key === '') return { ok: false, message: 'Enter your API key.' };
  if (key.length > MAX_KEY_LENGTH || !/^[\x21-\x7e]+$/.test(key)) {
    return {
      ok: false,
      message: 'This does not look like an API key. Paste the key exactly as the Console shows it.',
    };
  }
  return { ok: true, key };
}

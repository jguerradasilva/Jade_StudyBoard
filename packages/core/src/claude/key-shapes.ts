// What an API key of each provider looks like (ADR 028), for the two places that must never let
// one through: the messages of errors, and the files the user exports or syncs.

/** Anthropic: `sk-ant-…`. */
const ANTHROPIC = 'sk-ant-[A-Za-z0-9_-]';
/** OpenAI: `sk-…`, a long run with a digit in it, so a hyphenated phrase is not taken for one. */
const OPENAI = /\bsk-(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{32,}/;
/** Google: `AIza…`. */
const GOOGLE = /\bAIza[0-9A-Za-z_-]{30,}/;

/** For user content: long enough to be a key, so a text about keys is not refused. */
const IN_CONTENT: readonly RegExp[] = [new RegExp(`${ANTHROPIC}{16,}`), OPENAI, GOOGLE];
/** For error messages: anything that starts like a key goes, even cut short. */
const IN_MESSAGES: readonly RegExp[] = [new RegExp(`${ANTHROPIC}{8,}`), OPENAI, GOOGLE];

/** True for a text that holds something shaped like an API key of any provider. */
export function looksLikeApiKey(text: string): boolean {
  return IN_CONTENT.some((shape) => shape.test(text));
}

/** The text with everything key-shaped replaced. */
export function replaceKeyShaped(text: string, replacement: string): string {
  let out = text;
  for (const shape of IN_MESSAGES) out = out.replace(new RegExp(shape.source, 'g'), replacement);
  return out;
}

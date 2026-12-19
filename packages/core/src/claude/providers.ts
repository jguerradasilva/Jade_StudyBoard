// The model providers the app can ask (ADR 028): Claude, and from MVP 4 also OpenAI and Gemini.
// Each one is reached with the user's own key, straight from the device, or through its chat by
// copy and paste (ADR 022). The rest of core sees all of them through `ClaudeApi`.
import type { CallOptions, ClaudeApi } from './api';

export const PROVIDERS = ['anthropic', 'openai', 'gemini'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const DEFAULT_PROVIDER: Provider = 'anthropic';
/** The providers whose models the user picks from what the provider lists for the key. */
export const LISTED_PROVIDERS = ['openai', 'gemini'] as const;
export type ListedProvider = (typeof LISTED_PROVIDERS)[number];

/** Product names: they are the same in every language. */
export const PROVIDER_NAMES: Record<
  Provider,
  {
    /** Who gives the API key. */
    company: string;
    /** What the user talks to in the chat. */
    assistant: string;
    /** Where the user gets a key. Opened only by the user. */
    keyPage: string;
    /** Where a new chat starts, for the chat mode (ADR 022). Opened only by the user. */
    chatPage: string;
    /** How a key of this provider starts, as a hint in the key field. */
    keyHint: string;
  }
> = {
  anthropic: {
    company: 'Anthropic',
    assistant: 'Claude',
    keyPage: 'https://console.anthropic.com/settings/keys',
    chatPage: 'https://claude.ai/new',
    keyHint: 'sk-ant-…',
  },
  openai: {
    company: 'OpenAI',
    assistant: 'ChatGPT',
    keyPage: 'https://platform.openai.com/api-keys',
    chatPage: 'https://chatgpt.com/',
    keyHint: 'sk-…',
  },
  gemini: {
    company: 'Google',
    assistant: 'Gemini',
    keyPage: 'https://aistudio.google.com/apikey',
    chatPage: 'https://gemini.google.com/app',
    keyHint: 'AIza…',
  },
};

/** The model name recorded for an answer that came through the chat of a provider. */
export const CHAT_MODELS: Record<Provider, string> = {
  anthropic: 'claude-chat',
  openai: 'chatgpt-chat',
  gemini: 'gemini-chat',
};

/** A model id as a provider lists it. Checked before it goes into a URL or a setting. */
export const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;

/** A provider's API with what Settings needs besides: the models the key can use. */
export interface ProviderApi extends ClaudeApi {
  /** The ids of the models that can draft, as the provider lists them for this key. */
  listModels(options?: CallOptions): Promise<string[]>;
}

/** The version in a model id, for sorting: `gpt-5.2` is `[5, 2]`, `gemini-2.5-pro` is `[2, 5]`. */
function versionOf(id: string): number[] {
  const match = /(\d+(?:\.\d+)*)/.exec(id);
  return match?.[1]?.split('.').map(Number) ?? [];
}

function newerFirst(a: string, b: string): number {
  const [va, vb] = [versionOf(a), versionOf(b)];
  for (let index = 0; index < Math.max(va.length, vb.length); index += 1) {
    const difference = (vb[index] ?? 0) - (va[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return a.length - b.length || (a < b ? -1 : 1);
}

/** The shapes of the general models of each provider, best guess first. */
const PREFERRED: Record<ListedProvider, readonly RegExp[]> = {
  openai: [/^gpt-\d+(\.\d+)?$/, /^gpt-\d+(\.\d+)?-mini$/, /^gpt-/],
  gemini: [/^gemini-\d+(\.\d+)?-pro$/, /^gemini-\d+(\.\d+)?-flash$/, /^gemini-/],
};

/** Models that cannot write cards from a page: other media, embeddings, fixed snapshots of tools. */
const NOT_FOR_DRAFTING =
  /embed|whisper|tts|audio|realtime|transcribe|image|dall-e|sora|moderation|search|instruct|babbage|davinci|codex|computer-use|aqa|imagen|veo|robotics|live|native|learnlm|gemma/i;

/**
 * OpenAI serves its `-pro` models (`o3-pro`, `gpt-5.2-pro`) through the Responses API alone, and
 * the adapter speaks Chat Completions (ADR 028): choosing one would fail every request.
 */
const OPENAI_NOT_ON_CHAT = /-pro(-|$)/;

/** The models of a list that can draft, newest first. */
export function draftingModels(provider: ListedProvider, ids: readonly string[]): string[] {
  const prefix = provider === 'openai' ? /^(gpt-|o\d|chatgpt-)/ : /^gemini-/;
  const kept = ids.filter(
    (id) =>
      MODEL_ID_PATTERN.test(id) &&
      prefix.test(id) &&
      !NOT_FOR_DRAFTING.test(id) &&
      !(provider === 'openai' && OPENAI_NOT_ON_CHAT.test(id)),
  );
  return [...new Set(kept)].sort(newerFirst);
}

/**
 * The model to offer first from what a provider lists: its newest general model. The lists
 * change faster than the app, so nothing is hard-coded but the shape of the names. Null when
 * the list has no model that fits; the user then picks one.
 */
export function suggestModel(provider: ListedProvider, ids: readonly string[]): string | null {
  const models = draftingModels(provider, ids);
  for (const shape of PREFERRED[provider]) {
    const found = models.find((id) => shape.test(id));
    if (found) return found;
  }
  return models[0] ?? null;
}

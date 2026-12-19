// One door to the providers reached by plain HTTPS (ADR 028).
import type { PlatformFetch } from '../ports';
import { createGeminiApi } from './gemini';
import { createOpenAiApi } from './openai';
import type { ListedProvider, ProviderApi } from './providers';

/** A client for one use of a key of OpenAI or Gemini. The key stays inside it. */
export function createProviderApi(
  provider: ListedProvider,
  config: {
    apiKey: string;
    fetch?: PlatformFetch;
    maxRetries?: number;
    sleep?: (milliseconds: number) => Promise<void>;
  },
): ProviderApi {
  return provider === 'openai' ? createOpenAiApi(config) : createGeminiApi(config);
}

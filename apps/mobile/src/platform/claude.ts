// A client for one use of a key, with Expo's fetch, which can read a response as a stream.
import {
  createProviderApi,
  createSdkClaudeApi,
  type ClaudeApi,
  type ListedProvider,
  type Provider,
} from '@jade/core';
import { fetch } from 'expo/fetch';

/** Claude through its SDK; OpenAI and Gemini by plain HTTPS (ADR 028). */
export function createClaudeApi(apiKey: string, provider: Provider): ClaudeApi {
  return provider === 'anthropic'
    ? createSdkClaudeApi({ apiKey, fetch })
    : createProviderApi(provider, { apiKey, fetch });
}

/** The models OpenAI or Gemini lists for a key. It doubles as the check of that key. */
export function listModels(apiKey: string, provider: ListedProvider): Promise<string[]> {
  return createProviderApi(provider, { apiKey, fetch }).listModels();
}

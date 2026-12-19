// A Claude client for one use of a key, with Expo's fetch, which can read a response as a stream.
import { createSdkClaudeApi, type ClaudeApi } from '@jade/core';
import { fetch } from 'expo/fetch';

export function createClaudeApi(apiKey: string): ClaudeApi {
  return createSdkClaudeApi({ apiKey, fetch });
}

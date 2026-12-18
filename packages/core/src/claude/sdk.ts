// The Claude API through the official SDK. This is the only file that imports it.
import Anthropic from '@anthropic-ai/sdk';

import type { PlatformFetch } from '../ports';
import type { ClaudeApi, MessageResponse } from './api';
import { ClaudeError, redactKeys, type ClaudeErrorKind } from './errors';

/** Beta that lets a model that declines a request hand over to another one on the server. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

function kindForStatus(status: number, message: string): ClaudeErrorKind {
  if (/credit balance/i.test(message)) return 'billing';
  if (status === 401) return 'invalid-key';
  if (status === 402) return 'billing';
  if (status === 403) return 'permission';
  if (status === 408) return 'timeout';
  if (status === 429) return 'rate-limit';
  if (status >= 500) return 'unavailable';
  return 'bad-request';
}

function refusalCategoryOf(message: object): string | null {
  const details = (message as { stop_details?: { category?: unknown } | null }).stop_details;
  return typeof details?.category === 'string' && details.category ? details.category : null;
}

/** Turns whatever the SDK threw into a `ClaudeError` that carries no request data. */
function toClaudeError(error: unknown, apiKey: string): ClaudeError {
  if (error instanceof ClaudeError) return error;
  if (error instanceof Anthropic.APIUserAbortError) return new ClaudeError('cancelled');
  if (error instanceof Anthropic.APIConnectionTimeoutError) return new ClaudeError('timeout');
  if (error instanceof Anthropic.APIConnectionError) return new ClaudeError('network');
  if (error instanceof Anthropic.APIError && typeof error.status === 'number') {
    const detail = redactKeys(error.message, apiKey);
    const headers = error.headers as { get(name: string): string | null } | undefined;
    const retryAfter = Number(headers?.get('retry-after'));
    return new ClaudeError(kindForStatus(error.status, detail), {
      status: error.status,
      detail,
      requestId: error.requestID ?? undefined,
      retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    });
  }
  // An error in the middle of a stream, or one from the platform's fetch.
  if (error instanceof Anthropic.APIError) {
    return new ClaudeError('unavailable', { detail: redactKeys(error.message, apiKey) });
  }
  return new ClaudeError('network');
}

/**
 * Creates the client for one use. The key stays in this closure: it is not stored, not logged
 * (the SDK's logging is off) and not copied into errors. On desktop this runs in the main process.
 */
export function createSdkClaudeApi(config: {
  apiKey: string;
  fetch?: PlatformFetch;
  /** How many times the SDK tries again after a rate limit, a 5xx or a dropped connection. */
  maxRetries?: number;
}): ClaudeApi {
  const apiKey = config.apiKey.trim();
  const client = new Anthropic({
    apiKey,
    // Never pick up a token or a base URL from the environment of the process.
    authToken: null,
    baseURL: 'https://api.anthropic.com',
    fetch: config.fetch as never,
    timeout: REQUEST_TIMEOUT_MS,
    maxRetries: config.maxRetries ?? 2,
    logLevel: 'off',
    // The key belongs to the user and never leaves their device except to call this API.
    dangerouslyAllowBrowser: true,
  });

  return {
    async createMessage(request, options = {}) {
      try {
        const { fallbacks, ...body } = request;
        const signal = options.signal as never;
        // Streaming keeps a long answer from running into an idle connection limit.
        const message = fallbacks
          ? await client.beta.messages
              .stream({ ...body, fallbacks, betas: [FALLBACK_BETA] }, { signal })
              .finalMessage()
          : await client.messages.stream(body, { signal }).finalMessage();

        const blocks: readonly { type: string; text?: string }[] = message.content;
        const text = blocks
          .map((block) => (block.type === 'text' ? (block.text ?? '') : ''))
          .join('');
        const usage = message.usage;
        const iterations: readonly { type?: string }[] =
          'iterations' in usage && Array.isArray(usage.iterations) ? usage.iterations : [];
        const response: MessageResponse = {
          model: message.model,
          stopReason: message.stop_reason,
          refusalCategory: refusalCategoryOf(message),
          text,
          fallbackUsed: iterations.some((iteration) => iteration.type === 'fallback_message'),
          usage: {
            inputTokens: usage.input_tokens,
            outputTokens: usage.output_tokens,
            cacheCreationInputTokens: usage.cache_creation_input_tokens ?? 0,
            cacheReadInputTokens: usage.cache_read_input_tokens ?? 0,
          },
        };
        return response;
      } catch (error) {
        throw toClaudeError(error, apiKey);
      }
    },

    async checkKey(options = {}) {
      try {
        // Listing models needs a valid key and costs no tokens.
        await client.models.list(
          { limit: 1 },
          { signal: options.signal as never, maxRetries: Math.min(config.maxRetries ?? 1, 1) },
        );
      } catch (error) {
        throw toClaudeError(error, apiKey);
      }
    },
  };
}

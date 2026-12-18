// The Claude API as the rest of core sees it: two calls, described with plain data.
// The request has the shape of the Messages API body, so tests can assert exactly what is sent.
import type { CancelSignal } from '../ports';

export type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';

/** Marks the end of a prefix the API may cache. */
export interface CacheControl {
  type: 'ephemeral';
}

export interface TextBlock {
  type: 'text';
  text: string;
  cache_control?: CacheControl;
}

export interface ImageBlock {
  type: 'image';
  source: { type: 'base64'; media_type: ImageMediaType; data: string };
}

export type Effort = 'low' | 'medium' | 'high';

export interface MessageRequest {
  model: string;
  max_tokens: number;
  system: TextBlock[];
  messages: [{ role: 'user'; content: (TextBlock | ImageBlock)[] }];
  output_config: {
    effort: Effort;
    format: { type: 'json_schema'; schema: Record<string, unknown> };
  };
  /**
   * When set, a model that declines the request hands over to another one on the server
   * (the `server-side-fallback-2026-07-01` beta).
   */
  fallbacks?: 'default';
}

export interface MessageUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
}

export interface MessageResponse {
  /** The model that wrote the answer. It differs from the one asked for after a fallback. */
  model: string;
  stopReason: string | null;
  /** Why the model declined, when `stopReason` is `refusal`. */
  refusalCategory: string | null;
  /** The text of the answer. */
  text: string;
  fallbackUsed: boolean;
  usage: MessageUsage;
}

export interface CallOptions {
  /** Lets the user cancel. Pass an `AbortSignal`. */
  signal?: CancelSignal;
}

/**
 * The calls core makes to the Claude API. `createSdkClaudeApi` implements it with the official
 * SDK; tests implement it with recorded answers. Every failure is thrown as a `ClaudeError`.
 */
export interface ClaudeApi {
  createMessage(request: MessageRequest, options?: CallOptions): Promise<MessageResponse>;
  /** Asks the API something that needs a valid key and costs no tokens (F1). */
  checkKey(options?: CallOptions): Promise<void>;
}

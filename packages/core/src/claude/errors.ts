/** Why a call to the Claude API did not give cards. The screens choose what to offer from this. */
export type ClaudeErrorKind =
  /** The API refused the key (HTTP 401). */
  | 'invalid-key'
  /** The key is valid but may not do this (HTTP 403), for example use this model. */
  | 'permission'
  /** The account has no credit left. */
  | 'billing'
  /** Too many requests or tokens for now (HTTP 429). */
  | 'rate-limit'
  /** The API is overloaded or failing (HTTP 5xx). */
  | 'unavailable'
  /** No connection, or the connection dropped. */
  | 'network'
  | 'timeout'
  /** The user cancelled. */
  | 'cancelled'
  /** The API did not accept the request (HTTP 400, 413, 422). */
  | 'bad-request'
  /** The model declined to work with this content. */
  | 'refusal'
  /** The answer was cut off at the token limit. */
  | 'truncated'
  /** The answer was not the JSON that was asked for. */
  | 'invalid-response'
  /** The capture has almost nothing to draft from. No request was sent. */
  | 'nothing-to-draft';

const MESSAGES: Record<ClaudeErrorKind, string> = {
  'invalid-key': 'The API key was not accepted. Check the key in Settings.',
  permission: 'This API key is not allowed to do that. Check the key and the model in Settings.',
  billing: 'The Anthropic account has no credit left. Add credit in the Anthropic Console.',
  'rate-limit': 'The API rate limit was reached. Wait a moment and try again.',
  unavailable: 'The Claude API is not available right now. Try again in a moment.',
  network: 'Could not reach the Claude API. Check the internet connection.',
  timeout: 'The request took too long and was stopped. Try again, or ask for fewer cards.',
  cancelled: 'The request was cancelled.',
  'bad-request': 'The Claude API did not accept the request.',
  refusal: 'The model declined to draft cards from this content.',
  truncated: 'The answer was cut off before it was complete. Ask for fewer cards.',
  'invalid-response': 'The answer could not be read as cards. Try again.',
  'nothing-to-draft':
    'The capture has almost no text and no images, so there is nothing to draft from.',
};

const KEY_SHAPED = /sk-ant-[A-Za-z0-9_-]{8,}/g;

/**
 * Removes anything that looks like an API key from a text. Every message that leaves the client
 * goes through here, so a key cannot reach a log or the screen through an error.
 */
export function redactKeys(text: string, apiKey?: string): string {
  let out = text;
  if (apiKey && apiKey.length >= 8) out = out.split(apiKey).join('[redacted key]');
  return out.replace(KEY_SHAPED, '[redacted key]');
}

export interface ClaudeErrorDetails {
  /** HTTP status, when the API answered. */
  status?: number;
  /** What the API said, with keys redacted. For a bug report, not for the main error text. */
  detail?: string;
  /** Request id of the API, for support. */
  requestId?: string;
  /** Seconds to wait before trying again, when the API said so. */
  retryAfterSeconds?: number;
  /** Why the model declined, when it said so. */
  refusalCategory?: string;
}

/**
 * The only error the Claude client throws. It never carries the request, its headers or the key,
 * and it has no `cause`, so logging it whole is safe.
 */
export class ClaudeError extends Error {
  readonly kind: ClaudeErrorKind;
  readonly status: number | null;
  readonly detail: string | null;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;
  readonly refusalCategory: string | null;

  constructor(kind: ClaudeErrorKind, details: ClaudeErrorDetails = {}) {
    super(MESSAGES[kind]);
    this.name = 'ClaudeError';
    this.kind = kind;
    this.status = details.status ?? null;
    this.detail = details.detail ? redactKeys(details.detail).slice(0, 500) : null;
    this.requestId = details.requestId ?? null;
    this.retryAfterSeconds = details.retryAfterSeconds ?? null;
    this.refusalCategory = details.refusalCategory ?? null;
  }

  /** True when trying the same request again later can work. */
  get retryable(): boolean {
    return ['rate-limit', 'unavailable', 'network', 'timeout', 'invalid-response'].includes(
      this.kind,
    );
  }
}

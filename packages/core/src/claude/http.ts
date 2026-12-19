// One JSON request to a provider's HTTPS API (ADR 028), with what every call needs: a time
// limit, the user's cancel, another try after a passing failure, and errors that carry no key.
import type { CancelSignal, PlatformFetch } from '../ports';
import { ClaudeError, redactKeys, type ClaudeErrorKind } from './errors';
import type { Provider } from './providers';

const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
const RETRY_DELAYS_MS = [500, 1500];

/** The part of `fetch` this file uses. The platform's `fetch` is cast to it once, here. */
type Fetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface JsonRequest {
  provider: Exclude<Provider, 'anthropic'>;
  /** The key, only to take it out of anything the API says back. */
  apiKey: string;
  fetch?: PlatformFetch;
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  signal?: CancelSignal;
  /** How many times to try again after a rate limit, a 5xx or a dropped connection. */
  maxRetries?: number;
  /** What a failed answer means, from its status and the message of its body. */
  kindOf: (status: number, message: string, body: unknown) => ClaudeErrorKind;
  /** For tests: waits between tries. */
  sleep?: (milliseconds: number) => Promise<void>;
}

type Listening = 'addEventListener' | 'removeEventListener';

const defaultSleep = (milliseconds: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/** The message of an error body: `{ error: { message } }` for both providers. */
function messageOf(body: unknown, fallback: string): string {
  const error = (body as { error?: { message?: unknown } | null } | null)?.error;
  return typeof error?.message === 'string' && error.message !== '' ? error.message : fallback;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/** Sends the request and returns the parsed body. Every failure is a `ClaudeError`. */
export async function requestJson(request: JsonRequest): Promise<unknown> {
  const { provider, apiKey } = request;
  const fetchNow = (request.fetch ?? globalThis.fetch) as unknown as Fetch;
  const sleep = request.sleep ?? defaultSleep;
  const maxRetries = request.maxRetries ?? RETRY_DELAYS_MS.length;
  // On every platform the signal is an `AbortSignal`; the port only promises `aborted`.
  const cancel: (CancelSignal & Partial<Pick<AbortSignal, Listening>>) | undefined = request.signal;
  const cancelled = (): boolean => cancel?.aborted === true;

  for (let attempt = 0; ; attempt += 1) {
    if (cancelled()) throw new ClaudeError('cancelled', { provider });
    const controller = new AbortController();
    // An object, so the compiler knows the timer can change it.
    const time = { out: false };
    const timer = setTimeout(() => {
      time.out = true;
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    const onCancel = () => {
      controller.abort();
    };
    cancel?.addEventListener?.('abort', onCancel);
    let failure: ClaudeError;
    try {
      const response = await fetchNow(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        signal: controller.signal,
      });
      const text = await response.text();
      const body = parse(text);
      if (response.ok) {
        if (body === null) throw new ClaudeError('invalid-response', { provider });
        return body;
      }
      const detail = redactKeys(messageOf(body, text.slice(0, 300)), apiKey);
      const retryAfter = Number(response.headers.get('retry-after'));
      failure = new ClaudeError(request.kindOf(response.status, detail, body), {
        provider,
        status: response.status,
        detail,
        retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
      });
    } catch (error) {
      if (error instanceof ClaudeError) failure = error;
      else if (cancelled()) failure = new ClaudeError('cancelled', { provider });
      else failure = new ClaudeError(time.out ? 'timeout' : 'network', { provider });
    } finally {
      clearTimeout(timer);
      cancel?.removeEventListener?.('abort', onCancel);
    }
    const passing = ['rate-limit', 'unavailable', 'network'].includes(failure.kind);
    if (!passing || attempt >= maxRetries) throw failure;
    await sleep(RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)] ?? 1500);
  }
}

/** What goes at the end of the instructions so the answer is the JSON the app can read. */
export function answerInstructions(schema: Record<string, unknown>): string {
  return [
    'How to answer: reply with one JSON object and nothing else.',
    'It must match this JSON Schema:',
    JSON.stringify(schema),
  ].join('\n');
}

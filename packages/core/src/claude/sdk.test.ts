import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiError, createFakeFetch, streamedMessage } from '../testing/fake-claude';
import { buildDraftRequest } from './draft';
import { ClaudeError } from './errors';
import { createSdkClaudeApi, FALLBACK_BETA } from './sdk';
import { captureFromText } from '../capture/capture';
import { DEFAULT_GENERATION_PROFILE } from '../schema/profile';

// Shaped like a real key so the redaction is exercised. It is not one.
const KEY = 'sk-ant-api03-TESTtestTESTtestTESTtestTESTtest0123456789';

function request(fallbacks = true) {
  const captured = captureFromText({
    text: 'A review log records the rating you gave and the time.',
    capturedAt: '2026-12-18T10:00:00.000Z',
  });
  if (!captured.ok) throw new Error(captured.error);
  const { request: built } = buildDraftRequest({
    capture: captured.capture,
    profile: DEFAULT_GENERATION_PROFILE,
    settings: { cardCount: 1, optionsPerCard: 4 },
  });
  if (!fallbacks) delete built.fallbacks;
  return built;
}

function client(responses: (Response | Error)[]) {
  const fake = createFakeFetch(responses);
  return { ...fake, api: createSdkClaudeApi({ apiKey: KEY, fetch: fake.fetch, maxRetries: 0 }) };
}

async function failure(promise: Promise<unknown>): Promise<ClaudeError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ClaudeError) return error;
    throw error;
  }
  throw new Error('expected a ClaudeError');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createSdkClaudeApi: createMessage', () => {
  it('streams the request to the Messages API with the key in the credential header only', async () => {
    const { api, seen } = client([streamedMessage({ text: '{"cards":[]}' })]);
    const response = await api.createMessage(request());

    expect(seen).toHaveLength(1);
    const call = seen[0];
    expect(call?.url).toBe('https://api.anthropic.com/v1/messages');
    expect(call?.method).toBe('POST');
    // This SDK version sends an API key as a bearer credential.
    expect(call?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(call?.headers['anthropic-beta']).toContain(FALLBACK_BETA);
    expect(call?.body).toMatchObject({
      model: 'claude-sonnet-5-5',
      stream: true,
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema' } },
    });
    expect(JSON.stringify(call?.body)).not.toContain(KEY);
    expect(call?.body).not.toHaveProperty('betas');

    expect(response).toEqual({
      model: 'claude-sonnet-5-5',
      stopReason: 'end_turn',
      refusalCategory: null,
      text: '{"cards":[]}',
      fallbackUsed: false,
      usage: {
        inputTokens: 1200,
        outputTokens: 640,
        cacheCreationInputTokens: 900,
        cacheReadInputTokens: 0,
      },
    });
  });

  it('uses the plain endpoint when no fallback is asked for', async () => {
    const { api, seen } = client([streamedMessage({ text: '{"cards":[]}' })]);
    await api.createMessage(request(false));
    expect(seen[0]?.url).toBe('https://api.anthropic.com/v1/messages');
    expect(seen[0]?.headers['anthropic-beta']).toBeUndefined();
    expect(seen[0]?.body).not.toHaveProperty('fallbacks');
  });

  it('ignores a base URL or token set in the environment of the process', async () => {
    vi.stubEnv('ANTHROPIC_BASE_URL', 'https://proxy.example');
    vi.stubEnv('ANTHROPIC_AUTH_TOKEN', 'token-from-the-environment');
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-ant-api03-from-the-environment-0000');
    const { api, seen } = client([streamedMessage({ text: '{"cards":[]}' })]);
    await api.createMessage(request());
    expect(seen[0]?.url.startsWith('https://api.anthropic.com/')).toBe(true);
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.stringify(seen[0])).not.toContain('from-the-environment');
  });

  it('reports a refusal and the model that answered after a fallback', async () => {
    const refused = client([
      streamedMessage({
        text: '',
        stopReason: 'refusal',
        stopDetails: { type: 'refusal', category: 'cyber', explanation: null },
      }),
    ]);
    expect(await refused.api.createMessage(request())).toMatchObject({
      stopReason: 'refusal',
      refusalCategory: 'cyber',
    });

    const handedOver = client([
      streamedMessage({
        text: '{"cards":[]}',
        model: 'claude-sonnet-5',
        usage: {
          iterations: [
            { type: 'message', model: 'claude-sonnet-5-5', input_tokens: 10, output_tokens: 1 },
            {
              type: 'fallback_message',
              model: 'claude-sonnet-5',
              input_tokens: 10,
              output_tokens: 5,
            },
          ],
        },
      }),
    ]);
    expect(await handedOver.api.createMessage(request())).toMatchObject({
      model: 'claude-sonnet-5',
      fallbackUsed: true,
    });
  });

  it.each([
    [401, 'authentication_error', 'invalid x-api-key', 'invalid-key'],
    [403, 'permission_error', 'not allowed to use this model', 'permission'],
    [400, 'invalid_request_error', 'max_tokens: must be positive', 'bad-request'],
    [400, 'invalid_request_error', 'Your credit balance is too low', 'billing'],
    [413, 'request_too_large', 'request exceeds the maximum size', 'bad-request'],
    [429, 'rate_limit_error', 'rate limit reached', 'rate-limit'],
    [500, 'api_error', 'internal error', 'unavailable'],
    [529, 'overloaded_error', 'overloaded', 'unavailable'],
  ] as const)('maps HTTP %i %s to its own kind', async (status, type, message, kind) => {
    const { api } = client([apiError(status, type, message)]);
    const error = await failure(api.createMessage(request()));
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
    expect(error.requestId).toBe('req_test');
    expect(error.detail).toContain(message);
  });

  it('passes on how long to wait after a rate limit', async () => {
    const { api } = client([
      apiError(429, 'rate_limit_error', 'rate limit reached', { 'retry-after': '42' }),
    ]);
    expect(await failure(api.createMessage(request()))).toMatchObject({
      kind: 'rate-limit',
      retryAfterSeconds: 42,
      retryable: true,
    });
  });

  it('keeps the key out of every error, even when the API echoes it', async () => {
    const { api } = client([apiError(401, 'authentication_error', `invalid x-api-key: ${KEY}`)]);
    const error = await failure(api.createMessage(request()));
    const everything = JSON.stringify([Object.entries(error), error.message, error.stack]);
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain('sk-ant-');
    expect(error.detail).toContain('[redacted key]');
  });

  it('reports a connection that fails as a network error', async () => {
    const { api } = client([new TypeError(`fetch failed for key ${KEY}`)]);
    const error = await failure(api.createMessage(request()));
    expect(error.kind).toBe('network');
    expect(error.detail).toBeNull();
  });

  it('reports a cancelled request as cancelled', async () => {
    const controller = new AbortController();
    const fetch = (_input: unknown, init?: RequestInit): Promise<Response> =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'));
        });
        controller.abort();
      });
    const api = createSdkClaudeApi({ apiKey: KEY, fetch, maxRetries: 0 });
    const error = await failure(api.createMessage(request(), { signal: controller.signal }));
    expect(error.kind).toBe('cancelled');
  });

  it('tries again after a failure the API marks as temporary, when retries are on', async () => {
    const fake = createFakeFetch([
      apiError(529, 'overloaded_error', 'overloaded', { 'retry-after-ms': '1' }),
      streamedMessage({ text: '{"cards":[]}' }),
    ]);
    const api = createSdkClaudeApi({ apiKey: KEY, fetch: fake.fetch, maxRetries: 1 });
    expect((await api.createMessage(request())).text).toBe('{"cards":[]}');
    expect(fake.seen).toHaveLength(2);
  });
});

describe('createSdkClaudeApi: checkKey', () => {
  const models = () =>
    new Response(JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

  it('asks for the model list, which needs a valid key and costs no tokens', async () => {
    const { api, seen } = client([models()]);
    await expect(api.checkKey()).resolves.toBeUndefined();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe('GET');
    expect(seen[0]?.url).toBe('https://api.anthropic.com/v1/models?limit=1');
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it('trims white space pasted around the key', async () => {
    const fake = createFakeFetch([models()]);
    await createSdkClaudeApi({ apiKey: `  ${KEY}\n`, fetch: fake.fetch }).checkKey();
    expect(fake.seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it('reports a refused key and an unreachable API differently', async () => {
    const refused = client([apiError(401, 'authentication_error', 'invalid x-api-key')]);
    expect((await failure(refused.api.checkKey())).kind).toBe('invalid-key');
    const offline = client([new TypeError('fetch failed')]);
    expect((await failure(offline.api.checkKey())).kind).toBe('network');
  });
});

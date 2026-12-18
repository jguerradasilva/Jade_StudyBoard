// Stand-ins for the Claude API in tests: an API that replays answers, and an HTTP `fetch` that
// answers like the real service, so the SDK adapter can be tested offline.
import type { ClaudeApi, MessageRequest, MessageResponse } from '../claude/api';
import type { CancelSignal } from '../ports';

export function makeResponse(overrides: Partial<MessageResponse> = {}): MessageResponse {
  return {
    model: 'claude-sonnet-5-5',
    stopReason: 'end_turn',
    refusalCategory: null,
    text: '{"cards":[]}',
    fallbackUsed: false,
    usage: {
      inputTokens: 1200,
      outputTokens: 800,
      cacheCreationInputTokens: 0,
      cacheReadInputTokens: 0,
    },
    ...overrides,
  };
}

/** An API that gives the queued answers in order and remembers the requests it got. */
export function createFakeClaudeApi(answers: (MessageResponse | Error)[] = []) {
  const requests: MessageRequest[] = [];
  const signals: (CancelSignal | undefined)[] = [];
  let keyChecks = 0;
  const api: ClaudeApi = {
    createMessage(request, options) {
      requests.push(request);
      signals.push(options?.signal);
      const next = answers.shift();
      if (!next) return Promise.reject(new Error('no answer queued'));
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
    },
    checkKey() {
      keyChecks += 1;
      const next = answers.shift();
      return next instanceof Error ? Promise.reject(next) : Promise.resolve();
    },
  };
  return { api, requests, signals, keyChecks: () => keyChecks };
}

export interface SeenRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A `fetch` that records what it is asked and answers with the given responses, in order. */
export function createFakeFetch(responses: (Response | Error)[]) {
  const seen: SeenRequest[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, name) => {
      headers[name] = value;
    });
    seen.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null,
    });
    const next = responses.shift();
    if (!next) return Promise.reject(new TypeError('fetch failed'));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  };
  return { fetch, seen };
}

/** The server-sent events of a streamed message, as the Messages API sends them. */
export function streamedMessage(input: {
  text: string;
  model?: string;
  stopReason?: string;
  stopDetails?: Record<string, unknown> | null;
  usage?: Record<string, unknown>;
}): Response {
  const model = input.model ?? 'claude-sonnet-5-5';
  const events: [string, Record<string, unknown>][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model,
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: {
            input_tokens: 1200,
            output_tokens: 1,
            cache_creation_input_tokens: 900,
            cache_read_input_tokens: 0,
          },
        },
      },
    ],
    [
      'content_block_start',
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    ],
  ];
  const half = Math.ceil(input.text.length / 2);
  for (const part of [input.text.slice(0, half), input.text.slice(half)]) {
    events.push([
      'content_block_delta',
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: part } },
    ]);
  }
  events.push(
    ['content_block_stop', { type: 'content_block_stop', index: 0 }],
    [
      'message_delta',
      {
        type: 'message_delta',
        delta: {
          stop_reason: input.stopReason ?? 'end_turn',
          stop_sequence: null,
          ...(input.stopDetails === undefined ? {} : { stop_details: input.stopDetails }),
        },
        usage: { output_tokens: 640, ...input.usage },
      },
    ],
    ['message_stop', { type: 'message_stop' }],
  );
  const body = events
    .map(([name, data]) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)
    .join('');
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'request-id': 'req_test' },
  });
}

export function apiError(status: number, type: string, message: string, headers = {}): Response {
  return new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
    status,
    headers: { 'content-type': 'application/json', 'request-id': 'req_test', ...headers },
  });
}

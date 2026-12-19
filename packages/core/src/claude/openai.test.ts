import { describe, expect, it } from 'vitest';

import { createFakeFetch } from '../testing/fake-claude';
import type { MessageRequest } from './api';
import { ClaudeError } from './errors';
import { createGeminiApi, toGeminiBody } from './gemini';
import { createOpenAiApi, toOpenAiBody } from './openai';
import { createProviderApi } from './provider-api';

const KEY = `sk-proj-${'aB3'.repeat(16)}`;
const GOOGLE_KEY = `AIza${'Sy9_'.repeat(9)}`;
const SCHEMA = {
  type: 'object',
  properties: { cards: { type: 'array' } },
  required: ['cards'],
};

const request: MessageRequest = {
  model: 'gpt-5.2',
  max_tokens: 16000,
  system: [
    { type: 'text', text: 'You write flashcards.' },
    { type: 'text', text: 'Profile.' },
  ],
  messages: [
    {
      role: 'user',
      content: [
        { type: 'text', text: 'The page.' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
      ],
    },
  ],
  output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
  fallbacks: 'default',
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const noSleep = () => Promise.resolve();

async function failure(run: Promise<unknown>): Promise<ClaudeError> {
  try {
    await run;
  } catch (error) {
    if (error instanceof ClaudeError) return error;
    throw error;
  }
  throw new Error('expected a failure');
}

describe('OpenAI adapter', () => {
  it('sends system, text and images as a chat completion that asks for JSON', () => {
    const body = toOpenAiBody(request) as {
      model: string;
      messages: { role: string; content: unknown }[];
      response_format: unknown;
    };
    expect(body.model).toBe('gpt-5.2');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0]?.role).toBe('system');
    const system = String(body.messages[0]?.content);
    expect(system).toContain('You write flashcards.');
    expect(system).toContain('Profile.');
    expect(system).toContain('JSON');
    expect(system).toContain(JSON.stringify(SCHEMA));
    expect(body.messages[1]?.content).toEqual([
      { type: 'text', text: 'The page.' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
    // Nothing of the Messages API leaks into the body.
    expect(JSON.stringify(body)).not.toContain('fallbacks');
    expect(JSON.stringify(body)).not.toContain('max_tokens');
  });

  it('reads the answer, the model and the usage', async () => {
    const { fetch, seen } = createFakeFetch([
      json({
        model: 'gpt-5.2-2026-01-15',
        choices: [{ finish_reason: 'stop', message: { content: '```json\n{"cards":[]}\n```' } }],
        usage: {
          prompt_tokens: 1000,
          completion_tokens: 300,
          prompt_tokens_details: { cached_tokens: 400 },
        },
      }),
    ]);
    const api = createOpenAiApi({ apiKey: ` ${KEY}\n`, fetch });
    const response = await api.createMessage(request);
    expect(response).toEqual({
      model: 'gpt-5.2-2026-01-15',
      stopReason: 'end_turn',
      refusalCategory: null,
      fallbackUsed: false,
      text: '{"cards":[]}',
      usage: {
        inputTokens: 600,
        outputTokens: 300,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 400,
      },
    });
    expect(seen[0]?.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.headers.authorization).toBe(`Bearer ${KEY}`);
    // The key is in the credential header only.
    expect(JSON.stringify(seen[0]?.body)).not.toContain(KEY);
    expect(seen[0]?.url).not.toContain(KEY);
  });

  it('tells a refusal, a cut answer and an unreadable answer apart', async () => {
    const answers = [
      json({ choices: [{ finish_reason: 'content_filter', message: { content: '' } }] }),
      json({ choices: [{ finish_reason: 'length', message: { content: '{"cards":[' } }] }),
      json({ choices: [{ finish_reason: 'stop', message: { refusal: 'I cannot help.' } }] }),
      json({ choices: [{ finish_reason: 'stop', message: { content: 'Sure! Here you go.' } }] }),
    ];
    const api = createOpenAiApi({ apiKey: KEY, fetch: createFakeFetch(answers).fetch });
    expect((await api.createMessage(request)).stopReason).toBe('refusal');
    expect((await api.createMessage(request)).stopReason).toBe('max_tokens');
    expect((await failure(api.createMessage(request))).kind).toBe('refusal');
    expect((await failure(api.createMessage(request))).kind).toBe('invalid-response');
  });

  it('names the failure and never repeats the key', async () => {
    const error = (status: number, code: string, message: string) =>
      json({ error: { message, type: code, code } }, status);
    const { fetch } = createFakeFetch([
      error(401, 'invalid_api_key', `Incorrect API key provided: ${KEY}.`),
      error(429, 'insufficient_quota', 'You exceeded your current quota.'),
      error(404, 'model_not_found', 'The model does not exist.'),
      error(400, 'invalid_request_error', 'Bad body.'),
    ]);
    const api = createOpenAiApi({ apiKey: KEY, fetch, maxRetries: 0 });
    const invalid = await failure(api.createMessage(request));
    expect(invalid.kind).toBe('invalid-key');
    expect(invalid.provider).toBe('openai');
    expect(invalid.message).toContain('OpenAI');
    expect(`${invalid.message} ${invalid.detail ?? ''}`).not.toContain(KEY);
    expect((await failure(api.createMessage(request))).kind).toBe('billing');
    expect((await failure(api.createMessage(request))).kind).toBe('permission');
    expect((await failure(api.createMessage(request))).kind).toBe('bad-request');
  });

  it('tries again after a rate limit and a dropped connection, then gives up', async () => {
    const good = { choices: [{ finish_reason: 'stop', message: { content: '{"cards":[]}' } }] };
    const first = createFakeFetch([
      json({ error: { message: 'Slow down.' } }, 429),
      new TypeError('fetch failed'),
      json(good),
    ]);
    const api = createOpenAiApi({ apiKey: KEY, fetch: first.fetch, sleep: noSleep });
    expect((await api.createMessage(request)).text).toBe('{"cards":[]}');
    expect(first.seen).toHaveLength(3);

    const down = createFakeFetch([
      json({ error: { message: 'Down.' } }, 503),
      json({ error: { message: 'Down.' } }, 503),
      json({ error: { message: 'Down.' } }, 503),
    ]);
    const failing = createOpenAiApi({ apiKey: KEY, fetch: down.fetch, sleep: noSleep });
    expect((await failure(failing.createMessage(request))).kind).toBe('unavailable');
    expect(down.seen).toHaveLength(3);
  });

  it('stops when the user cancels', async () => {
    const controller = new AbortController();
    controller.abort();
    const { fetch, seen } = createFakeFetch([]);
    const api = createOpenAiApi({ apiKey: KEY, fetch });
    const error = await failure(api.createMessage(request, { signal: controller.signal }));
    expect(error.kind).toBe('cancelled');
    expect(seen).toHaveLength(0);
  });

  it('checks a key by listing the models that can draft', async () => {
    const list = { data: [{ id: 'gpt-5.2' }, { id: 'whisper-1' }, { id: 'gpt-5.2-mini' }] };
    const { fetch, seen } = createFakeFetch([json(list), json(list), json({ error: {} }, 401)]);
    const api = createProviderApi('openai', { apiKey: KEY, fetch });
    expect(await api.listModels()).toEqual(['gpt-5.2', 'gpt-5.2-mini']);
    await expect(api.checkKey()).resolves.toBeUndefined();
    expect((await failure(api.checkKey())).kind).toBe('invalid-key');
    expect(seen[0]).toMatchObject({ url: 'https://api.openai.com/v1/models', method: 'GET' });
  });
});

describe('Gemini adapter', () => {
  const geminiRequest = { ...request, model: 'gemini-2.5-pro' };

  it('sends the instructions, text and images in the shape of generateContent', () => {
    const body = toGeminiBody(geminiRequest) as {
      systemInstruction: { parts: { text: string }[] };
      contents: { role: string; parts: unknown[] }[];
      generationConfig: unknown;
    };
    expect(body.systemInstruction.parts[0]?.text).toContain('You write flashcards.');
    expect(body.systemInstruction.parts[0]?.text).toContain(JSON.stringify(SCHEMA));
    expect(body.contents).toEqual([
      {
        role: 'user',
        parts: [{ text: 'The page.' }, { inlineData: { mimeType: 'image/png', data: 'AAAA' } }],
      },
    ]);
    expect(body.generationConfig).toEqual({ responseMimeType: 'application/json' });
  });

  it('reads the answer without the thinking parts, with the key in a header only', async () => {
    const { fetch, seen } = createFakeFetch([
      json({
        modelVersion: 'gemini-2.5-pro-001',
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [{ text: 'Thinking about it…', thought: true }, { text: '{"cards":[]}' }],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 900,
          candidatesTokenCount: 200,
          thoughtsTokenCount: 50,
          cachedContentTokenCount: 100,
        },
      }),
    ]);
    const api = createGeminiApi({ apiKey: GOOGLE_KEY, fetch });
    expect(await api.createMessage(geminiRequest)).toEqual({
      model: 'gemini-2.5-pro-001',
      stopReason: 'end_turn',
      refusalCategory: null,
      fallbackUsed: false,
      text: '{"cards":[]}',
      usage: {
        inputTokens: 800,
        outputTokens: 250,
        cacheCreationInputTokens: 0,
        cacheReadInputTokens: 100,
      },
    });
    expect(seen[0]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent',
    );
    expect(seen[0]?.headers['x-goog-api-key']).toBe(GOOGLE_KEY);
    expect(seen[0]?.url).not.toContain(GOOGLE_KEY);
    expect(JSON.stringify(seen[0]?.body)).not.toContain(GOOGLE_KEY);
  });

  it('tells a blocked prompt, a blocked answer and a cut answer apart', async () => {
    const { fetch } = createFakeFetch([
      json({ promptFeedback: { blockReason: 'SAFETY' } }),
      json({ candidates: [{ finishReason: 'RECITATION' }] }),
      json({
        candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"ca' }] } }],
      }),
      json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Hello' }] } }] }),
    ]);
    const api = createGeminiApi({ apiKey: GOOGLE_KEY, fetch });
    expect((await api.createMessage(geminiRequest)).stopReason).toBe('refusal');
    expect((await api.createMessage(geminiRequest)).stopReason).toBe('refusal');
    expect((await api.createMessage(geminiRequest)).stopReason).toBe('max_tokens');
    expect((await failure(api.createMessage(geminiRequest))).kind).toBe('invalid-response');
  });

  it('knows an unknown key from its 400, and never sends a model id that is not one', async () => {
    const { fetch, seen } = createFakeFetch([
      json(
        {
          error: {
            code: 400,
            status: 'INVALID_ARGUMENT',
            message: 'API key not valid. Please pass a valid API key.',
          },
        },
        400,
      ),
      json({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Too many.' } }, 429),
    ]);
    const api = createGeminiApi({ apiKey: GOOGLE_KEY, fetch, maxRetries: 0 });
    const invalid = await failure(api.createMessage(geminiRequest));
    expect(invalid.kind).toBe('invalid-key');
    expect(invalid.message).toContain('Google');
    expect((await failure(api.createMessage(geminiRequest))).kind).toBe('rate-limit');
    const bad = await failure(api.createMessage({ ...geminiRequest, model: '../other?x=1' }));
    expect(bad.kind).toBe('bad-request');
    expect(seen).toHaveLength(2);
  });

  it('lists the models that can generate content', async () => {
    const { fetch, seen } = createFakeFetch([
      json({
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/veo-3', supportedGenerationMethods: ['generateContent'] },
        ],
      }),
    ]);
    const api = createProviderApi('gemini', { apiKey: GOOGLE_KEY, fetch });
    expect(await api.listModels()).toEqual(['gemini-2.5-pro', 'gemini-2.5-flash']);
    expect(seen[0]?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    );
    expect(seen[0]?.headers['x-goog-api-key']).toBe(GOOGLE_KEY);
  });
});

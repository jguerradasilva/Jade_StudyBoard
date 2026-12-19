// The Gemini API (ADR 028), by plain HTTPS: one `generateContent` request per answer. The key
// goes in a header, never in the URL, and stays in this closure.
import type { PlatformFetch } from '../ports';
import type { CallOptions, MessageRequest, MessageResponse } from './api';
import { readChatAnswer } from './chat';
import { ClaudeError, type ClaudeErrorKind } from './errors';
import { answerInstructions, requestJson } from './http';
import { draftingModels, MODEL_ID_PATTERN, type ProviderApi } from './providers';

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

function kindOf(status: number, message: string, body: unknown): ClaudeErrorKind {
  const state = String((body as { error?: { status?: unknown } | null } | null)?.error?.status);
  // An unknown key is answered with 400, not 401.
  if (/api key not valid|api_key_invalid|api key expired/i.test(message)) return 'invalid-key';
  if (status === 401 || state === 'UNAUTHENTICATED') return 'invalid-key';
  if (status === 403 || status === 404) return 'permission';
  if (status === 429)
    return /billing|plan|quota exceeded for metric.*free/i.test(message) ? 'billing' : 'rate-limit';
  if (status === 408 || state === 'DEADLINE_EXCEEDED') return 'timeout';
  if (status >= 500) return 'unavailable';
  return 'bad-request';
}

/** The request in the shape of `generateContent`. The answer is asked for as JSON. */
export function toGeminiBody(request: MessageRequest): Record<string, unknown> {
  const schema = request.output_config.format.schema;
  const system = [...request.system.map((block) => block.text.trim()), answerInstructions(schema)];
  return {
    systemInstruction: { parts: [{ text: system.join('\n\n') }] },
    contents: [
      {
        role: 'user',
        parts: request.messages[0].content.map((block) =>
          block.type === 'text'
            ? { text: block.text }
            : { inlineData: { mimeType: block.source.media_type, data: block.source.data } },
        ),
      },
    ],
    // No token limit is sent: the limit of these models counts their thinking too, and the
    // model's own maximum is the safe one.
    generationConfig: { responseMimeType: 'application/json' },
  };
}

interface Generated {
  modelVersion?: unknown;
  promptFeedback?: { blockReason?: unknown } | null;
  candidates?: {
    finishReason?: unknown;
    content?: { parts?: { text?: unknown; thought?: unknown }[] | null } | null;
  }[];
  usageMetadata?: {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    thoughtsTokenCount?: unknown;
    cachedContentTokenCount?: unknown;
  } | null;
}

const count = (value: unknown): number => (typeof value === 'number' ? value : 0);
const DECLINED = ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'LANGUAGE'];

export function createGeminiApi(config: {
  apiKey: string;
  fetch?: PlatformFetch;
  maxRetries?: number;
  sleep?: (milliseconds: number) => Promise<void>;
}): ProviderApi {
  const apiKey = config.apiKey.trim();
  const send = (
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    options: CallOptions,
    maxRetries = config.maxRetries,
  ) =>
    requestJson({
      provider: 'gemini',
      apiKey,
      fetch: config.fetch,
      method,
      url: `${BASE_URL}${path}`,
      headers: {
        'x-goog-api-key': apiKey,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body,
      signal: options.signal,
      maxRetries,
      sleep: config.sleep,
      kindOf,
    });

  const listModels = async (options: CallOptions = {}): Promise<string[]> => {
    const body = (await send('GET', '/models?pageSize=1000', undefined, options, 0)) as {
      models?: { name?: unknown; supportedGenerationMethods?: unknown }[];
    };
    const ids = (body.models ?? [])
      .filter(
        (model) =>
          Array.isArray(model.supportedGenerationMethods) &&
          model.supportedGenerationMethods.includes('generateContent'),
      )
      .map((model) => (typeof model.name === 'string' ? model.name.replace(/^models\//, '') : ''));
    return draftingModels('gemini', ids);
  };

  return {
    async createMessage(request, options = {}): Promise<MessageResponse> {
      // The model id becomes part of the URL.
      if (!MODEL_ID_PATTERN.test(request.model)) {
        throw new ClaudeError('bad-request', { provider: 'gemini' });
      }
      const generated = (await send(
        'POST',
        `/models/${request.model}:generateContent`,
        toGeminiBody(request),
        options,
      )) as Generated;
      const candidate = generated.candidates?.[0];
      const finish = typeof candidate?.finishReason === 'string' ? candidate.finishReason : '';
      const usage = generated.usageMetadata;
      const cached = count(usage?.cachedContentTokenCount);
      const answer = (candidate?.content?.parts ?? [])
        .map((part) => (part.thought === true || typeof part.text !== 'string' ? '' : part.text))
        .join('');
      const base = {
        model: typeof generated.modelVersion === 'string' ? generated.modelVersion : request.model,
        refusalCategory: null,
        fallbackUsed: false,
        usage: {
          inputTokens: Math.max(0, count(usage?.promptTokenCount) - cached),
          outputTokens: count(usage?.candidatesTokenCount) + count(usage?.thoughtsTokenCount),
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: cached,
        },
      };
      const blocked = generated.promptFeedback?.blockReason;
      if ((typeof blocked === 'string' && blocked !== '') || DECLINED.includes(finish)) {
        return { ...base, stopReason: 'refusal', text: '' };
      }
      if (finish === 'MAX_TOKENS') return { ...base, stopReason: 'max_tokens', text: answer };
      const text = readChatAnswer(answer, request.output_config.format.schema);
      if (text === null) throw new ClaudeError('invalid-response', { provider: 'gemini' });
      return { ...base, stopReason: 'end_turn', text };
    },
    // Listing models needs a valid key and costs no tokens.
    checkKey: async (options = {}) => {
      await listModels(options);
    },
    listModels,
  };
}

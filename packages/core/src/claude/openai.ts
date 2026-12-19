// The OpenAI API (ADR 028), by plain HTTPS: one request per answer, to the Chat Completions
// endpoint. The key goes in the credential header only and stays in this closure.
import type { PlatformFetch } from '../ports';
import type { CallOptions, MessageRequest, MessageResponse } from './api';
import { readChatAnswer } from './chat';
import { ClaudeError, type ClaudeErrorKind } from './errors';
import { answerInstructions, requestJson } from './http';
import { draftingModels, type ProviderApi } from './providers';

const BASE_URL = 'https://api.openai.com/v1';

const word = (value: unknown): string => (typeof value === 'string' ? value : '');

function kindOf(status: number, message: string, body: unknown): ClaudeErrorKind {
  const code = (body as { error?: { code?: unknown; type?: unknown } | null } | null)?.error;
  const tag = `${word(code?.code)} ${word(code?.type)}`;
  if (/insufficient_quota|billing/i.test(tag) || /exceeded your current quota/i.test(message)) {
    return 'billing';
  }
  if (status === 401) return 'invalid-key';
  if (status === 403 || /model_not_found/.test(tag) || status === 404) return 'permission';
  if (status === 408) return 'timeout';
  if (status === 429) return 'rate-limit';
  if (status >= 500) return 'unavailable';
  return 'bad-request';
}

/** The request in the shape of Chat Completions. The answer is asked for as a JSON object. */
export function toOpenAiBody(request: MessageRequest): Record<string, unknown> {
  const schema = request.output_config.format.schema;
  const system = [...request.system.map((block) => block.text.trim()), answerInstructions(schema)];
  return {
    model: request.model,
    messages: [
      { role: 'system', content: system.join('\n\n') },
      {
        role: 'user',
        content: request.messages[0].content.map((block) =>
          block.type === 'text'
            ? { type: 'text', text: block.text }
            : {
                type: 'image_url',
                image_url: {
                  url: `data:${block.source.media_type};base64,${block.source.data}`,
                },
              },
        ),
      },
    ],
    // No token limit is sent: the limits of these models count their reasoning too, and the
    // model's own maximum is the safe one.
    response_format: { type: 'json_object' },
  };
}

interface Completion {
  model?: unknown;
  choices?: {
    finish_reason?: unknown;
    message?: { content?: unknown; refusal?: unknown } | null;
  }[];
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    prompt_tokens_details?: { cached_tokens?: unknown } | null;
  } | null;
}

const count = (value: unknown): number => (typeof value === 'number' ? value : 0);

export function createOpenAiApi(config: {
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
      provider: 'openai',
      apiKey,
      fetch: config.fetch,
      method,
      url: `${BASE_URL}${path}`,
      headers: {
        authorization: `Bearer ${apiKey}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body,
      signal: options.signal,
      maxRetries,
      sleep: config.sleep,
      kindOf,
    });

  const listModels = async (options: CallOptions = {}): Promise<string[]> => {
    const body = (await send('GET', '/models', undefined, options, 0)) as {
      data?: { id?: unknown }[];
    };
    const ids = (body.data ?? []).map((model) => model.id).filter((id) => typeof id === 'string');
    return draftingModels('openai', ids);
  };

  return {
    async createMessage(request, options = {}): Promise<MessageResponse> {
      const completion = (await send(
        'POST',
        '/chat/completions',
        toOpenAiBody(request),
        options,
      )) as Completion;
      const choice = completion.choices?.[0];
      const refusal = choice?.message?.refusal;
      if (typeof refusal === 'string' && refusal !== '') {
        throw new ClaudeError('refusal', { provider: 'openai' });
      }
      const finish = choice?.finish_reason;
      const usage = completion.usage;
      const cached = count(usage?.prompt_tokens_details?.cached_tokens);
      const answer = typeof choice?.message?.content === 'string' ? choice.message.content : '';
      const base = {
        model: typeof completion.model === 'string' ? completion.model : request.model,
        refusalCategory: null,
        fallbackUsed: false,
        usage: {
          inputTokens: Math.max(0, count(usage?.prompt_tokens) - cached),
          outputTokens: count(usage?.completion_tokens),
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: cached,
        },
      };
      if (finish === 'content_filter') return { ...base, stopReason: 'refusal', text: '' };
      if (finish === 'length') return { ...base, stopReason: 'max_tokens', text: answer };
      const text = readChatAnswer(answer, request.output_config.format.schema);
      if (text === null) throw new ClaudeError('invalid-response', { provider: 'openai' });
      return { ...base, stopReason: 'end_turn', text };
    },
    // Listing models needs a valid key and costs no tokens.
    checkKey: async (options = {}) => {
      await listModels(options);
    },
    listModels,
  };
}

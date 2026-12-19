// Drafting through the Claude chat instead of the API (ADR 022): the request is turned into one
// text the user pastes into a chat with Claude, and the user pastes the answer back. A
// `ClaudeApi` built on this goes where the SDK client goes, so drafting, regenerating, the quality
// check and the tutor keep every check they have with the API. Nothing here reaches the network.
import type { CallOptions, ClaudeApi, MessageRequest, MessageResponse } from './api';
import { ClaudeError } from './errors';
import { CHAT_MODELS } from './providers';

/** What the user copies into the chat. */
export interface ChatPrompt {
  text: string;
  /** Images of the request that the text leaves out. The chat mode sends text only. */
  leftOutImages: number;
  /** The JSON Schema the answer must match, for `readChatAnswer`. Not part of the text. */
  answerSchema: Record<string, unknown>;
}

/**
 * Shows a prompt to the user and resolves with the answer they paste back, already read with
 * `readChatAnswer`. Rejects with a `ClaudeError` of kind `cancelled` when the user gives up or the
 * signal aborts.
 */
export type ChatRelay = (prompt: ChatPrompt, options: CallOptions) => Promise<string>;

/** The model name recorded for an answer that came through the Claude chat. */
export const CHAT_MODEL = CHAT_MODELS.anthropic;

const SEPARATOR = '\n\n---\n\n';

/** The request as one text: the instructions, the content, then how to answer. */
export function renderChatPrompt(request: MessageRequest): ChatPrompt {
  let leftOutImages = 0;
  const instructions = request.system.map((block) => block.text.trim()).join('\n\n');
  const content = request.messages[0].content
    .map((block) => {
      if (block.type === 'text') return block.text.trim();
      leftOutImages += 1;
      return '[An image was here. It is not part of this message.]';
    })
    .join('\n\n');
  const answerSchema = request.output_config.format.schema;
  const schema = JSON.stringify(answerSchema);
  const answer = [
    'How to answer: reply with one JSON object and nothing else, in a single ```json code block.',
    'It must match this JSON Schema:',
    schema,
  ].join('\n');
  return { text: [instructions, content, answer].join(SEPARATOR), leftOutImages, answerSchema };
}

const FENCED = /```(?:json)?\s*\n([\s\S]*?)\n?```/i;

/**
 * The JSON object in an answer pasted from the chat, as compact JSON text, or null when there is
 * none. The answer may be wrapped in a code block or have words around it. With a schema, its
 * required top-level fields must be there, so a wrong paste is caught while the user can still
 * paste again.
 */
export function readChatAnswer(text: string, schema?: Record<string, unknown>): string | null {
  const fenced = FENCED.exec(text)?.[1];
  const candidates = fenced === undefined ? [text] : [fenced, text];
  for (const candidate of candidates) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start === -1 || end <= start) continue;
    let value: unknown;
    try {
      value = JSON.parse(candidate.slice(start, end + 1));
    } catch {
      continue;
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
    const required = Array.isArray(schema?.required) ? schema.required : [];
    if (required.some((field) => typeof field === 'string' && !Object.hasOwn(value, field))) {
      continue;
    }
    return JSON.stringify(value);
  }
  return null;
}

/**
 * A client that asks the user to carry each request to a chat and the answer back. `model` is
 * the name recorded for the answer: the chat of the provider chosen on this device (ADR 028).
 */
export function createChatClaudeApi(relay: ChatRelay, model: string = CHAT_MODEL): ClaudeApi {
  return {
    async createMessage(request, options = {}): Promise<MessageResponse> {
      if (options.signal?.aborted) throw new ClaudeError('cancelled');
      const answer = await relay(renderChatPrompt(request), options);
      const text = readChatAnswer(answer, request.output_config.format.schema);
      if (text === null) throw new ClaudeError('invalid-response');
      return {
        model,
        stopReason: 'end_turn',
        refusalCategory: null,
        text,
        fallbackUsed: false,
        usage: {
          inputTokens: 0,
          outputTokens: 0,
          cacheCreationInputTokens: 0,
          cacheReadInputTokens: 0,
        },
      };
    },
    // No key is used: there is nothing to check.
    checkKey: () => Promise.resolve(),
  };
}

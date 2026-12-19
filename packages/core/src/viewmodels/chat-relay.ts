// The prompt waiting for the user in the chat mode (ADR 022), without any screen: the drafter asks
// through `relay`, a screen shows `getState().pending`, and the user's paste comes back through
// `answer` or is given up with `cancel`. One prompt at a time, like the drafter's requests.
import type { ChatPrompt, ChatRelay } from '../claude/chat';
import { readChatAnswer } from '../claude/chat';
import { ClaudeError } from '../claude/errors';
import { PROVIDER_NAMES } from '../claude/providers';
import { createStore, type ReadableStore } from './store';
import { coreMessages } from '../i18n/index';

export interface PendingChatPrompt {
  /** Changes with every prompt, so a screen can tell a new prompt from the one it showed. */
  id: number;
  text: string;
  leftOutImages: number;
}

export interface ChatRelayState {
  pending: PendingChatPrompt | null;
}

export type ChatAnswerResult = { ok: true } | { ok: false; message: string };

export interface ChatRelayQueue extends ReadableStore<ChatRelayState> {
  /** For the drafter: shows a prompt and waits for the answer. */
  relay: ChatRelay;
  /** The user pasted an answer. Refused, with the prompt kept, when it is not the asked JSON. */
  answer: (text: string) => ChatAnswerResult;
  /** The user gave up: the request ends as cancelled. */
  cancel: () => void;
}

/**
 * What the user is told when the pasted text is not the asked JSON, in the active language.
 * `assistant` is the chat the prompt went to.
 */
export function chatAnswerUnreadable(
  assistant: string = PROVIDER_NAMES.anthropic.assistant,
): string {
  return coreMessages().drafting.chatUnreadable(assistant);
}

/** `assistant`: the name of the chat the user carries prompts to now (ADR 028). */
export function createChatRelayQueue(options: { assistant?: () => string } = {}): ChatRelayQueue {
  const store = createStore<ChatRelayState>({ pending: null });
  let nextId = 1;
  let waiting: {
    prompt: ChatPrompt;
    resolve: (answer: string) => void;
    reject: (error: ClaudeError) => void;
  } | null = null;

  const finish = () => {
    waiting = null;
    store.set({ pending: null });
  };

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    relay: (prompt, options) => {
      if (options.signal?.aborted) return Promise.reject(new ClaudeError('cancelled'));
      // A prompt still waiting is given up: only one request runs at a time.
      waiting?.reject(new ClaudeError('cancelled'));
      return new Promise<string>((resolve, reject) => {
        waiting = { prompt, resolve, reject };
        store.set({
          pending: { id: nextId++, text: prompt.text, leftOutImages: prompt.leftOutImages },
        });
      });
    },
    answer: (text) => {
      if (!waiting) return { ok: false, message: coreMessages().drafting.noPromptWaiting };
      if (readChatAnswer(text, waiting.prompt.answerSchema) === null) {
        return { ok: false, message: chatAnswerUnreadable(options.assistant?.()) };
      }
      const { resolve } = waiting;
      finish();
      resolve(text);
      return { ok: true };
    },
    cancel: () => {
      if (!waiting) return;
      const { reject } = waiting;
      finish();
      reject(new ClaudeError('cancelled'));
    },
  };
}

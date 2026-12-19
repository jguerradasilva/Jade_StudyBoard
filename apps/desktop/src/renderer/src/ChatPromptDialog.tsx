// The chat mode (ADR 022): while a request waits for the Claude chat, this window gives the user
// the prompt to copy and takes Claude's answer back. The request itself runs in the main process;
// this window only carries text across.
import { useEffect, useId, useRef, useState } from 'react';

import { PROVIDER_NAMES } from '@jade/core';

import { CHAT_LINKS, type IpcEvents } from '../../shared/ipc';
import { call, messageOf } from './api';
import { CheckIcon, WarningIcon } from './icons';
import { t } from './i18n';

type Pending = NonNullable<IpcEvents['chat:prompt']>;

/** The prompt that waits for the chat, or null. Kept up to date by the main process. */
export function useChatPrompt(): Pending | null {
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    let heard = false;
    const stop = window.jade.on('chat:prompt', (next) => {
      heard = true;
      setPending(next);
    });
    // A window opened while a prompt already waits (macOS reopens it from the Dock) asks for it.
    void call('chat:pending', null).then(
      (current) => {
        if (!heard) setPending(current);
      },
      () => undefined,
    );
    return stop;
  }, []);
  return pending;
}

/**
 * Give it the id of the prompt as `key`, so each prompt starts with an empty answer.
 * `onOpenHere` moves the prompt to the study browser, next to the assistant pane (ADR 024).
 */
export function ChatPromptDialog({
  pending,
  onOpenHere,
}: {
  pending: Pending;
  /** Null on a screen that would not survive the move, and so would lose the answer. */
  onOpenHere: (() => void) | null;
}) {
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const titleId = useId();
  const answerId = useId();
  const copyButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    copyButton.current?.focus();
  }, []);

  const m = t().chat;
  // The chat of the provider chosen in Settings (ADR 028).
  const { assistant } = PROVIDER_NAMES[pending.provider];

  const copy = async () => {
    try {
      await call('clipboard:write', { text: pending.text });
      setCopied(true);
    } catch (caught) {
      setProblem(messageOf(caught));
    }
  };

  const submit = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const result = await call('chat:answer', { text: answer });
      if (!result.ok) setProblem(result.message);
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    void call('drafts:cancel', null).catch(() => undefined);
  };

  return (
    <div className="dialog-backdrop">
      <div
        className="dialog chat-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') cancel();
        }}
      >
        <h2 id={titleId}>{m.title(assistant)}</h2>
        <ol className="chat-steps">
          <li>
            <span>{m.copyStep}</span>
            <button
              ref={copyButton}
              type="button"
              className="button primary"
              onClick={() => void copy()}
            >
              {copied ? m.copied : m.copyPrompt}
            </button>
            {copied && <CheckIcon />}
          </li>
          <li>
            <span>{m.pasteStep(assistant)}</span>
            {onOpenHere && (
              <button type="button" className="button" onClick={onOpenHere}>
                {m.openHere}
              </button>
            )}
            <button
              type="button"
              className="button"
              onClick={() =>
                void call('links:open', { link: CHAT_LINKS[pending.provider] }).catch(
                  () => undefined,
                )
              }
            >
              {m.openSite(assistant)}
            </button>
          </li>
          <li>
            <label htmlFor={answerId}>{m.answerStep(assistant)}</label>
          </li>
        </ol>
        {pending.leftOutImages > 0 && (
          <p className="notice warning">
            <WarningIcon />
            {m.imagesLeftOut(pending.leftOutImages)}
          </p>
        )}
        <textarea
          id={answerId}
          className="input chat-answer"
          rows={8}
          spellCheck={false}
          placeholder={'```json\n{ … }\n```'}
          value={answer}
          onChange={(event) => {
            setAnswer(event.target.value);
            setProblem(null);
          }}
        />
        {problem && (
          <p className="notice warning" role="alert">
            <WarningIcon />
            {problem}
          </p>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="button primary"
            disabled={busy || answer.trim() === ''}
            onClick={() => void submit()}
          >
            {m.useAnswer}
          </button>
          <button type="button" className="button" onClick={cancel}>
            {t().common.cancel}
          </button>
        </div>
        <details className="chat-prompt">
          <summary>{m.showPrompt}</summary>
          <textarea
            className="input"
            readOnly
            rows={8}
            value={pending.text}
            aria-label={m.prompt}
          />
        </details>
      </div>
    </div>
  );
}

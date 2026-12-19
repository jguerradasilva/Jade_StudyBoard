// The chat mode (ADR 022): while a request waits for the Claude chat, this window gives the user
// the prompt to copy and takes Claude's answer back. The request itself runs in the main process;
// this window only carries text across.
import { useEffect, useId, useRef, useState } from 'react';

import type { IpcEvents } from '../../shared/ipc';
import { call, messageOf } from './api';
import { CheckIcon, WarningIcon } from './icons';

type Pending = NonNullable<IpcEvents['chat:prompt']>;

export function ChatPromptDialog() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const titleId = useId();
  const answerId = useId();
  const copyButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let heard = false;
    const stop = window.jade.on('chat:prompt', (next) => {
      heard = true;
      setPending(next);
      setAnswer('');
      setCopied(false);
      setProblem(null);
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

  useEffect(() => {
    copyButton.current?.focus();
  }, [pending?.id]);

  if (!pending) return null;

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
        <h2 id={titleId}>Ask Claude in the chat</h2>
        <ol className="chat-steps">
          <li>
            <span>Copy the prompt.</span>
            <button
              ref={copyButton}
              type="button"
              className="button primary"
              onClick={() => void copy()}
            >
              {copied ? 'Copied' : 'Copy prompt'}
            </button>
            {copied && <CheckIcon />}
          </li>
          <li>
            <span>Paste it into a new chat with Claude and send it.</span>
            <button
              type="button"
              className="button"
              onClick={() =>
                void call('links:open', { link: 'claude-chat' }).catch(() => undefined)
              }
            >
              Open claude.ai
            </button>
          </li>
          <li>
            <label htmlFor={answerId}>Copy Claude&apos;s whole reply and paste it here.</label>
          </li>
        </ol>
        {pending.leftOutImages > 0 && (
          <p className="notice warning">
            <WarningIcon />
            {`${String(pending.leftOutImages)} image${pending.leftOutImages === 1 ? ' is' : 's are'} left out: the chat mode sends text only.`}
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
            Use this answer
          </button>
          <button type="button" className="button" onClick={cancel}>
            Cancel
          </button>
        </div>
        <details className="chat-prompt">
          <summary>Show the prompt</summary>
          <textarea className="input" readOnly rows={8} value={pending.text} aria-label="Prompt" />
        </details>
      </div>
    </div>
  );
}

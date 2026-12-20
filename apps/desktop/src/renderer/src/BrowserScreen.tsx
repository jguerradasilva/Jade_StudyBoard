// The study browser (ADR 024): the lesson on the left, an assistant chat on the right. Both are
// web views the main process draws over the two stage rectangles of this screen, so nothing of
// this page may overlap them. The lesson pane is the capture browser of Create cards; the app
// never reads the assistant pane.
import { useEffect, useId, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';

import { PROVIDER_NAMES } from '@jade/core';

import type { CaptureBrowserState, WebPaneName } from '../../shared/capture';
import type { AssistantSite, IpcEvents } from '../../shared/ipc';
import { call, messageOf } from './api';
import {
  BackIcon,
  CheckIcon,
  ForwardIcon,
  OutsideIcon,
  ReloadIcon,
  StopIcon,
  WarningIcon,
} from './icons';
import { t } from './i18n';

type Pane = 'capture' | 'assistant';
export type BrowserLayout = 'both' | 'lesson' | 'assistant';
type Pending = NonNullable<IpcEvents['chat:prompt']>;

const NO_PAGE: CaptureBrowserState = {
  url: '',
  title: '',
  loading: false,
  canGoBack: false,
  canGoForward: false,
  loadError: null,
  capturing: false,
  signInRefused: false,
};

const SITES: readonly AssistantSite[] = ['claude', 'chatgpt', 'gemini'];
const SITE_NAMES: Record<AssistantSite, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
};

/** What a pane is doing, kept up to date by the main process. */
function usePaneState(pane: Pane): CaptureBrowserState {
  const [state, setState] = useState<CaptureBrowserState>(NO_PAGE);
  useEffect(() => {
    let current = true;
    const stop = window.jade.on(`${pane}:stateChanged`, (next) => {
      if (current) setState(next);
    });
    void call(`${pane}:state`, null)
      .then((first) => {
        if (current) setState(first);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      stop();
    };
  }, [pane]);
  return state;
}

/** Keeps the web view of a pane over the stage element while `visible`. */
export function usePaneStage(pane: WebPaneName, visible: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!visible || !element) return;
    const place = () => {
      const rect = element.getBoundingClientRect();
      const bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      void call(`${pane}:show`, { bounds }).catch(() => undefined);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      void call(`${pane}:hide`, null).catch(() => undefined);
    };
  }, [pane, visible]);
  return ref;
}

/** Hands the page of a pane to the system browser. The main process knows the address. */
function openOutside(pane: WebPaneName) {
  void call('web:openOutside', { pane }).catch(() => undefined);
}

/**
 * Shown above a pane while its page is Google's refusal to sign in inside an embedded browser
 * (ADR 032): what happened, and the ways around it.
 */
export function SignInRefusedNotice({ pane }: { pane: WebPaneName }) {
  const m = t().browser;
  return (
    <div className="notice warning signin-refused" role="status">
      <WarningIcon />
      <span className="grow">{pane === 'music' ? m.signInRefusedMusic : m.signInRefused}</span>
      <button
        type="button"
        className="button small"
        onClick={() => {
          openOutside(pane);
        }}
      >
        {m.openOutsideShort}
      </button>
    </div>
  );
}

function PaneBar({
  pane,
  state,
  label,
}: {
  pane: Pane;
  state: CaptureBrowserState;
  label: string;
}) {
  const [address, setAddress] = useState('');
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const errorId = useId();

  // The field follows the page, except while the user is in it or has typed something.
  useEffect(() => {
    if (!focused && !typed) setAddress(state.url);
  }, [state.url, focused, typed]);

  const go = async (event: SubmitEvent) => {
    event.preventDefault();
    try {
      const result = await call(`${pane}:navigate`, { address });
      setError(result.ok ? null : result.message);
      if (result.ok) {
        setTyped(false);
        field.current?.blur();
      }
    } catch (caught) {
      setError(messageOf(caught));
    }
  };
  const history = (action: 'back' | 'forward' | 'reload' | 'stop') => {
    void call(`${pane}:history`, { action }).catch(() => undefined);
  };

  const m = t().create;
  return (
    <div className="pane-bar">
      <div className="browser-controls" role="toolbar" aria-label={label}>
        <button
          type="button"
          className="icon-button"
          aria-label={m.back}
          disabled={!state.canGoBack}
          onClick={() => {
            history('back');
          }}
        >
          <BackIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={m.forward}
          disabled={!state.canGoForward}
          onClick={() => {
            history('forward');
          }}
        >
          <ForwardIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={state.loading ? m.stop : m.reload}
          disabled={state.url === ''}
          onClick={() => {
            history(state.loading ? 'stop' : 'reload');
          }}
        >
          {state.loading ? <StopIcon /> : <ReloadIcon />}
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t().browser.openOutside}
          title={t().browser.openOutside}
          disabled={state.url === ''}
          onClick={() => {
            openOutside(pane);
          }}
        >
          <OutsideIcon />
        </button>
        <form className="address-form" onSubmit={(event) => void go(event)}>
          <label className="visually-hidden" htmlFor={fieldId}>
            {`${label}: ${m.address}`}
          </label>
          <input
            ref={field}
            id={fieldId}
            className="text-input address-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={t().browser.addressPlaceholder}
            value={address}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            onFocus={(event) => {
              setFocused(true);
              event.target.select();
            }}
            onBlur={() => {
              setFocused(false);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              setTyped(false);
              setError(null);
              event.currentTarget.blur();
            }}
            onChange={(event) => {
              setAddress(event.target.value);
              setTyped(true);
              setError(null);
            }}
          />
        </form>
      </div>
      {error && (
        <p id={errorId} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The prompt that waits for the chat (ADR 022), shown above the panes instead of in a dialog, so
 * the assistant stays in view while the user copies and pastes.
 */
function ChatRelayBar({ pending, onUndock }: { pending: Pending; onUndock: () => void }) {
  const { assistant } = PROVIDER_NAMES[pending.provider];
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const answerId = useId();
  const m = t().chat;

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

  return (
    <section className="relay-bar" aria-label={m.title(assistant)}>
      <div className="relay-row">
        <button type="button" className="button primary" onClick={() => void copy()}>
          {copied ? m.copied : m.copyPrompt}
        </button>
        {copied && <CheckIcon />}
        <label className="visually-hidden" htmlFor={answerId}>
          {m.answerStep(assistant)}
        </label>
        <textarea
          id={answerId}
          className="input relay-answer"
          rows={2}
          spellCheck={false}
          placeholder={t().browser.relayPlaceholder}
          value={answer}
          onChange={(event) => {
            setAnswer(event.target.value);
            setProblem(null);
          }}
        />
        <button
          type="button"
          className="button primary"
          disabled={busy || answer.trim() === ''}
          onClick={() => void submit()}
        >
          {m.useAnswer}
        </button>
        <button type="button" className="button" onClick={onUndock}>
          {t().browser.relayDetails}
        </button>
        <button
          type="button"
          className="button"
          onClick={() => void call('drafts:cancel', null).catch(() => undefined)}
        >
          {t().common.cancel}
        </button>
      </div>
      {pending.leftOutImages > 0 && (
        <p className="notice warning">
          <WarningIcon />
          {m.imagesLeftOut(pending.leftOutImages)}
        </p>
      )}
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
    </section>
  );
}

interface BrowserScreenProps {
  layout: BrowserLayout;
  onLayoutChange: (layout: BrowserLayout) => void;
  /** A dialog of the app is on show: the web views would cover it, so they step aside. */
  covered: boolean;
  /** The prompt waiting for the chat, when the user chose to answer it here. */
  relay: Pending | null;
  onUndockRelay: () => void;
  onCreateCards: () => void;
}

export function BrowserScreen({
  layout,
  onLayoutChange,
  covered,
  relay,
  onUndockRelay,
  onCreateCards,
}: BrowserScreenProps) {
  const lesson = usePaneState('capture');
  const assistant = usePaneState('assistant');
  const showLesson = layout !== 'assistant';
  const showAssistant = layout !== 'lesson';
  const lessonHasPage = lesson.url !== '' || lesson.loading;
  const assistantHasPage = assistant.url !== '' || assistant.loading;
  const lessonStage = usePaneStage(
    'capture',
    showLesson && !covered && lessonHasPage && lesson.loadError === null,
  );
  const assistantStage = usePaneStage(
    'assistant',
    showAssistant && !covered && assistantHasPage && assistant.loadError === null,
  );
  const m = t().browser;
  const layouts: readonly BrowserLayout[] = ['both', 'lesson', 'assistant'];

  const open = (site: AssistantSite) => {
    void call('assistant:open', { site }).catch(() => undefined);
  };

  return (
    <main className="browser-screen">
      <header className="browser-header">
        <h1>{m.title}</h1>
        <div className="layout-toggle" role="group" aria-label={m.layout}>
          {layouts.map((name) => (
            <button
              key={name}
              type="button"
              className="button small"
              aria-pressed={layout === name}
              onClick={() => {
                onLayoutChange(name);
              }}
            >
              {m.layouts[name]}
            </button>
          ))}
        </div>
      </header>
      {relay && <ChatRelayBar key={relay.id} pending={relay} onUndock={onUndockRelay} />}
      <div className="browser-panes">
        {showLesson && (
          <section className="browser-pane" aria-label={m.lesson}>
            <div className="pane-head">
              <h2 className="section-label">{m.lesson}</h2>
              <button
                type="button"
                className="button small"
                disabled={lesson.url === ''}
                onClick={onCreateCards}
              >
                {m.createCards}
              </button>
            </div>
            <PaneBar pane="capture" state={lesson} label={m.lesson} />
            {lesson.signInRefused && <SignInRefusedNotice pane="capture" />}
            <div ref={lessonStage} className="browser-stage">
              {lesson.loadError !== null ? (
                <p className="stage-message" role="alert">
                  {lesson.loadError}
                </p>
              ) : (
                !lessonHasPage && (
                  <div className="stage-message">
                    <p>{m.lessonEmpty}</p>
                    <p className="muted">{m.lessonHint}</p>
                  </div>
                )
              )}
            </div>
          </section>
        )}
        {showAssistant && (
          <section className="browser-pane" aria-label={m.assistant}>
            <div className="pane-head">
              <h2 className="section-label">{m.assistant}</h2>
              <div className="site-shortcuts" role="group" aria-label={m.openChat}>
                {SITES.map((site) => (
                  <button
                    key={site}
                    type="button"
                    className="button small"
                    onClick={() => {
                      open(site);
                    }}
                  >
                    {SITE_NAMES[site]}
                  </button>
                ))}
              </div>
            </div>
            <PaneBar pane="assistant" state={assistant} label={m.assistant} />
            {assistant.signInRefused && <SignInRefusedNotice pane="assistant" />}
            <div ref={assistantStage} className="browser-stage">
              {assistant.loadError !== null ? (
                <p className="stage-message" role="alert">
                  {assistant.loadError}
                </p>
              ) : (
                !assistantHasPage && (
                  <div className="stage-message">
                    <p>{m.assistantEmpty}</p>
                    <p className="muted">{m.assistantHint}</p>
                  </div>
                )
              )}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

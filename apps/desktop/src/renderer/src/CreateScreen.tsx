// Create (screen D1): the capture browser in the centre and, on the right, what will be sent to
// draft cards: the collection and its profile, the captured parts to keep or cut, a focus and
// the counts. The browser itself is not part of this page: the main process draws it over the
// rectangle of the stage (see useBrowserStage), so nothing of this page may overlap the stage.
import {
  getLocale,
  type CapturePart,
  type GenerationProfile,
  type WorkspaceSummary,
} from '@jade/core';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from 'react';

import type {
  CaptureBrowserState,
  CaptureOutcome,
  CollectionDetails,
  DraftCreateResult,
  DraftOptions,
} from '../../shared/capture';
import { call, messageOf } from './api';
import { captureNotes } from './captureNotes';
import { CoursePanel, isWalking, useCourseView } from './CoursePanel';
import { BackIcon, ForwardIcon, ReloadIcon, StopIcon, WarningIcon } from './icons';
import { t, useLocale } from './i18n';

interface CreateScreenProps {
  /** False while another section is on show: the screen keeps its state and hides the browser. */
  active: boolean;
  summary: WorkspaceSummary;
  hasKey: boolean;
  /** How this computer asks the model: a course run counts its requests by it (ADR 034). */
  draftVia: 'api' | 'chat';
  /** A dialog of the app is on show: the capture browser would cover it, so it steps aside. */
  covered: boolean;
  /** Changes when the page of the browser is asked for: the paste box gives way to it. */
  pageRequest: number;
  banner: ReactNode;
  onDrafted: (result: DraftCreateResult & { ok: true }) => void;
  onOpenSettings: () => void;
  onOpenCollection: (collectionId: string) => void;
  onOpenDrafts: () => void;
  /** The cards, the drafts or a profile changed outside a draft request. */
  onChanged: () => void;
  /** The collection "Add cards" was pressed in. Null: the one chosen here stays. */
  requestedCollectionId: string | null;
}

/** `course`: the page of the browser, with the panel of a course run beside it (ADR 034). */
type Mode = 'page' | 'paste' | 'course';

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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames([getLocale()], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** The active profile in one line (F4), as on the prototype. */
export function describeProfile(profile: GenerationProfile): string {
  const m = t().create;
  return [
    m.difficulty[profile.difficulty],
    languageName(profile.questionLanguage),
    m.options(profile.defaultOptionsPerCard),
  ].join(' · ');
}

/** What the capture browser is doing, kept up to date by the main process. */
function useBrowserState(): CaptureBrowserState {
  const [state, setState] = useState<CaptureBrowserState>(NO_PAGE);
  useEffect(() => {
    let current = true;
    const stop = window.jade.on('capture:stateChanged', (next) => {
      if (current) setState(next);
    });
    void call('capture:state', null)
      .then((first) => {
        if (current) setState(first);
      })
      .catch(() => undefined);
    return () => {
      current = false;
      stop();
    };
  }, []);
  return state;
}

/**
 * Keeps the capture browser over the stage element while `visible`, and takes it away otherwise.
 * The main process only gets a rectangle; it clamps it to the window.
 */
function useBrowserStage(visible: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!visible || !element) return;
    const place = () => {
      const rect = element.getBoundingClientRect();
      const bounds = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      void call('capture:show', { bounds }).catch(() => undefined);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      void call('capture:hide', null).catch(() => undefined);
    };
  }, [visible]);
  return ref;
}

/** Small pictures of the image parts and of the screenshot, asked for one at a time. */
function usePartPreviews(outcome: CaptureOutcome | null): Record<string, string> {
  const [previews, setPreviews] = useState<Record<string, string>>({});
  useEffect(() => {
    setPreviews({});
    if (!outcome) return;
    let current = true;
    const load = async () => {
      for (const part of outcome.parts) {
        if (part.kind !== 'image' && part.kind !== 'screenshot') continue;
        const { dataUrl } = await call('capture:preview', {
          pendingId: outcome.pendingId,
          partId: part.id,
        });
        if (!current) return;
        if (dataUrl !== null) setPreviews((before) => ({ ...before, [part.id]: dataUrl }));
      }
    };
    void load().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [outcome]);
  return previews;
}

function useDraftOptions(): DraftOptions | null {
  const [options, setOptions] = useState<DraftOptions | null>(null);
  useEffect(() => {
    void call('drafts:options', null)
      .then(setOptions)
      .catch(() => undefined);
  }, []);
  return options;
}

interface Consent {
  domain: string;
  robotsText: string;
}

interface Problem {
  message: string;
  /** Offer the way to Settings: there is no API key. */
  needsKey?: boolean;
}

function BrowserBar({
  browser,
  mode,
  locked,
  onModeChange,
}: {
  browser: CaptureBrowserState;
  mode: Mode;
  /** A course run is opening pages: the browser is not to be steered meanwhile. */
  locked: boolean;
  onModeChange: (mode: Mode) => void;
}) {
  const [address, setAddress] = useState('');
  const [focused, setFocused] = useState(false);
  // True from the first keystroke until the address is submitted or given up: leaving the field
  // (for example to click "Go") must not put the page's address back over what was typed.
  const [typed, setTyped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);

  // The field follows the page, except while the user is in it or has typed something.
  useEffect(() => {
    if (!focused && !typed) setAddress(browser.url);
  }, [browser.url, focused, typed]);

  // The page went somewhere else while the field was not in use: what was typed is out of date.
  useEffect(() => {
    if (document.activeElement !== field.current) setTyped(false);
  }, [browser.url]);

  const go = async (event: SubmitEvent) => {
    event.preventDefault();
    try {
      const result = await call('capture:navigate', { address });
      setError(result.ok ? null : result.message);
      if (result.ok) {
        setTyped(false);
        field.current?.blur();
        if (mode === 'paste') onModeChange('page');
      }
    } catch (caught) {
      setError(messageOf(caught));
    }
  };
  const history = (action: 'back' | 'forward' | 'reload' | 'stop') => {
    void call('capture:history', { action }).catch(() => undefined);
  };

  const m = t().create;
  return (
    <div className="browser-bar">
      <div className="browser-controls" role="toolbar" aria-label={m.browser}>
        <button
          type="button"
          className="icon-button"
          aria-label={m.back}
          disabled={!browser.canGoBack || mode === 'paste' || locked}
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
          disabled={!browser.canGoForward || mode === 'paste' || locked}
          onClick={() => {
            history('forward');
          }}
        >
          <ForwardIcon />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={browser.loading ? m.stop : m.reload}
          disabled={browser.url === '' || mode === 'paste' || locked}
          onClick={() => {
            history(browser.loading ? 'stop' : 'reload');
          }}
        >
          {browser.loading ? <StopIcon /> : <ReloadIcon />}
        </button>
        <form className="address-form" onSubmit={(event) => void go(event)}>
          <label className="visually-hidden" htmlFor="capture-address">
            {m.address}
          </label>
          <input
            ref={field}
            id="capture-address"
            className="text-input address-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={m.addressPlaceholder}
            value={address}
            disabled={locked}
            aria-invalid={error !== null}
            aria-describedby={error ? 'capture-address-error' : undefined}
            onFocus={(event) => {
              setFocused(true);
              event.target.select();
            }}
            onBlur={() => {
              setFocused(false);
            }}
            onKeyDown={(event) => {
              // Escape gives up what was typed and shows the page's address again.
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
          <button type="submit" className="button" disabled={locked}>
            {m.go}
          </button>
        </form>
        <button
          type="button"
          className="button"
          aria-pressed={mode === 'course'}
          disabled={locked}
          onClick={() => {
            onModeChange(mode === 'course' ? 'page' : 'course');
          }}
        >
          {t().course.wholeCourse}
        </button>
        <button
          type="button"
          className="button"
          aria-pressed={mode === 'paste'}
          disabled={locked}
          title="Ctrl+Shift+V"
          onClick={() => {
            onModeChange(mode === 'paste' ? 'page' : 'paste');
          }}
        >
          {m.pasteText}
        </button>
      </div>
      {error && (
        <p id="capture-address-error" className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PartList({
  parts,
  kept,
  previews,
  disabled,
  onToggle,
}: {
  parts: readonly CapturePart[];
  kept: ReadonlySet<string>;
  previews: Record<string, string>;
  disabled: boolean;
  onToggle: (partId: string) => void;
}) {
  return (
    <ul className="part-list">
      {parts.map((part) => {
        const preview = previews[part.id];
        return (
          <li key={part.id}>
            <label className="part">
              <input
                type="checkbox"
                checked={kept.has(part.id)}
                disabled={disabled}
                onChange={() => {
                  onToggle(part.id);
                }}
              />
              {preview && <img className="part-thumbnail" src={preview} alt="" />}
              <span className="part-text">
                <span className="part-label">{part.label}</span>
                <span className="part-detail">{part.detail}</span>
                {part.preview && <span className="part-preview">{part.preview}</span>}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function CreateScreen({
  active,
  summary,
  hasKey,
  draftVia,
  covered,
  pageRequest,
  banner,
  onDrafted,
  onOpenSettings,
  onOpenCollection,
  onOpenDrafts,
  onChanged,
  requestedCollectionId,
}: CreateScreenProps) {
  const ids = useId();
  const browser = useBrowserState();
  const options = useDraftOptions();
  const [mode, setMode] = useState<Mode>('page');
  const [courseView, setCourseView] = useCourseView();
  const walking = isWalking(courseView);
  const [seenPageRequest, setSeenPageRequest] = useState(pageRequest);
  if (pageRequest !== seenPageRequest) {
    setSeenPageRequest(pageRequest);
    if (mode === 'paste') setMode('page');
  }
  // A run that is opening pages owns the browser: its panel is the one on show.
  if (walking && mode !== 'course') setMode('course');
  const [text, setText] = useState('');
  const pasteField = useRef<HTMLTextAreaElement>(null);

  const [collectionId, setCollectionId] = useState<string | null>(null);
  // "Add cards" of a collection chooses it here, once: the user can still pick another.
  const [seenRequest, setSeenRequest] = useState<string | null>(null);
  if (requestedCollectionId !== seenRequest) {
    setSeenRequest(requestedCollectionId);
    if (requestedCollectionId !== null) setCollectionId(requestedCollectionId);
  }
  const [details, setDetails] = useState<CollectionDetails | null>(null);
  /** Counts up when a course run changed a profile: the one on show is read again. */
  const [profileVersion, setProfileVersion] = useState(0);

  const [fullPage, setFullPage] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [consent, setConsent] = useState<Consent | null>(null);
  const [outcome, setOutcome] = useState<CaptureOutcome | null>(null);
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const [captureProblem, setCaptureProblem] = useState<string | null>(null);
  const previews = usePartPreviews(outcome);
  // The parts are described in the main process: ask again when the language changes, keeping
  // the capture and what the user kept (ids do not change).
  const locale = useLocale();
  const outcomeId = outcome?.pendingId ?? null;
  useEffect(() => {
    if (outcomeId === null) return;
    let current = true;
    void call('capture:parts', { pendingId: outcomeId })
      .then((parts) => {
        if (!current || parts === null) return;
        setOutcome((shown) => (shown?.pendingId === outcomeId ? { ...shown, parts } : shown));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [locale, outcomeId]);

  const [focus, setFocus] = useState('');
  const [cardCount, setCardCount] = useState<number | null>(null);
  const [optionsPerCard, setOptionsPerCard] = useState<number | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draftProblem, setDraftProblem] = useState<Problem | null>(null);

  const hasPage = browser.url !== '' || browser.loading;
  // A page of a course run that fails to load is skipped: the browser stays for the next one.
  const stage = useBrowserStage(
    active && !covered && mode !== 'paste' && hasPage && (browser.loadError === null || walking),
  );

  // The chosen collection, or the first one while none is chosen or the chosen one is gone.
  const collections = summary.collections;
  const selectedId =
    collections.find((collection) => collection.id === collectionId)?.id ??
    collections[0]?.id ??
    null;

  // Read again each time the screen comes back: the profile may have been edited meanwhile.
  useEffect(() => {
    if (!active || selectedId === null) return;
    let current = true;
    void call('collections:get', { id: selectedId })
      .then((next) => {
        if (current) setDetails(next);
      })
      .catch(() => {
        if (current) setDetails(null);
      });
    return () => {
      current = false;
    };
  }, [active, selectedId, profileVersion]);

  const profile = details?.id === selectedId ? details.profile : null;
  // The default number of options comes from the profile of the collection (F10).
  const defaultOptions = profile?.defaultOptionsPerCard ?? null;
  useEffect(() => {
    setOptionsPerCard(defaultOptions);
  }, [defaultOptions, selectedId]);

  const changeMode = useCallback((next: Mode) => {
    setMode(next);
    setDraftProblem(null);
  }, []);

  useEffect(() => {
    if (mode === 'paste' && active) pasteField.current?.focus();
  }, [mode, active]);

  // Ctrl+Shift+V opens the paste box. It works while the focus is in the app, not in the page.
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLowerCase() !== 'v' || mode === 'paste' || walking) return;
      event.preventDefault();
      changeMode('paste');
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [active, mode, walking, changeMode]);

  const capture = async () => {
    setCapturing(true);
    setCaptureProblem(null);
    setDraftProblem(null);
    setConsent(null);
    try {
      const result = await call('capture:run', { screenshot: fullPage ? 'full' : 'visible' });
      if (result.ok) {
        setOutcome(result);
        setKept(new Set(result.parts.filter((part) => part.keptByDefault).map((part) => part.id)));
      } else if (result.reason === 'consent-needed') {
        setConsent({ domain: result.domain, robotsText: result.robotsText });
      } else {
        setCaptureProblem(result.message);
      }
    } catch (caught) {
      setCaptureProblem(messageOf(caught));
    } finally {
      setCapturing(false);
    }
  };

  const confirmConsent = async (asked: Consent) => {
    try {
      const { confirmed } = await call('capture:confirmConsent', { domain: asked.domain });
      setConsent(null);
      if (confirmed) await capture();
      else setCaptureProblem(t().create.pageChangedMeanwhile);
    } catch (caught) {
      setCaptureProblem(messageOf(caught));
    }
  };

  const discard = () => {
    if (outcome)
      void call('capture:discard', { pendingId: outcome.pendingId }).catch(() => undefined);
    setOutcome(null);
    setKept(new Set());
    setCaptureProblem(null);
    setDraftProblem(null);
  };

  const count = clamp(
    cardCount ?? options?.defaultCardCount ?? 10,
    options?.cardCount.min ?? 1,
    options?.cardCount.max ?? 30,
  );
  const perCard = optionsPerCard ?? defaultOptions ?? 4;

  const draft = async () => {
    if (selectedId === null) return;
    setDrafting(true);
    setDraftProblem(null);
    try {
      let pendingId: string;
      let keptParts: string[];
      if (mode === 'paste') {
        // The pasted text takes the place of a page capture that was waiting.
        setOutcome(null);
        setKept(new Set());
        const pasted = await call('capture:paste', { text });
        if (!pasted.ok) {
          setDraftProblem({ message: pasted.message });
          return;
        }
        pendingId = pasted.pendingId;
        keptParts = pasted.parts.map((part) => part.id);
      } else {
        if (!outcome) return;
        pendingId = outcome.pendingId;
        keptParts = [...kept];
      }
      const result = await call('drafts:create', {
        pendingId,
        collectionId: selectedId,
        keptParts,
        settings: { cardCount: count, optionsPerCard: perCard, focus },
      });
      if (result.ok) {
        setOutcome(null);
        setKept(new Set());
        setFocus('');
        if (mode === 'paste') setText('');
        onDrafted(result);
        return;
      }
      if (result.kind === 'stale-capture') setOutcome(null);
      if (result.kind !== 'cancelled') {
        setDraftProblem({ message: result.message, needsKey: result.kind === 'missing-key' });
      }
    } catch (caught) {
      setDraftProblem({ message: messageOf(caught) });
    } finally {
      setDrafting(false);
    }
  };

  const hasContent = mode === 'paste' ? text.trim() !== '' : outcome !== null && kept.size > 0;
  const canDraft = selectedId !== null && hasKey && hasContent && !drafting && !capturing;
  const notes = outcome && mode === 'page' ? captureNotes(outcome, kept, options) : [];
  const busy = capturing || drafting;
  const m = t().create;

  const collectionField = (
    <section className="panel-section">
      <label className="field-label" htmlFor={`${ids}-collection`}>
        {m.collection}
      </label>
      {collections.length === 0 ? (
        <p className="muted">{m.noCollection}</p>
      ) : (
        <>
          <select
            id={`${ids}-collection`}
            className="text-input"
            value={selectedId ?? ''}
            disabled={busy}
            onChange={(event) => {
              setCollectionId(event.target.value);
            }}
          >
            {collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
              </option>
            ))}
          </select>
          {profile && selectedId !== null && (
            <p className="profile-line">
              <span>
                <span className="muted">{m.profile}</span>
                {describeProfile(profile)}
              </span>
              <button
                type="button"
                className="text-link"
                onClick={() => {
                  onOpenCollection(selectedId);
                }}
              >
                {m.edit}
              </button>
            </p>
          )}
        </>
      )}
    </section>
  );

  return (
    <div className="create-screen" hidden={!active}>
      <main className="create-area">
        {banner}
        <h1 className="visually-hidden">{m.title}</h1>
        <BrowserBar browser={browser} mode={mode} locked={walking} onModeChange={changeMode} />
        {mode !== 'paste' ? (
          <div ref={stage} className="browser-stage">
            {browser.loadError !== null && !walking ? (
              <p className="stage-message" role="alert">
                {browser.loadError}
              </p>
            ) : (
              !hasPage && (
                <div className="stage-message">
                  <p>{m.openLesson}</p>
                  <p className="muted">{m.openLessonHint}</p>
                </div>
              )
            )}
          </div>
        ) : (
          <div className="paste-stage">
            <label className="field-label" htmlFor={`${ids}-paste`}>
              {m.pasteLabel}
            </label>
            <textarea
              id={`${ids}-paste`}
              ref={pasteField}
              className="text-input paste-input"
              placeholder={m.pastePlaceholder}
              value={text}
              disabled={drafting}
              onChange={(event) => {
                setText(event.target.value);
                setDraftProblem(null);
              }}
            />
          </div>
        )}
      </main>

      {mode === 'course' ? (
        <aside className="detail-panel capture-panel" aria-label={t().course.panel}>
          <CoursePanel
            view={courseView}
            onView={setCourseView}
            browser={browser}
            collectionId={selectedId}
            collectionField={collectionField}
            hasKey={hasKey}
            draftVia={draftVia}
            onChanged={() => {
              setProfileVersion((before) => before + 1);
              onChanged();
            }}
            onOpenSettings={onOpenSettings}
            onOpenDrafts={onOpenDrafts}
          />
        </aside>
      ) : (
        <aside className="detail-panel capture-panel" aria-label={m.capture}>
          <div className="panel-scroll">
            {collectionField}

            {mode === 'page' && (
              <section className="panel-section" aria-labelledby={`${ids}-captured`}>
                <h2 id={`${ids}-captured`}>{outcome ? m.captured : m.captureThis}</h2>
                {consent ? (
                  <div className="consent" role="group" aria-label={m.firstCapture}>
                    <p>
                      <strong>{m.firstOn(consent.domain)}</strong>
                      {m.confirmRight}
                    </p>
                    <p className="muted">
                      {consent.robotsText}
                      {m.infoOnly}
                    </p>
                    <div className="form-actions">
                      <button
                        type="button"
                        className="button primary"
                        disabled={capturing}
                        onClick={() => void confirmConsent(consent)}
                      >
                        {m.confirm}
                      </button>
                      <button
                        type="button"
                        className="button"
                        disabled={capturing}
                        onClick={() => {
                          setConsent(null);
                        }}
                      >
                        {t().common.cancel}
                      </button>
                    </div>
                  </div>
                ) : outcome ? (
                  <>
                    <p className="muted capture-title">{outcome.capture.title}</p>
                    {outcome.sourceChangedCount > 0 && (
                      <p className="notice warning" role="status">
                        <WarningIcon />
                        {m.pageChanged(outcome.sourceChangedCount)}
                      </p>
                    )}
                    {outcome.parts.length === 0 ? (
                      <p className="muted">{m.nothingRead}</p>
                    ) : (
                      <PartList
                        parts={outcome.parts}
                        kept={kept}
                        previews={previews}
                        disabled={drafting}
                        onToggle={(partId) => {
                          setKept((before) => {
                            const next = new Set(before);
                            if (!next.delete(partId)) next.add(partId);
                            return next;
                          });
                        }}
                      />
                    )}
                    {notes.map((note) => (
                      <p key={note} className="hint left">
                        {note}
                      </p>
                    ))}
                  </>
                ) : (
                  <>
                    <p className="muted">{m.captureLead}</p>
                    <label className="check-line">
                      <input
                        type="checkbox"
                        checked={fullPage}
                        disabled={capturing}
                        onChange={(event) => {
                          setFullPage(event.target.checked);
                        }}
                      />
                      {m.fullPage}
                    </label>
                  </>
                )}
                {captureProblem && (
                  <p className="notice warning" role="alert">
                    <WarningIcon />
                    {captureProblem}
                  </p>
                )}
                {!consent && (
                  <div className="form-actions">
                    <button
                      type="button"
                      className={outcome ? 'button' : 'button primary'}
                      disabled={browser.url === '' || browser.loading || busy}
                      onClick={() => void capture()}
                    >
                      {capturing ? m.capturing : outcome ? m.captureAgain : m.capturePage}
                    </button>
                    {outcome && (
                      <button type="button" className="button" disabled={busy} onClick={discard}>
                        {m.discard}
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}

            <section className="panel-section">
              <label className="field-label" htmlFor={`${ids}-focus`}>
                {m.focus} <span className="muted">{m.optional}</span>
              </label>
              <textarea
                id={`${ids}-focus`}
                className="text-input focus-input"
                placeholder={m.focusPlaceholder}
                maxLength={options?.maxFocusLength ?? 500}
                value={focus}
                disabled={drafting}
                onChange={(event) => {
                  setFocus(event.target.value);
                }}
              />
              <div className="count-fields">
                <div>
                  <label className="field-label" htmlFor={`${ids}-cards`}>
                    {m.cards}
                  </label>
                  <input
                    id={`${ids}-cards`}
                    className="text-input"
                    type="number"
                    min={options?.cardCount.min ?? 1}
                    max={options?.cardCount.max ?? 30}
                    step={1}
                    value={cardCount ?? options?.defaultCardCount ?? 10}
                    disabled={drafting}
                    onChange={(event) => {
                      const value = Math.trunc(event.target.valueAsNumber);
                      setCardCount(Number.isFinite(value) ? value : null);
                    }}
                    onBlur={() => {
                      setCardCount(count);
                    }}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor={`${ids}-options`}>
                    {m.perCard}
                  </label>
                  <select
                    id={`${ids}-options`}
                    className="text-input"
                    value={perCard}
                    disabled={drafting}
                    onChange={(event) => {
                      setOptionsPerCard(Number(event.target.value));
                    }}
                  >
                    {Array.from(
                      {
                        length:
                          (options?.optionsPerCard.max ?? 5) -
                          (options?.optionsPerCard.min ?? 2) +
                          1,
                      },
                      (_, index) => (options?.optionsPerCard.min ?? 2) + index,
                    ).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>
          </div>

          <section className="panel-section panel-footer">
            {!hasKey && (
              <p className="notice warning">
                <WarningIcon />
                <span>
                  {m.needsKey}{' '}
                  <button type="button" className="text-link inline" onClick={onOpenSettings}>
                    {m.openSettings}
                  </button>
                </span>
              </p>
            )}
            {draftProblem && (
              <p className="notice warning" role="alert">
                <WarningIcon />
                <span>
                  {draftProblem.message}{' '}
                  {draftProblem.needsKey && (
                    <button type="button" className="text-link inline" onClick={onOpenSettings}>
                      {m.openSettings}
                    </button>
                  )}
                </span>
              </p>
            )}
            <div className="form-actions stacked">
              <button
                type="button"
                className="button primary large"
                disabled={!canDraft}
                onClick={() => void draft()}
              >
                {drafting ? m.drafting : m.draft(count)}
              </button>
              {drafting && (
                <button
                  type="button"
                  className="button"
                  onClick={() => void call('drafts:cancel', null).catch(() => undefined)}
                >
                  {t().common.cancel}
                </button>
              )}
            </div>
            {drafting ? (
              <p className="hint" role="status">
                {m.waiting}
              </p>
            ) : (
              <p className="hint">{mode === 'paste' ? m.pasteSent : m.partsSent}</p>
            )}
          </section>
        </aside>
      )}
    </div>
  );
}

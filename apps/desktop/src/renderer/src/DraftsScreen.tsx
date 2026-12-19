// Drafts (screen D2): the drafted cards of one capture in a table, with the editor of the
// selected one on the right. Nothing here is a card yet: one action saves the drafts that are
// still ticked to the collection (F11). The rules of a card, the decisions and the saving are
// core's draft triage, reached through the `drafts:*` calls; this file is only the screen.
import {
  withSeveralAnswers,
  type CaptureSummary,
  type DraftCard,
  type WorkspaceSummary,
} from '@jade/core';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';

import type { DraftsState } from '../../shared/drafts';
import { call, messageOf } from './api';
import { focusOnMount } from './focus';
import { WarningIcon } from './icons';
import { plural } from './text';

interface DraftsScreenProps {
  summary: WorkspaceSummary;
  banner: ReactNode;
  /** The number of drafts or cards changed: the sidebar has to count again. */
  onChanged: () => void;
  onOpenCollection: (collectionId: string) => void;
  onOpenCreate: () => void;
  /**
   * An edit that was typed and not stored yet. It is held by the app, not by this screen, so a
   * visit to another section does not lose it.
   */
  unsavedEditRef: RefObject<UnsavedDraftEdit | null>;
}

export interface UnsavedDraftEdit {
  captureId: string;
  draftId: string;
  card: DraftCard;
}

type Draft = DraftsState['drafts'][number];

interface Notice {
  text: string;
  /** Offers a way to the collection the cards went to. */
  collectionId: string | null;
}

/** Closed, asking what should change, or waiting for the new drafts. */
type Regeneration = 'closed' | 'asking' | 'running';

const MAX_ADJUSTMENT_LENGTH = 500;

/** On this screen a draft is kept unless the user unticked it. */
function isKept(draft: Draft): boolean {
  return draft.decision !== 'discard';
}

/** True while the keyboard is writing somewhere: the single-letter shortcuts stay out of it. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) {
    return target.type !== 'checkbox' && target.type !== 'radio';
  }
  return target.isContentEditable;
}

/** True when Space already means something on the element that has the focus. */
function usesSpace(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // The question of a row has the focus after a click on it: Space there is about that draft.
  if (target.closest('.row-button')) return false;
  return target.closest('button, input, select, textarea, a[href], summary') !== null;
}

function DraftTable({
  drafts,
  selectedId,
  disabled,
  onSelect,
  onToggle,
}: {
  drafts: Draft[];
  selectedId: string | null;
  disabled: boolean;
  onSelect: (draftId: string) => void;
  onToggle: (draft: Draft) => void;
}) {
  return (
    <table className="draft-table">
      <thead>
        <tr>
          <th scope="col" className="keep-column">
            Keep
          </th>
          <th scope="col">Question</th>
          <th scope="col">Section</th>
          <th scope="col" className="number-column">
            Options
          </th>
        </tr>
      </thead>
      <tbody>
        {drafts.map((draft, index) => (
          <tr
            key={draft.id}
            className={isKept(draft) ? undefined : 'dropped'}
            aria-current={draft.id === selectedId ? 'true' : undefined}
            onClick={() => {
              onSelect(draft.id);
            }}
          >
            <td className="keep-column">
              <input
                type="checkbox"
                aria-label={`Keep draft ${String(index + 1)}`}
                checked={isKept(draft)}
                disabled={disabled}
                onClick={(event) => {
                  event.stopPropagation();
                }}
                onChange={() => {
                  onToggle(draft);
                }}
              />
            </td>
            <td>
              <button
                type="button"
                className="row-button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(draft.id);
                }}
              >
                {draft.card.question}
              </button>
              {!draft.excerptFound && (
                <span
                  className="source-flag"
                  title="The quoted excerpt was not found in the captured text."
                >
                  <WarningIcon /> Check the source
                </span>
              )}
              {draft.similarTo && (
                <span
                  className="source-flag"
                  title={`Asks almost the same as: ${draft.similarTo.question}`}
                >
                  <WarningIcon /> Similar card
                </span>
              )}
              {draft.quality?.verdict === 'weak' && (
                <span className="source-flag" title={draft.quality.problems.join(' ')}>
                  <WarningIcon /> Weak
                </span>
              )}
            </td>
            <td className="muted">{draft.card.source.section || '—'}</td>
            <td className="number-column">{draft.card.options.length}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DraftEditor({
  draft,
  position,
  total,
  form,
  dirty,
  issues,
  disabled,
  questionField,
  onChange,
  onSaveEdit,
  onRevert,
  onDecide,
}: {
  draft: Draft;
  position: number;
  total: number;
  form: DraftCard;
  dirty: boolean;
  issues: string[];
  disabled: boolean;
  questionField: React.RefObject<HTMLTextAreaElement | null>;
  onChange: (card: DraftCard) => void;
  onSaveEdit: () => void;
  onRevert: () => void;
  onDecide: (decision: 'keep' | 'discard') => void;
}) {
  const id = useId();
  // A card with several correct answers (F22) has check boxes; the usual card has one.
  const [wantSeveral, setWantSeveral] = useState(false);
  useEffect(() => {
    setWantSeveral(false);
  }, [draft.id]);
  const several = wantSeveral || form.correctOptionIds.length > 1;
  const section = draft.card.source.section;

  const leaveOnEscape = (event: React.KeyboardEvent<HTMLElement>) => {
    // Back to the list, where J, K, Space and E work.
    if (event.key === 'Escape') event.currentTarget.blur();
  };
  const markCorrect = (optionId: string, checked: boolean) => {
    if (!several) {
      onChange({ ...form, correctOptionIds: [optionId] });
      return;
    }
    const others = form.correctOptionIds.filter((entry) => entry !== optionId);
    onChange({ ...form, correctOptionIds: checked ? [...others, optionId] : others });
  };

  return (
    <>
      <div className="panel-scroll">
        <h2 className="editor-title">
          Draft {position} of {total}
          {section && <span className="muted"> · § {section}</span>}
        </h2>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-question`}>
            Question
          </label>
          <textarea
            ref={questionField}
            id={`${id}-question`}
            className="text-input editor-text"
            rows={3}
            value={form.question}
            disabled={disabled}
            onKeyDown={leaveOnEscape}
            onChange={(event) => {
              onChange({ ...form, question: event.target.value });
            }}
          />
        </div>

        <fieldset className="panel-section option-fields">
          <legend className="field-label">
            Options · mark the correct {several ? 'ones' : 'one'}
          </legend>
          <label className="check-row">
            <input
              type="checkbox"
              checked={several}
              disabled={disabled}
              onChange={(event) => {
                setWantSeveral(event.target.checked);
                onChange(withSeveralAnswers(form, event.target.checked));
              }}
            />
            More than one correct answer
          </label>
          {form.options.map((option, index) => (
            <div key={option.id} className="option-field">
              <input
                type={several ? 'checkbox' : 'radio'}
                name={`${id}-correct`}
                aria-label={`Option ${String(index + 1)} is correct`}
                checked={form.correctOptionIds.includes(option.id)}
                disabled={disabled}
                onChange={(event) => {
                  markCorrect(option.id, event.target.checked);
                }}
              />
              <input
                type="text"
                className="text-input"
                aria-label={`Option ${String(index + 1)}`}
                value={option.text}
                disabled={disabled}
                onKeyDown={leaveOnEscape}
                onChange={(event) => {
                  onChange({
                    ...form,
                    options: form.options.map((entry) =>
                      entry.id === option.id ? { ...entry, text: event.target.value } : entry,
                    ),
                  });
                }}
              />
            </div>
          ))}
        </fieldset>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-explanation`}>
            Explanation
          </label>
          <textarea
            id={`${id}-explanation`}
            className="text-input editor-text"
            rows={4}
            value={form.explanation}
            disabled={disabled}
            onKeyDown={leaveOnEscape}
            onChange={(event) => {
              onChange({ ...form, explanation: event.target.value });
            }}
          />
        </div>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-excerpt`}>
            Source excerpt
          </label>
          <textarea
            id={`${id}-excerpt`}
            className="text-input editor-text excerpt"
            rows={3}
            value={form.source.excerpt}
            disabled={disabled}
            aria-describedby={draft.excerptFound ? undefined : `${id}-excerpt-flag`}
            onKeyDown={leaveOnEscape}
            onChange={(event) => {
              onChange({ ...form, source: { ...form.source, excerpt: event.target.value } });
            }}
          />
          {!draft.excerptFound && (
            <p id={`${id}-excerpt-flag`} className="hint left warning-text">
              This excerpt was not found in the captured text. Check the card against the page
              before keeping it.
            </p>
          )}
          {draft.similarTo && (
            <p className="hint left warning-text">
              Asks almost the same as “{draft.similarTo.question}”. Keep it only if it adds
              something.
            </p>
          )}
          {draft.quality?.verdict === 'weak' && (
            <div className="hint left warning-text">
              <p>The quality check found:</p>
              <ul className="quality-problems">
                {draft.quality.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
          {draft.quality?.verdict === 'ok' && (
            <p className="hint left">The quality check found no problem.</p>
          )}
        </div>
      </div>

      <div className="panel-footer editor-footer">
        {issues.length > 0 && (
          <div className="notice warning" role="alert">
            <p>This draft cannot be saved as it is:</p>
            <ul className="issue-list">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
        {dirty && (
          <div className="form-actions">
            <button
              type="button"
              className="button small primary"
              disabled={disabled}
              onClick={onSaveEdit}
            >
              Save changes
            </button>
            <button type="button" className="button small" disabled={disabled} onClick={onRevert}>
              Revert
            </button>
          </div>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="button small"
            aria-pressed={!isKept(draft)}
            disabled={disabled}
            onClick={() => {
              onDecide('discard');
            }}
          >
            Discard
          </button>
          <button
            type="button"
            className="button small"
            aria-pressed={isKept(draft)}
            disabled={disabled}
            onClick={() => {
              onDecide('keep');
            }}
          >
            Keep
          </button>
        </div>
        <p className="hint left">
          Shortcuts: J / K move between drafts · Space keeps or drops · E edits
        </p>
      </div>
    </>
  );
}

export function DraftsScreen({
  summary,
  banner,
  onChanged,
  onOpenCollection,
  onOpenCreate,
  unsavedEditRef,
}: DraftsScreenProps) {
  const [captures, setCaptures] = useState<CaptureSummary[] | null>(null);
  const [state, setState] = useState<DraftsState | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** The editor's working copy of the selected draft. */
  const [form, setForm] = useState<DraftCard | null>(null);
  const [dirty, setDirty] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [working, setWorking] = useState(false);
  const [regeneration, setRegeneration] = useState<Regeneration>('closed');
  const [adjustment, setAdjustment] = useState('');
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const questionField = useRef<HTMLTextAreaElement>(null);
  const adjustmentId = useId();

  /** Shows the drafts of a capture, with `draftId` (or the first one) in the editor. */
  const show = useCallback(
    (next: DraftsState, draftId: string | null) => {
      const draft = next.drafts.find((entry) => entry.id === draftId) ?? next.drafts[0] ?? null;
      unsavedEditRef.current = null;
      setState(next);
      setSelectedId(draft?.id ?? null);
      setForm(draft?.card ?? null);
      setDirty(false);
      setIssues([]);
    },
    [unsavedEditRef],
  );

  /** Reads the captures that have drafts and opens `captureId`, or the newest one. */
  const load = useCallback(
    async (captureId: string | null) => {
      try {
        const list = await call('drafts:list', null);
        setCaptures(list);
        const unsaved = unsavedEditRef.current;
        const wanted = captureId ?? unsaved?.captureId;
        const capture = list.find((entry) => entry.id === wanted) ?? list[0];
        if (!capture) {
          unsavedEditRef.current = null;
          setState(null);
          setSelectedId(null);
          setForm(null);
          setDirty(false);
          return;
        }
        const opened = await call('drafts:open', { captureId: capture.id });
        const edited =
          unsaved?.captureId === opened.captureId &&
          opened.drafts.some((draft) => draft.id === unsaved.draftId);
        if (!unsaved || !edited) {
          show(opened, null);
          return;
        }
        // Back from another section: the editor is as it was left, with the edit still to store.
        setState(opened);
        setSelectedId(unsaved.draftId);
        setForm(unsaved.card);
        setDirty(true);
        setIssues([]);
      } catch (caught) {
        setError(messageOf(caught));
      }
    },
    [show, unsavedEditRef],
  );

  useEffect(() => {
    void load(null);
  }, [load]);

  const selected = state?.drafts.find((draft) => draft.id === selectedId) ?? null;
  const keptCount = state ? state.drafts.filter(isKept).length : 0;
  const [checking, setChecking] = useState(false);
  const busy = working || checking || regeneration === 'running';

  /**
   * Stores what was typed in the editor. Gives the drafts as they are afterwards, or null when
   * the edit broke a rule of a card: the editor then says which, and nothing moves on.
   */
  const flush = async (): Promise<DraftsState | null> => {
    if (!state || !selected || !form || !dirty) return state;
    try {
      const result = await call('drafts:edit', {
        captureId: state.captureId,
        draftId: selected.id,
        card: form,
      });
      if (!result.ok) {
        setIssues(result.issues);
        return null;
      }
      unsavedEditRef.current = null;
      setState(result.state);
      setDirty(false);
      setIssues([]);
      return result.state;
    } catch (caught) {
      setError(messageOf(caught));
      return null;
    }
  };

  const select = async (draftId: string) => {
    if (draftId === selectedId || busy) return;
    const current = await flush();
    const draft = current?.drafts.find((entry) => entry.id === draftId);
    if (!draft) return;
    setSelectedId(draft.id);
    setForm(draft.card);
  };

  const decide = async (draft: Draft, decision: 'keep' | 'discard') => {
    if (!state || busy) return;
    // The tick moves at once; the answer of the main process then says how things are.
    setState({
      ...state,
      drafts: state.drafts.map((entry) => (entry.id === draft.id ? { ...entry, decision } : entry)),
    });
    try {
      // The working copy of the editor stays as it is: only the decision changes.
      setState(
        await call('drafts:decide', { captureId: state.captureId, draftId: draft.id, decision }),
      );
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
      setState(state);
    }
  };

  const save = async () => {
    if (!state || busy) return;
    setWorking(true);
    try {
      const current = await flush();
      if (!current) return;
      const result = await call('drafts:save', { captureId: current.captureId });
      const collection = summary.collections.find((entry) => entry.id === result.collectionId);
      setNotice({
        text: `${plural(result.savedCount, 'card', 'cards')} saved to ${collection?.name ?? 'the collection'}.`,
        collectionId: result.collectionId,
      });
      setError(null);
      onChanged();
      await load(null);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setWorking(false);
    }
  };

  const discardAll = async () => {
    if (!state || busy) return;
    setWorking(true);
    try {
      await call('drafts:discardAll', { captureId: state.captureId });
      setConfirmingDiscard(false);
      setNotice({ text: 'The drafts were discarded. Nothing was saved.', collectionId: null });
      setError(null);
      onChanged();
      await load(null);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setWorking(false);
    }
  };

  const checkQuality = async () => {
    if (!state || busy) return;
    setChecking(true);
    setNotice(null);
    try {
      // The check reads the stored drafts, so what was typed in the editor is stored first.
      const current = await flush();
      if (!current) return;
      const result = await call('drafts:checkQuality', { captureId: current.captureId });
      if (result.ok) {
        // Only the verdicts change: the editor keeps its draft and its working copy.
        setState(result.state);
        setError(null);
        setNotice({
          text:
            result.weakCount === 0
              ? `Checked ${plural(result.checkedCount, 'draft', 'drafts')}: no problem found.`
              : `Checked ${plural(result.checkedCount, 'draft', 'drafts')}: ${plural(result.weakCount, 'looks', 'look')} weak.`,
          collectionId: null,
        });
      } else if (result.kind !== 'cancelled') {
        setError(result.message);
      }
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setChecking(false);
    }
  };

  const regenerate = async () => {
    if (!state || busy) return;
    setRegeneration('running');
    setNotice(null);
    try {
      const result = await call('drafts:regenerate', {
        captureId: state.captureId,
        adjustment: adjustment.trim(),
      });
      if (result.ok) {
        show(result.state, null);
        setAdjustment('');
        setError(null);
        const left =
          result.rejectedCount > 0
            ? ` ${plural(result.rejectedCount, 'draft was', 'drafts were')} left out for breaking a rule of a card.`
            : '';
        setNotice({
          text: `${plural(result.state.drafts.length, 'new draft', 'new drafts')} from the same capture.${left}`,
          collectionId: null,
        });
        onChanged();
      } else if (result.kind !== 'cancelled') {
        setError(result.message);
      }
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setRegeneration('closed');
    }
  };

  const openCapture = async (captureId: string) => {
    if (busy || !(await flush())) return;
    setNotice(null);
    await load(captureId);
  };

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    // A key that is held down repeats: J and K may, but Space must not keep and drop in turns.
    if (event.repeat && event.key === ' ') {
      event.preventDefault();
      return;
    }
    if (!state || busy || event.ctrlKey || event.metaKey || event.altKey) return;
    if (isTyping(event.target)) return;
    const key = event.key.toLowerCase();
    const index = state.drafts.findIndex((draft) => draft.id === selectedId);
    if (key === 'j' || key === 'k') {
      const next = state.drafts[index + (key === 'j' ? 1 : -1)];
      if (next) void select(next.id);
      event.preventDefault();
    } else if (key === 'e') {
      questionField.current?.focus();
      event.preventDefault();
    } else if (event.key === ' ' && !usesSpace(event.target)) {
      if (selected) void decide(selected, isKept(selected) ? 'discard' : 'keep');
      event.preventDefault();
    }
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      onShortcut(event);
    };
    window.addEventListener('keydown', listener);
    return () => {
      window.removeEventListener('keydown', listener);
    };
  }, []);

  const messages = (
    <>
      {banner}
      {error && (
        <p className="banner warning" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="notice correct" role="status">
          {notice.text}{' '}
          {notice.collectionId !== null && (
            <button
              type="button"
              className="text-link inline"
              onClick={() => {
                if (notice.collectionId !== null) onOpenCollection(notice.collectionId);
              }}
            >
              Open the collection
            </button>
          )}
        </p>
      )}
    </>
  );

  if (!state || state.drafts.length === 0) {
    return (
      <main ref={focusOnMount} tabIndex={-1} className="work-area" aria-busy={captures === null}>
        {messages}
        <header className="work-header">
          <h1>Drafts</h1>
          <p className="muted">Cards drafted from a capture wait here for your approval.</p>
        </header>
        {captures !== null && (
          <div className="empty-state">
            <p>No drafts waiting.</p>
            <button type="button" className="text-link" onClick={onOpenCreate}>
              Capture a page or paste text in Create
            </button>
          </div>
        )}
      </main>
    );
  }

  const collection = summary.collections.find((entry) => entry.id === state.collectionId);
  const position = state.drafts.findIndex((draft) => draft.id === selectedId) + 1;
  const origin =
    state.url === null ? 'From pasted text' : `From the capture of ${state.title || state.url}`;

  return (
    <>
      <main ref={focusOnMount} tabIndex={-1} className="work-area">
        {messages}
        {captures !== null && captures.length > 1 && (
          <div className="capture-picker">
            <label className="field-label" htmlFor="drafts-capture">
              Capture
            </label>
            <select
              id="drafts-capture"
              className="text-input"
              value={state.captureId}
              disabled={busy}
              onChange={(event) => {
                void openCapture(event.target.value);
              }}
            >
              {captures.map((capture) => (
                <option key={capture.id} value={capture.id}>
                  {capture.title || capture.url || 'Pasted text'} ·{' '}
                  {plural(capture.draftCount, 'draft', 'drafts')}
                </option>
              ))}
            </select>
          </div>
        )}
        <header className="work-header drafts-header">
          <div className="drafts-heading">
            <h1>
              {plural(state.drafts.length, 'draft', 'drafts')}
              {collection && ` · ${collection.name}`}
            </h1>
            <p className="muted">{origin} · nothing is saved until you approve</p>
          </div>
          <div className="drafts-actions">
            <button
              type="button"
              className="button"
              disabled={busy}
              aria-busy={checking}
              title="Asks Claude to look for weak drafts. One more request with your API key."
              onClick={() => void checkQuality()}
            >
              {checking ? 'Checking…' : 'Check quality'}
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              aria-expanded={regeneration !== 'closed'}
              onClick={() => {
                setConfirmingDiscard(false);
                setRegeneration(regeneration === 'closed' ? 'asking' : 'closed');
              }}
            >
              Regenerate all
            </button>
            <button
              type="button"
              className="button"
              disabled={busy}
              aria-expanded={confirmingDiscard}
              onClick={() => {
                setRegeneration('closed');
                setConfirmingDiscard(!confirmingDiscard);
              }}
            >
              Discard all
            </button>
            <button
              type="button"
              className="button primary"
              disabled={busy || keptCount === 0}
              onClick={() => void save()}
            >
              Save {keptCount} to collection
            </button>
          </div>
        </header>

        {regeneration !== 'closed' && (
          <form
            className="card inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void regenerate();
            }}
          >
            <label className="field-label" htmlFor={adjustmentId}>
              What should change? (optional)
            </label>
            <input
              id={adjustmentId}
              type="text"
              className="text-input"
              maxLength={MAX_ADJUSTMENT_LENGTH}
              placeholder="For example: harder questions, more about limits and quotas"
              value={adjustment}
              disabled={regeneration === 'running'}
              onChange={(event) => {
                setAdjustment(event.target.value);
              }}
            />
            <p className="hint left">
              Drafts again from the same capture and replaces all{' '}
              {plural(state.drafts.length, 'draft', 'drafts')}, including your edits. This sends one
              more request with your API key.
            </p>
            <div className="form-actions">
              <button
                type="submit"
                className="button small primary"
                disabled={regeneration === 'running'}
              >
                {regeneration === 'running' ? 'Drafting…' : 'Regenerate'}
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  if (regeneration === 'running') void call('drafts:cancel', null);
                  else setRegeneration('closed');
                }}
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {confirmingDiscard && (
          <div className="card inline-form" role="group" aria-label="Discard all drafts">
            <p>
              Discard all {plural(state.drafts.length, 'draft', 'drafts')} and this capture? Nothing
              is saved to the collection.
            </p>
            <div className="form-actions">
              <button
                type="button"
                className="button small primary"
                disabled={busy}
                onClick={() => void discardAll()}
              >
                Discard them
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  setConfirmingDiscard(false);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <DraftTable
          drafts={state.drafts}
          selectedId={selectedId}
          disabled={busy}
          onSelect={(draftId) => void select(draftId)}
          onToggle={(draft) => void decide(draft, isKept(draft) ? 'discard' : 'keep')}
        />
      </main>
      <aside className="detail-panel capture-panel" aria-label="Draft">
        {selected && form && (
          <DraftEditor
            draft={selected}
            position={position}
            total={state.drafts.length}
            form={form}
            dirty={dirty}
            issues={issues}
            disabled={busy}
            questionField={questionField}
            onChange={(card) => {
              unsavedEditRef.current = { captureId: state.captureId, draftId: selected.id, card };
              setForm(card);
              setDirty(true);
            }}
            onSaveEdit={() => void flush()}
            onRevert={() => {
              unsavedEditRef.current = null;
              setForm(selected.card);
              setDirty(false);
              setIssues([]);
            }}
            onDecide={(decision) => void decide(selected, decision)}
          />
        )}
      </aside>
    </>
  );
}

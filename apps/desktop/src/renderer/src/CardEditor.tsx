// The editor of a saved card (F16, screen D6): question, options with the correct one, the
// explanation, where it came from (F12) and its tags. The rules of a card are core's: a save
// that breaks one comes back with the reason, and the card stays as it was.
import type { CollectionCard, DraftCard } from '@jade/core';
import { useId } from 'react';

import { CrossIcon } from './icons';

/** The working copy of the editor. Tags are text while they are typed: "caching, pricing". */
export interface CardForm {
  question: string;
  options: { id: string; text: string }[];
  correctOptionIds: string[];
  explanation: string;
  section: string;
  excerpt: string;
  tags: string;
}

export function formOf(entry: CollectionCard): CardForm {
  const { card } = entry;
  return {
    question: card.question,
    options: card.options.map((option) => ({ id: option.id, text: option.text })),
    correctOptionIds: [...card.correctOptionIds],
    explanation: card.explanation,
    section: card.source.section,
    excerpt: card.source.excerpt,
    tags: card.tags.join(', '),
  };
}

/** What the form says, as the content of a card. */
export function contentOf(form: CardForm): DraftCard {
  return {
    question: form.question.trim(),
    options: form.options.map((option) => ({ id: option.id, text: option.text.trim() })),
    correctOptionIds: form.correctOptionIds,
    explanation: form.explanation.trim(),
    source: { section: form.section.trim(), excerpt: form.excerpt.trim() },
    tags: [
      ...new Set(
        form.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter((tag) => tag !== ''),
      ),
    ],
  };
}

/** An id no option of the card has: the first free letter, as the drafts use them. */
function freeOptionId(options: readonly { id: string }[]): string {
  const taken = new Set(options.map((option) => option.id));
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    if (!taken.has(letter)) return letter;
  }
  return `o${String(options.length + 1)}`;
}

interface CardEditorProps {
  entry: CollectionCard;
  form: CardForm;
  dirty: boolean;
  issues: string[];
  disabled: boolean;
  optionRange: { min: number; max: number };
  confirmingDelete: boolean;
  onChange: (form: CardForm) => void;
  onSave: () => void;
  onRevert: () => void;
  onClose: () => void;
  onAskDelete: (asking: boolean) => void;
  onDelete: () => void;
  onOpenSource: () => void;
}

export function CardEditor({
  entry,
  form,
  dirty,
  issues,
  disabled,
  optionRange,
  confirmingDelete,
  onChange,
  onSave,
  onRevert,
  onClose,
  onAskDelete,
  onDelete,
  onOpenSource,
}: CardEditorProps) {
  const id = useId();
  // A card with several correct answers keeps check boxes; the usual card has one.
  const several = entry.card.correctOptionIds.length > 1;
  const url = entry.card.source.url;

  const markCorrect = (optionId: string, checked: boolean) => {
    if (!several) {
      onChange({ ...form, correctOptionIds: [optionId] });
      return;
    }
    const others = form.correctOptionIds.filter((value) => value !== optionId);
    onChange({ ...form, correctOptionIds: checked ? [...others, optionId] : others });
  };

  return (
    <form
      className="panel-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="panel-scroll">
        <div className="section-heading">
          <div>
            <h2 className="editor-title">Edit card</h2>
            <p className="muted">
              {entry.state === 'New' ? 'Not reviewed yet' : `Next review: ${entry.nextReview}`}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Close the editor"
            onClick={onClose}
          >
            <CrossIcon />
          </button>
        </div>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-question`}>
            Question
          </label>
          <textarea
            id={`${id}-question`}
            className="text-input editor-text"
            rows={3}
            value={form.question}
            disabled={disabled}
            onChange={(event) => {
              onChange({ ...form, question: event.target.value });
            }}
          />
        </div>

        <fieldset className="panel-section option-fields">
          <legend className="field-label">
            Options · mark the correct {several ? 'ones' : 'one'}
          </legend>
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
                onChange={(event) => {
                  onChange({
                    ...form,
                    options: form.options.map((value) =>
                      value.id === option.id ? { ...value, text: event.target.value } : value,
                    ),
                  });
                }}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove option ${String(index + 1)}`}
                disabled={disabled || form.options.length <= optionRange.min}
                onClick={() => {
                  onChange({
                    ...form,
                    options: form.options.filter((value) => value.id !== option.id),
                    correctOptionIds: form.correctOptionIds.filter((value) => value !== option.id),
                  });
                }}
              >
                <CrossIcon />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="text-link"
            disabled={disabled || form.options.length >= optionRange.max}
            onClick={() => {
              onChange({
                ...form,
                options: [...form.options, { id: freeOptionId(form.options), text: '' }],
              });
            }}
          >
            + Add option (max {optionRange.max})
          </button>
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
            onChange={(event) => {
              onChange({ ...form, explanation: event.target.value });
            }}
          />
        </div>

        <fieldset className="panel-section option-fields source-fields">
          <legend className="field-label">Source</legend>
          <label className="visually-hidden" htmlFor={`${id}-excerpt`}>
            Source excerpt
          </label>
          <textarea
            id={`${id}-excerpt`}
            className="text-input editor-text excerpt"
            rows={3}
            value={form.excerpt}
            disabled={disabled}
            onChange={(event) => {
              onChange({ ...form, excerpt: event.target.value });
            }}
          />
          <label className="visually-hidden" htmlFor={`${id}-section`}>
            Section of the page
          </label>
          <input
            id={`${id}-section`}
            type="text"
            className="text-input"
            placeholder="Section of the page"
            value={form.section}
            disabled={disabled}
            onChange={(event) => {
              onChange({ ...form, section: event.target.value });
            }}
          />
          {url === null ? (
            <p className="hint left">From pasted text: there is no page to open.</p>
          ) : (
            <button type="button" className="text-link" onClick={onOpenSource}>
              Open page{entry.card.source.section ? ` · § ${entry.card.source.section}` : ''}
            </button>
          )}
        </fieldset>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-tags`}>
            Tags
          </label>
          <input
            id={`${id}-tags`}
            type="text"
            className="text-input"
            placeholder="caching, pricing"
            aria-describedby={`${id}-tags-hint`}
            value={form.tags}
            disabled={disabled}
            onChange={(event) => {
              onChange({ ...form, tags: event.target.value });
            }}
          />
          <p id={`${id}-tags-hint`} className="hint left">
            Separate tags with commas.
          </p>
        </div>
      </div>

      <div className="panel-footer editor-footer">
        {issues.length > 0 && (
          <div className="notice warning" role="alert">
            <div>
              <p>This card cannot be saved as it is:</p>
              <ul className="issue-list">
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {confirmingDelete ? (
          <div role="group" aria-label="Delete this card" className="panel-section">
            <p>Delete this card? Its review history stops counting.</p>
            <div className="form-actions">
              <button
                type="button"
                className="button small primary"
                disabled={disabled}
                onClick={onDelete}
              >
                Delete card
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  onAskDelete(false);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="form-actions spread">
            <button
              type="button"
              className="button"
              disabled={disabled}
              onClick={() => {
                onAskDelete(true);
              }}
            >
              Delete
            </button>
            <span className="form-actions">
              {dirty && (
                <button type="button" className="button" disabled={disabled} onClick={onRevert}>
                  Revert
                </button>
              )}
              <button type="submit" className="button primary" disabled={disabled || !dirty}>
                Save changes
              </button>
            </span>
          </div>
        )}
      </div>
    </form>
  );
}

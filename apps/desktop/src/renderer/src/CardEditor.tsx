// The editor of a saved card (F16, screen D6): question, options with the correct one, the
// explanation, where it came from (F12) and its tags. The rules of a card are core's: a save
// that breaks one comes back with the reason, and the card stays as it was.
import {
  addOption,
  markCorrect,
  removeOption,
  withSeveralAnswers,
  type CardForm,
  getLocale,
  type Card,
  type CollectionCard,
} from '@jade/core';
import { useEffect, useId, useState } from 'react';

import { MediaFields } from './CardMedia';
import { CrossIcon, WarningIcon } from './icons';
import { t } from './i18n';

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
  onDismissSourceAlert: () => void;
  /** The media of the card changed (ADR 030). It is stored already, apart from the form. */
  onMediaSaved: (card: Card) => void;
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
  onDismissSourceAlert,
  onMediaSaved,
}: CardEditorProps) {
  const id = useId();
  // A card with several correct answers (F22) has check boxes; the usual card has one.
  const [wantSeveral, setWantSeveral] = useState(false);
  useEffect(() => {
    setWantSeveral(false);
  }, [entry.card.id]);
  const several = wantSeveral || form.correctOptionIds.length > 1;
  const url = entry.card.source.url;
  const m = t().cardEditor;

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
            <h2 className="editor-title">{m.title}</h2>
            <p className="muted">
              {entry.state === 'New' ? m.notReviewed : m.nextReview(entry.nextReview)}
            </p>
          </div>
          <button type="button" className="icon-button" aria-label={m.close} onClick={onClose}>
            <CrossIcon />
          </button>
        </div>

        {entry.sourceChanged && (
          <div className="notice warning source-changed" role="note">
            <WarningIcon />
            <span className="grow">
              {m.sourceChanged(
                entry.sourceChanged.pageTitle,
                new Date(entry.sourceChanged.detectedAt).toLocaleDateString(getLocale()),
              )}
            </span>
            <button type="button" className="button" onClick={onDismissSourceAlert}>
              {m.markChecked}
            </button>
          </div>
        )}

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-question`}>
            {m.question}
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
          <MediaFields
            card={entry.card}
            side="question"
            disabled={disabled}
            onSaved={onMediaSaved}
          />
        </div>

        <fieldset className="panel-section option-fields">
          <legend className="field-label">{m.options(several)}</legend>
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
            {m.several}
          </label>
          {form.options.map((option, index) => (
            <div key={option.id} className="option-field">
              <input
                type={several ? 'checkbox' : 'radio'}
                name={`${id}-correct`}
                aria-label={m.optionCorrect(index + 1)}
                checked={form.correctOptionIds.includes(option.id)}
                disabled={disabled}
                onChange={(event) => {
                  onChange(markCorrect(form, option.id, event.target.checked, several));
                }}
              />
              <input
                type="text"
                className="text-input"
                aria-label={m.option(index + 1)}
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
                aria-label={m.removeOption(index + 1)}
                disabled={disabled || form.options.length <= optionRange.min}
                onClick={() => {
                  onChange(removeOption(form, option.id));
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
              onChange(addOption(form));
            }}
          >
            {m.addOption(optionRange.max)}
          </button>
        </fieldset>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-explanation`}>
            {m.explanation}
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
          <MediaFields
            card={entry.card}
            side="explanation"
            disabled={disabled}
            onSaved={onMediaSaved}
          />
        </div>

        <fieldset className="panel-section option-fields source-fields">
          <legend className="field-label">{m.source}</legend>
          <label className="visually-hidden" htmlFor={`${id}-excerpt`}>
            {m.excerpt}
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
            {m.section}
          </label>
          <input
            id={`${id}-section`}
            type="text"
            className="text-input"
            placeholder={m.section}
            value={form.section}
            disabled={disabled}
            onChange={(event) => {
              onChange({ ...form, section: event.target.value });
            }}
          />
          {url === null ? (
            <p className="hint left">{m.pasted}</p>
          ) : (
            <button type="button" className="text-link" onClick={onOpenSource}>
              {m.openPage}
              {entry.card.source.section ? ` · § ${entry.card.source.section}` : ''}
            </button>
          )}
        </fieldset>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-tags`}>
            {m.tags}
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
            {m.tagsHint}
          </p>
        </div>
      </div>

      <div className="panel-footer editor-footer">
        {issues.length > 0 && (
          <div className="notice warning" role="alert">
            <div>
              <p>{m.cannotSave}</p>
              <ul className="issue-list">
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {confirmingDelete ? (
          <div role="group" aria-label={m.deleteGroup} className="panel-section">
            <p>{m.deleteAsk}</p>
            <div className="form-actions">
              <button
                type="button"
                className="button small primary"
                disabled={disabled}
                onClick={onDelete}
              >
                {m.deleteCard}
              </button>
              <button
                type="button"
                className="button small"
                onClick={() => {
                  onAskDelete(false);
                }}
              >
                {t().common.cancel}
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
              {t().common.delete}
            </button>
            <span className="form-actions">
              {dirty && (
                <button type="button" className="button" disabled={disabled} onClick={onRevert}>
                  {m.revert}
                </button>
              )}
              <button type="submit" className="button primary" disabled={disabled || !dirty}>
                {m.saveChanges}
              </button>
            </span>
          </div>
        )}
      </div>
    </form>
  );
}

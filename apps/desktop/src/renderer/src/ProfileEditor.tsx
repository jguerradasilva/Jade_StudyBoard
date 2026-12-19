// The generation profile of a collection (F3, screen D5): what is sent with every draft request
// for it. The rules of a profile are core's: a save that breaks one comes back with the reason.
import {
  choicesOf,
  DIFFICULTY_LABELS,
  EXPLANATION_LENGTH_LABELS,
  languageChoices,
  QUESTION_LENGTH_LABELS,
  QUESTION_STYLE_LABELS,
  tidyProfile,
  type GenerationProfile,
} from '@jade/core';
import { useId, useState } from 'react';

import type { CollectionDetails } from '../../shared/capture';
import { call, messageOf } from './api';
import { CrossIcon, WarningIcon } from './icons';

/** One choice out of a few, side by side. */
export function Segmented<Value extends string | number>({
  legend,
  value,
  choices,
  disabled,
  onChange,
}: {
  legend: string;
  value: Value;
  choices: [value: Value, label: string][];
  disabled: boolean;
  onChange: (value: Value) => void;
}) {
  const name = useId();
  return (
    <fieldset className="panel-section segmented">
      <legend className="field-label">{legend}</legend>
      <div className="segments">
        {choices.map(([choice, label]) => (
          <label key={choice} className="segment">
            <input
              type="radio"
              name={name}
              checked={choice === value}
              disabled={disabled}
              onChange={() => {
                onChange(choice);
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface ProfileEditorProps {
  details: CollectionDetails;
  /** How many options a card may have. */
  optionRange: { min: number; max: number };
  /** A profile that was being edited when the screen was left. */
  unsaved: GenerationProfile | null;
  /** The working copy changed. Null: there is nothing unsaved any more. */
  onUnsavedChange: (profile: GenerationProfile | null) => void;
  onSaved: (details: CollectionDetails) => void;
}

export function ProfileEditor({
  details,
  optionRange,
  unsaved,
  onUnsavedChange,
  onSaved,
}: ProfileEditorProps) {
  const id = useId();
  const [form, setForm] = useState<GenerationProfile>(unsaved ?? details.profile);
  const [dirty, setDirty] = useState(unsaved !== null);
  const [issues, setIssues] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const change = (next: GenerationProfile) => {
    setForm(next);
    setDirty(true);
    setSaved(false);
    onUnsavedChange(next);
  };

  const save = async () => {
    setSaving(true);
    setIssues([]);
    try {
      const result = await call('collections:updateProfile', {
        id: details.id,
        profile: tidyProfile(form),
      });
      if (!result.ok) {
        setIssues(result.issues);
        return;
      }
      setForm(result.collection.profile);
      setDirty(false);
      setSaved(true);
      onUnsavedChange(null);
      onSaved(result.collection);
    } catch (caught) {
      setIssues([messageOf(caught)]);
    } finally {
      setSaving(false);
    }
  };

  const languages = languageChoices(form.questionLanguage);
  const optionCounts = Array.from(
    { length: optionRange.max - optionRange.min + 1 },
    (_, index): [number, string] => [optionRange.min + index, String(optionRange.min + index)],
  );

  return (
    <form
      className="panel-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="panel-scroll">
        <div>
          <h2 className="editor-title">Generation profile</h2>
          <p className="muted">Sent with every draft request for this collection.</p>
        </div>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-style`}>
            Question style
          </label>
          <textarea
            id={`${id}-style`}
            className="text-input editor-text"
            rows={5}
            placeholder="For example: scenario questions, one paragraph of context, only one clearly correct option."
            value={form.styleInstructions}
            disabled={saving}
            onChange={(event) => {
              change({ ...form, styleInstructions: event.target.value });
            }}
          />
        </div>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-domains`}>
            Exam domains · one per line
          </label>
          <textarea
            id={`${id}-domains`}
            className="text-input editor-text"
            rows={3}
            placeholder="As the exam guide names them. Each drafted card is tagged with its domain."
            // Kept as typed, blank lines included; the save tidies it.
            value={(form.examDomains ?? []).join('\n')}
            disabled={saving}
            onChange={(event) => {
              change({ ...form, examDomains: event.target.value.split('\n') });
            }}
          />
        </div>

        <div className="panel-section">
          <div className="section-heading">
            <h3 className="field-label">Reference questions · {form.referenceQuestions.length}</h3>
            <button
              type="button"
              className="text-link"
              disabled={saving}
              onClick={() => {
                change({ ...form, referenceQuestions: [...form.referenceQuestions, ''] });
              }}
            >
              + Add
            </button>
          </div>
          {form.referenceQuestions.map((question, index) => (
            // The position is the identity: entries have no id and may repeat while typing.
            <div key={index} className="reference-question">
              <textarea
                className="text-input editor-text"
                rows={3}
                aria-label={`Reference question ${String(index + 1)}`}
                value={question}
                disabled={saving}
                onChange={(event) => {
                  change({
                    ...form,
                    referenceQuestions: form.referenceQuestions.map((entry, at) =>
                      at === index ? event.target.value : entry,
                    ),
                  });
                }}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove reference question ${String(index + 1)}`}
                disabled={saving}
                onClick={() => {
                  change({
                    ...form,
                    referenceQuestions: form.referenceQuestions.filter((_, at) => at !== index),
                  });
                }}
              >
                <CrossIcon />
              </button>
            </div>
          ))}
          <p className="notice warning">
            <WarningIcon />
            <span>Public practice questions or your own only. Never real exam questions.</span>
          </p>
        </div>

        <div className="panel-section">
          <label className="field-label" htmlFor={`${id}-language`}>
            Question language
          </label>
          <select
            id={`${id}-language`}
            className="text-input"
            value={form.questionLanguage}
            disabled={saving}
            onChange={(event) => {
              change({ ...form, questionLanguage: event.target.value });
            }}
          >
            {languages.map(([tag, name]) => (
              <option key={tag} value={tag}>
                {name}
              </option>
            ))}
          </select>
        </div>

        <Segmented
          legend="Default options"
          value={form.defaultOptionsPerCard}
          choices={optionCounts}
          disabled={saving}
          onChange={(defaultOptionsPerCard) => {
            change({ ...form, defaultOptionsPerCard });
          }}
        />
        <Segmented
          legend="Kind of question"
          value={form.questionStyle ?? 'direct'}
          choices={choicesOf(QUESTION_STYLE_LABELS)}
          disabled={saving}
          onChange={(questionStyle) => {
            change({ ...form, questionStyle });
          }}
        />
        <Segmented
          legend="Question length"
          value={form.questionLength}
          choices={choicesOf(QUESTION_LENGTH_LABELS)}
          disabled={saving}
          onChange={(questionLength) => {
            change({ ...form, questionLength });
          }}
        />
        <Segmented
          legend="Difficulty"
          value={form.difficulty}
          choices={choicesOf(DIFFICULTY_LABELS)}
          disabled={saving}
          onChange={(difficulty) => {
            change({ ...form, difficulty });
          }}
        />
        <Segmented
          legend="Explanation"
          value={form.explanationLength}
          choices={choicesOf(EXPLANATION_LENGTH_LABELS)}
          disabled={saving}
          onChange={(explanationLength) => {
            change({ ...form, explanationLength });
          }}
        />
      </div>

      <div className="panel-footer editor-footer">
        {issues.length > 0 && (
          <div className="notice warning" role="alert">
            <div>
              <p>This profile cannot be saved as it is:</p>
              <ul className="issue-list">
                {issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        <p className="hint left" role="status">
          {saved ? 'Profile saved.' : dirty ? 'You have changes that are not saved.' : ''}
        </p>
        <div className="form-actions">
          <button type="submit" className="button primary" disabled={saving || !dirty}>
            Save profile
          </button>
          {dirty && (
            <button
              type="button"
              className="button"
              disabled={saving}
              onClick={() => {
                setForm(details.profile);
                setDirty(false);
                setIssues([]);
                onUnsavedChange(null);
              }}
            >
              Revert
            </button>
          )}
        </div>
      </div>
    </form>
  );
}

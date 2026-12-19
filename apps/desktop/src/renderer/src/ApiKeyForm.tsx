import { useId, useState, type SubmitEvent } from 'react';

import { call, messageOf } from './api';
import { t } from './i18n';

interface ApiKeyFormProps {
  submitLabel: string;
  onSaved: () => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  wide?: boolean;
}

/**
 * Takes a key, has the main process check it with the API, and reports the outcome. The key
 * leaves this form only in that one call, and is dropped from memory as soon as it is saved.
 */
export function ApiKeyForm({ submitLabel, onSaved, onCancel, autoFocus, wide }: ApiKeyFormProps) {
  const id = useId();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await call('apiKey:save', { key });
      if (result.ok) {
        setKey('');
        onSaved();
      } else {
        setError(result.message);
      }
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="key-form" onSubmit={(event) => void submit(event)}>
      <label className="field-label" htmlFor={`${id}-key`}>
        {t().apiKeyForm.label}
      </label>
      <input
        id={`${id}-key`}
        className="text-input"
        type="password"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={key}
        disabled={busy}
        aria-invalid={error !== null}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => {
          setKey(event.target.value);
          setError(null);
        }}
      />
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className={wide ? 'form-actions stacked' : 'form-actions'}>
        <button
          type="submit"
          className={wide ? 'button primary large' : 'button primary'}
          disabled={busy}
        >
          {busy ? t().apiKeyForm.verifying : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="button" disabled={busy} onClick={onCancel}>
            {t().common.cancel}
          </button>
        )}
      </div>
    </form>
  );
}

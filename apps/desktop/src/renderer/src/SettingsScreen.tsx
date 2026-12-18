import { useState } from 'react';

import type { ApiKeyStatus } from '../../shared/ipc';
import { call, messageOf } from './api';
import { ApiKeyForm } from './ApiKeyForm';
import { CheckIcon, WarningIcon } from './icons';

interface SettingsScreenProps {
  keyStatus: ApiKeyStatus;
  onKeyChanged: () => void;
}

type TestResult = { ok: true } | { ok: false; message: string };

function describeKey(status: ApiKeyStatus): string {
  if (!status.hasKey) return 'No API key on this computer yet. Drafting cards needs one.';
  return status.storage === 'vault'
    ? 'Stored in the system keychain on this computer.'
    : 'Kept in memory until you close the app: this system has no keychain.';
}

function ApiKeySection({ keyStatus, onKeyChanged }: SettingsScreenProps) {
  const [replacing, setReplacing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const check = await call('apiKey:test', null);
      setResult(check.ok ? { ok: true } : { ok: false, message: check.message });
    } catch (caught) {
      setResult({ ok: false, message: messageOf(caught) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section className="card" aria-labelledby="api-key-heading">
      <h2 id="api-key-heading">Anthropic API key</h2>
      <p className="muted">{describeKey(keyStatus)}</p>

      {replacing ? (
        <ApiKeyForm
          submitLabel="Verify & save"
          autoFocus
          onCancel={() => {
            setReplacing(false);
          }}
          onSaved={() => {
            setReplacing(false);
            setResult({ ok: true });
            onKeyChanged();
          }}
        />
      ) : (
        <div className="form-actions">
          <button
            type="button"
            className="button"
            disabled={!keyStatus.hasKey || testing}
            onClick={() => void test()}
          >
            {testing ? 'Testing…' : 'Test key'}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              setReplacing(true);
              setResult(null);
            }}
          >
            {keyStatus.hasKey ? 'Replace key' : 'Add key'}
          </button>
        </div>
      )}

      {result && !replacing && (
        <p className={result.ok ? 'notice correct' : 'notice warning'} role="status">
          {result.ok ? <CheckIcon /> : <WarningIcon />}
          {result.ok ? 'The key works.' : result.message}
        </p>
      )}
    </section>
  );
}

/** Settings. For now the API key; model, reminder, export and sync arrive with their features. */
export function SettingsScreen(props: SettingsScreenProps) {
  return (
    <div className="settings">
      <ApiKeySection {...props} />
    </div>
  );
}

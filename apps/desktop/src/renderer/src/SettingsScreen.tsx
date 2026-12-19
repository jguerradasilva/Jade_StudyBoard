import { useEffect, useId, useState } from 'react';

import { describeSyncTime } from '@jade/core';

import type { ApiKeyStatus, PreferencesView, ReminderPreference } from '../../shared/ipc';
import { call, messageOf } from './api';
import { ApiKeyForm } from './ApiKeyForm';
import { CheckIcon, WarningIcon } from './icons';
import { ImportRefused } from './ImportRefused';
import { plural } from './text';
import type { useSync } from './useSync';

interface ApiKeyProps {
  keyStatus: ApiKeyStatus;
  onKeyChanged: () => void;
}

interface SettingsScreenProps extends ApiKeyProps {
  collections: readonly { id: string; name: string }[];
  sync: ReturnType<typeof useSync>;
  /** A collection was imported: the app shows it. */
  onImported: (collectionId: string) => void;
}

type TestResult = { ok: true } | { ok: false; message: string };

function describeKey(status: ApiKeyStatus): string {
  if (!status.hasKey) return 'No API key on this computer yet. Drafting cards needs one.';
  return status.storage === 'vault'
    ? 'Stored in the system keychain on this computer.'
    : 'Kept in memory until you close the app: this system has no keychain.';
}

const PLATFORM_NAMES = { desktop: 'computer', android: 'Android phone' } as const;

/** The sync folder, Sync now and the devices (F25, ADR 013). */
function SyncSection({ sync: { sync, problem, act } }: { sync: ReturnType<typeof useSync> }) {
  if (!sync) return null;
  const now = new Date();
  const others = sync.devices.filter((device) => !device.isThisDevice);
  return (
    <section className="card" aria-labelledby="sync-heading" aria-busy={sync.running}>
      <h2 id="sync-heading">Sync</h2>
      <p className="muted">
        Each device keeps its own sync file in a folder of your cloud drive and reads the files of
        the others, so collections, cards and reviews match everywhere. Choose the same folder on
        your phone.
      </p>
      <p>
        <strong>Sync folder: </strong>
        {sync.folder ?? 'none chosen'}
      </p>
      <div className="form-actions">
        <button
          type="button"
          className="button"
          disabled={sync.running}
          onClick={() => void act('sync:chooseFolder')}
        >
          {sync.folder === null ? 'Choose folder' : 'Change folder'}
        </button>
        {sync.folder !== null && (
          <>
            <button
              type="button"
              className="button primary"
              disabled={sync.running}
              onClick={() => void act('sync:now')}
            >
              {sync.running ? 'Syncing…' : 'Sync now'}
            </button>
            <button
              type="button"
              className="button"
              disabled={sync.running}
              onClick={() => void act('sync:stop')}
            >
              Stop syncing
            </button>
          </>
        )}
      </div>
      {sync.lastSync && (
        <p className={sync.lastSync.ok ? 'notice correct' : 'notice warning'} role="status">
          {sync.lastSync.ok ? <CheckIcon /> : <WarningIcon />}
          {`Last sync ${describeSyncTime(sync.lastSync.at, now)}. ${sync.lastSync.message}`}
        </p>
      )}
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
      {others.length > 0 && (
        <p className="muted">
          Other devices:{' '}
          {others
            .map(
              (device) =>
                `${device.name} (${PLATFORM_NAMES[device.platform]}${
                  device.lastSyncAt ? `, wrote ${describeSyncTime(device.lastSyncAt, now)}` : ''
                })`,
            )
            .join(', ')}
        </p>
      )}
    </section>
  );
}

function ApiKeySection({ keyStatus, onKeyChanged }: ApiKeyProps) {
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

/** With the API key, or through the Claude chat by copy and paste (ADR 022). */
function DraftViaSection({
  preferences,
  onChange,
}: {
  preferences: PreferencesView;
  onChange: (via: PreferencesView['draftVia']) => void;
}) {
  return (
    <section className="card" aria-labelledby="draft-via-heading">
      <h2 id="draft-via-heading">How Jade asks Claude</h2>
      <fieldset className="choice-list">
        <legend className="visually-hidden">How Jade asks Claude</legend>
        {preferences.vias.map((via) => (
          <label key={via.id} className="check-line">
            <input
              type="radio"
              name="draft-via"
              value={via.id}
              checked={preferences.draftVia === via.id}
              onChange={() => {
                onChange(via.id);
              }}
            />
            <span>{via.label}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted">
        {preferences.draftVia === 'chat'
          ? 'For each request Jade shows a prompt: paste it into a chat with Claude, then paste Claude’s answer back. No API key and no extra cost beyond your Claude plan. Images and screenshots are left out.'
          : 'Jade sends each request to the Claude API with your key. You pay Anthropic for what you use.'}
      </p>
    </section>
  );
}

function ModelSection({
  preferences,
  onChange,
}: {
  preferences: PreferencesView;
  onChange: (model: string) => void;
}) {
  return (
    <section className="card" aria-labelledby="model-heading">
      <h2 id="model-heading">Model</h2>
      <p className="muted">The model that drafts cards on this computer.</p>
      <fieldset className="choice-list">
        <legend className="visually-hidden">Model for drafting cards</legend>
        {preferences.models.map((model, index) => (
          <label key={model.id} className="check-line">
            <input
              type="radio"
              name="draft-model"
              value={model.id}
              checked={preferences.draftModel === model.id}
              onChange={() => {
                onChange(model.id);
              }}
            />
            <span>
              {model.label}
              {index === 0 ? ' (default)' : ''}
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}

function ReminderSection({
  reminder,
  onChange,
}: {
  reminder: ReminderPreference;
  onChange: (reminder: ReminderPreference) => void;
}) {
  const timeId = useId();
  return (
    <section className="card" aria-labelledby="reminder-heading">
      <h2 id="reminder-heading">Daily reminder</h2>
      <label className="check-line">
        <input
          type="checkbox"
          checked={reminder.enabled}
          onChange={(event) => {
            onChange({ ...reminder, enabled: event.target.checked });
          }}
        />
        <span>Remind me once a day when cards are waiting</span>
      </label>
      <div className="settings-field">
        <label htmlFor={timeId}>At</label>
        <input
          id={timeId}
          type="time"
          className="input"
          value={reminder.time}
          disabled={!reminder.enabled}
          onChange={(event) => {
            const time = event.target.value;
            if (/^\d{2}:\d{2}$/.test(time)) onChange({ ...reminder, time });
          }}
        />
      </div>
      <p className="muted">
        A system notification, shown while the app is open, minimized included.
      </p>
    </section>
  );
}

function TransferSection({
  collections,
  onImported,
}: Pick<SettingsScreenProps, 'collections' | 'onImported'>) {
  const selectId = useId();
  const [chosen, setChosen] = useState(collections[0]?.id ?? '');
  const [withReviews, setWithReviews] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const collectionId = collections.some((entry) => entry.id === chosen)
    ? chosen
    : (collections[0]?.id ?? '');

  const exportFile = async () => {
    if (collectionId === '') return;
    setBusy(true);
    setNotice(null);
    setProblem(null);
    try {
      const result = await call('collections:export', {
        id: collectionId,
        includeScheduling: withReviews,
      });
      if (!result.saved) return;
      setNotice(
        `Exported ${plural(result.cardCount, 'card', 'cards')}` +
          (withReviews ? ` and ${plural(result.reviewCount, 'review', 'reviews')}` : '') +
          ` to ${result.fileName}.`,
      );
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const importFile = async () => {
    setBusy(true);
    setNotice(null);
    setProblem(null);
    setIssues([]);
    try {
      const result = await call('collections:import', null);
      if (result.status === 'refused') setIssues(result.issues);
      if (result.status === 'imported') onImported(result.collectionId);
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="transfer-heading">
      <h2 id="transfer-heading">Export and import</h2>
      <p className="muted">
        A collection as a JSON file, with its generation profile. An import always adds a new
        collection.
      </p>
      {collections.length > 0 && (
        <form
          className="settings-field"
          aria-label="Export a collection"
          onSubmit={(event) => {
            event.preventDefault();
            void exportFile();
          }}
        >
          <label htmlFor={selectId}>Collection</label>
          <select
            id={selectId}
            className="input"
            value={collectionId}
            onChange={(event) => {
              setChosen(event.target.value);
            }}
          >
            {collections.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
          <label className="check-line">
            <input
              type="checkbox"
              checked={withReviews}
              onChange={(event) => {
                setWithReviews(event.target.checked);
              }}
            />
            <span>Include the review history</span>
          </label>
          <button type="submit" className="button" disabled={busy}>
            Export…
          </button>
        </form>
      )}
      <div className="form-actions">
        <button type="button" className="button" disabled={busy} onClick={() => void importFile()}>
          Import a collection…
        </button>
      </div>
      {notice && (
        <p className="notice correct" role="status">
          <CheckIcon />
          {notice}
        </p>
      )}
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
      <ImportRefused
        issues={issues}
        onClose={() => {
          setIssues([]);
        }}
      />
    </section>
  );
}

/** Settings (screen D4): sync, key, model, reminder, export and import. */
export function SettingsScreen(props: SettingsScreenProps) {
  const [preferences, setPreferences] = useState<PreferencesView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    call('preferences:get', null).then(
      (loaded) => {
        if (live) setPreferences(loaded);
      },
      (caught: unknown) => {
        if (live) setProblem(messageOf(caught));
      },
    );
    return () => {
      live = false;
    };
  }, []);

  /** Shows the change at once; the answer of the main process then has the last word. */
  const save = (shown: PreferencesView, request: Promise<PreferencesView>) => {
    const before = preferences;
    setProblem(null);
    setPreferences(shown);
    request.then(setPreferences, (caught: unknown) => {
      setPreferences(before);
      setProblem(messageOf(caught));
    });
  };

  return (
    <div className="settings">
      <SyncSection sync={props.sync} />
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
      {preferences && (
        <DraftViaSection
          preferences={preferences}
          onChange={(via) => {
            save(
              { ...preferences, draftVia: via },
              call('preferences:setDraftVia', { via }).finally(props.onKeyChanged),
            );
          }}
        />
      )}
      {preferences?.draftVia !== 'chat' && (
        <ApiKeySection keyStatus={props.keyStatus} onKeyChanged={props.onKeyChanged} />
      )}
      {preferences && (
        <>
          {preferences.draftVia === 'api' && (
            <ModelSection
              preferences={preferences}
              onChange={(model) => {
                save(
                  { ...preferences, draftModel: model },
                  call('preferences:setModel', { model }),
                );
              }}
            />
          )}
          <ReminderSection
            reminder={preferences.reminder}
            onChange={(reminder) => {
              save({ ...preferences, reminder }, call('preferences:setReminder', reminder));
            }}
          />
        </>
      )}
      <TransferSection collections={props.collections} onImported={props.onImported} />
    </div>
  );
}

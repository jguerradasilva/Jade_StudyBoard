import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { describeSyncTime, draftViaLabels, PROVIDER_NAMES } from '@jade/core';

import {
  KEY_LINKS,
  type ApiKeyStatus,
  type PreferencesView,
  type ReminderPreference,
} from '../../shared/ipc';
import { playAnswerSound } from './answerSound';
import { call, messageOf } from './api';
import { ApiKeyForm } from './ApiKeyForm';
import { CheckIcon, WarningIcon } from './icons';
import { ImportRefused } from './ImportRefused';
import { t } from './i18n';
import { LanguagePicker } from './LanguagePicker';
import type { useSync } from './useSync';

interface ApiKeyProps {
  keyStatus: ApiKeyStatus;
  onKeyChanged: () => void;
}

interface SettingsScreenProps extends ApiKeyProps {
  collections: readonly { id: string; name: string }[];
  sync: ReturnType<typeof useSync>;
  /** A collection was imported: the app shows it. */
  onImported: (collectionId: string, missingMedia: number) => void;
}

type TestResult = { ok: true } | { ok: false; message: string };

function describeKey(status: ApiKeyStatus): string {
  const m = t().settings;
  if (!status.hasKey) return m.keyMissing;
  return status.storage === 'vault' ? m.keyInVault : m.keyInMemory;
}

/** The sync folder, Sync now and the devices (F25, ADR 013). */
function SyncSection({ sync: { sync, problem, act } }: { sync: ReturnType<typeof useSync> }) {
  if (!sync) return null;
  const m = t().settings;
  const now = new Date();
  const others = sync.devices.filter((device) => !device.isThisDevice);
  return (
    <section className="card" aria-labelledby="sync-heading" aria-busy={sync.running}>
      <h2 id="sync-heading">{m.syncTitle}</h2>
      <p className="muted">{m.syncLead}</p>
      <p>
        <strong>{m.syncFolder}</strong>
        {sync.folder ?? m.noFolder}
      </p>
      <div className="form-actions">
        <button
          type="button"
          className="button"
          disabled={sync.running}
          onClick={() => void act('sync:chooseFolder')}
        >
          {sync.folder === null ? m.chooseFolder : m.changeFolder}
        </button>
        {sync.folder !== null && (
          <>
            <button
              type="button"
              className="button primary"
              disabled={sync.running}
              onClick={() => void act('sync:now')}
            >
              {sync.running ? m.syncing : m.syncNow}
            </button>
            <button
              type="button"
              className="button"
              disabled={sync.running}
              onClick={() => void act('sync:stop')}
            >
              {m.stopSync}
            </button>
          </>
        )}
      </div>
      {sync.lastSync && (
        <p className={sync.lastSync.ok ? 'notice correct' : 'notice warning'} role="status">
          {sync.lastSync.ok ? <CheckIcon /> : <WarningIcon />}
          {m.lastSync(describeSyncTime(sync.lastSync.at, now), sync.lastSync.message)}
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
          {m.otherDevices}{' '}
          {others
            .map(
              (device) =>
                `${device.name} (${m.platforms[device.platform]}${
                  device.lastSyncAt ? m.deviceWrote(describeSyncTime(device.lastSyncAt, now)) : ''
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

  const m = t().settings;
  return (
    <section className="card" aria-labelledby="api-key-heading">
      <h2 id="api-key-heading">{m.keyTitle(PROVIDER_NAMES[keyStatus.provider].company)}</h2>
      <p className="muted">{describeKey(keyStatus)}</p>
      <button
        type="button"
        className="text-link"
        onClick={() =>
          void call('links:open', { link: KEY_LINKS[keyStatus.provider] }).catch(() => undefined)
        }
      >
        {m.howToCreateKey}
      </button>

      {replacing ? (
        <ApiKeyForm
          submitLabel={m.verifySave}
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
            {testing ? m.testing : m.testKey}
          </button>
          <button
            type="button"
            className="button"
            onClick={() => {
              setReplacing(true);
              setResult(null);
            }}
          >
            {keyStatus.hasKey ? m.replaceKey : m.addKey}
          </button>
        </div>
      )}

      {result && !replacing && (
        <p className={result.ok ? 'notice correct' : 'notice warning'} role="status">
          {result.ok ? <CheckIcon /> : <WarningIcon />}
          {result.ok ? m.keyWorks : result.message}
        </p>
      )}
    </section>
  );
}

/** Who answers on this computer: Claude, ChatGPT or Gemini (ADR 028). */
function ProviderSection({
  preferences,
  onChange,
}: {
  preferences: PreferencesView;
  onChange: (provider: PreferencesView['provider']) => void;
}) {
  const m = t().settings;
  return (
    <section className="card" aria-labelledby="provider-heading">
      <h2 id="provider-heading">{m.providerTitle}</h2>
      <p className="muted">{m.providerLead}</p>
      <fieldset className="choice-list">
        <legend className="visually-hidden">{m.providerTitle}</legend>
        {preferences.providers.map((provider) => (
          <label key={provider.id} className="check-line">
            <input
              type="radio"
              name="provider"
              value={provider.id}
              checked={preferences.provider === provider.id}
              onChange={() => {
                onChange(provider.id);
              }}
            />
            <span>{m.providerChoice(provider.assistant, provider.company)}</span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}

/** The model of OpenAI or Gemini, picked from what the provider lists for the key (ADR 028). */
function ListedModelSection({
  preferences,
  hasKey,
  onChange,
}: {
  preferences: PreferencesView;
  hasKey: boolean;
  onChange: (model: string) => void;
}) {
  const m = t().settings;
  const selectId = useId();
  const [models, setModels] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = preferences.providerModel;

  const load = async () => {
    setLoading(true);
    setProblem(null);
    try {
      const list = await call('preferences:listModels', null);
      if (!list.ok) setProblem(list.message);
      else if (list.models.length === 0) setProblem(m.noModels);
      else setModels(list.models);
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setLoading(false);
    }
  };

  // A model chosen before and no longer listed stays on show, so the choice is not lost.
  const options =
    models && chosen !== null && !models.includes(chosen) ? [chosen, ...models] : models;
  return (
    <section className="card" aria-labelledby="model-heading">
      <h2 id="model-heading">{m.modelTitle}</h2>
      <p className="muted">{m.listedModelLead(PROVIDER_NAMES[preferences.provider].company)}</p>
      <p>{chosen === null ? m.modelNone : m.modelNow(chosen)}</p>
      {options ? (
        <div className="field-row">
          <label className="field-label" htmlFor={selectId}>
            {m.modelSelect}
          </label>
          <select
            id={selectId}
            className="text-input"
            value={chosen ?? ''}
            onChange={(event) => {
              if (event.target.value !== '') onChange(event.target.value);
            }}
          >
            {chosen === null && <option value="">{m.modelNone}</option>}
            {options.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="form-actions">
          <button
            type="button"
            className="button"
            disabled={!hasKey || loading}
            onClick={() => void load()}
          >
            {loading ? m.loadingModels : m.chooseModel}
          </button>
        </div>
      )}
      {!hasKey && <p className="muted">{m.modelNeedsKey}</p>}
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
      <p className="hint">{m.modelUntested}</p>
    </section>
  );
}

/** With the API key, or through the chat of the provider by copy and paste (ADR 022). */
function DraftViaSection({
  preferences,
  onChange,
}: {
  preferences: PreferencesView;
  onChange: (via: PreferencesView['draftVia']) => void;
}) {
  const m = t().settings;
  const labels = draftViaLabels(preferences.provider);
  const { company, assistant } = PROVIDER_NAMES[preferences.provider];
  return (
    <section className="card" aria-labelledby="draft-via-heading">
      <h2 id="draft-via-heading">{m.viaTitle(assistant)}</h2>
      <fieldset className="choice-list">
        <legend className="visually-hidden">{m.viaTitle(assistant)}</legend>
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
            <span>{labels[via.id]}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted">
        {preferences.draftVia === 'chat' ? m.viaChat(assistant) : m.viaApi(company)}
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
  const m = t().settings;
  return (
    <section className="card" aria-labelledby="model-heading">
      <h2 id="model-heading">{m.modelTitle}</h2>
      <p className="muted">{m.modelLead}</p>
      <fieldset className="choice-list">
        <legend className="visually-hidden">{m.modelLegend}</legend>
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
              {index === 0 ? m.defaultModel : ''}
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
  const m = t().settings;
  return (
    <section className="card" aria-labelledby="reminder-heading">
      <h2 id="reminder-heading">{m.reminderTitle}</h2>
      <label className="check-line">
        <input
          type="checkbox"
          checked={reminder.enabled}
          onChange={(event) => {
            onChange({ ...reminder, enabled: event.target.checked });
          }}
        />
        <span>{m.reminderCheck}</span>
      </label>
      <div className="settings-field">
        <label htmlFor={timeId}>{m.reminderAt}</label>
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
      <p className="muted">{m.reminderHint}</p>
    </section>
  );
}

function AnswerSoundsSection({
  enabled,
  onChange,
}: {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
}) {
  const m = t().settings;
  return (
    <section className="card" aria-labelledby="sounds-heading">
      <h2 id="sounds-heading">{m.soundsTitle}</h2>
      <label className="check-line">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
        />
        <span>{m.soundsCheck}</span>
      </label>
      <p className="muted">{m.soundsHint}</p>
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
        t().settings.exported(
          result.cardCount,
          withReviews ? result.reviewCount : null,
          result.fileName,
        ) +
          t().media.exportedWith(result.mediaCount, result.missingMedia) +
          (result.missingMedia > 0 ? ` ${t().media.exportMissing(result.missingMedia)}` : ''),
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
      if (result.status === 'imported') onImported(result.collectionId, result.missingMedia);
    } catch (caught) {
      setProblem(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const m = t().settings;
  return (
    <section className="card" aria-labelledby="transfer-heading">
      <h2 id="transfer-heading">{m.transferTitle}</h2>
      <p className="muted">{m.transferLead}</p>
      {collections.length > 0 && (
        <form
          className="settings-field"
          aria-label={m.exportForm}
          onSubmit={(event) => {
            event.preventDefault();
            void exportFile();
          }}
        >
          <label htmlFor={selectId}>{m.collection}</label>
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
            <span>{m.withReviews}</span>
          </label>
          <button type="submit" className="button" disabled={busy}>
            {m.export}
          </button>
        </form>
      )}
      <div className="form-actions">
        <button type="button" className="button" disabled={busy} onClick={() => void importFile()}>
          {m.import}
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

  const live = useRef(true);
  const reload = useCallback(() => {
    call('preferences:get', null).then(
      (loaded) => {
        if (live.current) setPreferences(loaded);
      },
      (caught: unknown) => {
        if (live.current) setProblem(messageOf(caught));
      },
    );
  }, []);
  useEffect(() => {
    live.current = true;
    reload();
    return () => {
      live.current = false;
    };
  }, [reload]);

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
      <section className="card" aria-labelledby="language-heading">
        <h2 id="language-heading" className="visually-hidden">
          {t().settings.languageTitle}
        </h2>
        <LanguagePicker showHint />
      </section>
      <SyncSection sync={props.sync} />
      {problem && (
        <p className="notice warning" role="alert">
          <WarningIcon />
          {problem}
        </p>
      )}
      {preferences && (
        <ProviderSection
          preferences={preferences}
          onChange={(provider) => {
            save(
              { ...preferences, provider, providerModel: null },
              call('preferences:setProvider', { provider }).finally(props.onKeyChanged),
            );
          }}
        />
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
        <ApiKeySection
          // Each provider has its own key: nothing typed for one is shown for another.
          key={props.keyStatus.provider}
          keyStatus={props.keyStatus}
          onKeyChanged={() => {
            props.onKeyChanged();
            // The first key of OpenAI or Gemini that works also picks a model.
            reload();
          }}
        />
      )}
      {preferences && (
        <>
          {preferences.draftVia === 'api' && preferences.provider !== 'anthropic' && (
            <ListedModelSection
              key={preferences.provider}
              preferences={preferences}
              hasKey={props.keyStatus.hasKey && props.keyStatus.provider === preferences.provider}
              onChange={(model) => {
                save(
                  { ...preferences, providerModel: model },
                  call('preferences:setProviderModel', { model }),
                );
              }}
            />
          )}
          {preferences.draftVia === 'api' && preferences.provider === 'anthropic' && (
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
          <AnswerSoundsSection
            enabled={preferences.answerSounds}
            onChange={(enabled) => {
              // Turning them on plays one, so the user hears what was switched on.
              if (enabled) playAnswerSound('correct');
              save(
                { ...preferences, answerSounds: enabled },
                call('preferences:setAnswerSounds', { enabled }),
              );
            }}
          />
        </>
      )}
      <TransferSection collections={props.collections} onImported={props.onImported} />
    </div>
  );
}

import type { ApiKeyStatus } from '../../shared/ipc';
import { call } from './api';
import { ApiKeyForm } from './ApiKeyForm';
import { CheckIcon, WarningIcon } from './icons';
import { t } from './i18n';
import { LanguagePicker } from './LanguagePicker';
import { Logo, Wordmark } from './Logo';

interface ApiKeySetupProps {
  storage: ApiKeyStatus['storage'];
  onDone: () => void;
}

/** The first run: asks for the user's own API key before anything else (F1). */
export function ApiKeySetup({ storage, onDone }: ApiKeySetupProps) {
  const later = () => {
    // The choice is remembered when the call works; either way the app opens now.
    void call('apiKey:postponeSetup', null).catch(() => undefined);
    onDone();
  };

  const chooseChat = () => {
    void call('preferences:setDraftVia', { via: 'chat' })
      .catch(() => undefined)
      .then(onDone);
  };

  const m = t().setup;
  return (
    <main className="setup">
      <div className="setup-card">
        <div className="brand">
          <span className="brand-mark">
            <Logo size={22} />
          </span>
          <Wordmark />
        </div>
        <LanguagePicker />
        <h1>{m.title}</h1>
        <p className="muted">{m.lead}</p>

        <ApiKeyForm submitLabel={m.verifyContinue} onSaved={onDone} autoFocus wide />
        <p className="hint">{m.testCall}</p>

        <button
          type="button"
          className="text-link"
          onClick={() => void call('links:open', { link: 'create-api-key' }).catch(() => undefined)}
        >
          {m.howToCreate}
        </button>

        <ul className="fact-list">
          {storage === 'vault' ? (
            <li>
              <CheckIcon />
              {m.inVault}
            </li>
          ) : (
            <li className="caution">
              <WarningIcon />
              {m.noVault}
            </li>
          )}
          <li>
            <CheckIcon />
            {m.noServer}
          </li>
          <li>
            <CheckIcon />
            {m.neverExported}
          </li>
        </ul>

        <div className="setup-alternative">
          <p className="muted">{m.noKeyHint}</p>
          <button type="button" className="button" onClick={chooseChat}>
            {m.useChat}
          </button>
        </div>

        <button type="button" className="link-button centered" onClick={later}>
          {m.later}
        </button>
      </div>
    </main>
  );
}

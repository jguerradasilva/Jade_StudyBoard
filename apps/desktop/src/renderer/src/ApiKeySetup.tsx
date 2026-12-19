import type { ApiKeyStatus } from '../../shared/ipc';
import { call } from './api';
import { ApiKeyForm } from './ApiKeyForm';
import { CheckIcon, WarningIcon } from './icons';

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

  return (
    <main className="setup">
      <div className="setup-card">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Jade Flashcards</span>
        </div>
        <h1>Connect your Anthropic API key</h1>
        <p className="muted">
          Jade drafts cards with Claude using your own key. You pay Anthropic directly for what you
          use.
        </p>

        <ApiKeyForm submitLabel="Verify & continue" onSaved={onDone} autoFocus wide />
        <p className="hint">One small test call checks the key before it is saved.</p>

        <button
          type="button"
          className="text-link"
          onClick={() => void call('links:open', { link: 'create-api-key' }).catch(() => undefined)}
        >
          How to create a key
        </button>

        <ul className="fact-list">
          {storage === 'vault' ? (
            <li>
              <CheckIcon />
              Stored only on this computer, in the system keychain.
            </li>
          ) : (
            <li className="caution">
              <WarningIcon />
              This system has no keychain, so the key is kept only until you close the app.
            </li>
          )}
          <li>
            <CheckIcon />
            No account and no Jade server: requests go straight to Anthropic.
          </li>
          <li>
            <CheckIcon />
            Never included in exports, backups or the sync file.
          </li>
        </ul>

        <div className="setup-alternative">
          <p className="muted">
            No API key? Use your Claude subscription instead: Jade gives you a prompt to paste into
            the Claude chat, and you paste Claude&apos;s answer back.
          </p>
          <button type="button" className="button" onClick={chooseChat}>
            Use the Claude chat instead
          </button>
        </div>

        <button type="button" className="link-button centered" onClick={later}>
          Set up later
        </button>
      </div>
    </main>
  );
}

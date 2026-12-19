// Shows the first-run key screen until a key is stored or the user chose "Later".
import { getDevicePreferences, getSetting, setDraftVia, setSetting } from '@jade/core';
import { useState, type ReactNode } from 'react';
import { z } from 'zod';

import { useDatabase } from '../../db/DatabaseProvider';
import { ApiKeySetup } from './ApiKeySetup';
import { useHasApiKey } from './useApiKey';

const KEY_SETUP_POSTPONED = 'mobile.apiKeySetupPostponed';

export function KeyGate({ children }: { children: ReactNode }) {
  const context = useDatabase();
  // As it was when the app opened: choosing another provider in Settings does not bring the
  // first-run screen back.
  const [provider] = useState(() => getDevicePreferences(context).provider);
  const { hasKey, refresh } = useHasApiKey(provider);
  const [postponed, setPostponed] = useState(
    () => getSetting(context, KEY_SETUP_POSTPONED, z.boolean()) ?? false,
  );
  const [inChat, setInChat] = useState(() => getDevicePreferences(context).draftVia === 'chat');
  if (hasKey === null) return null;
  // In the chat mode no key is needed (ADR 022).
  if (!hasKey && !postponed && !inChat) {
    return (
      <ApiKeySetup
        provider={provider}
        onDone={refresh}
        onUseChat={() => {
          setInChat(setDraftVia(context, 'chat').draftVia === 'chat');
        }}
        onLater={() => {
          setSetting(context, KEY_SETUP_POSTPONED, true);
          setPostponed(true);
        }}
      />
    );
  }
  return children;
}

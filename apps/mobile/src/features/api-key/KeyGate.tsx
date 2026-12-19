// Shows the first-run key screen until a key is stored or the user chose "Later".
import { getSetting, setSetting } from '@jade/core';
import { useState, type ReactNode } from 'react';
import { z } from 'zod';

import { useDatabase } from '../../db/DatabaseProvider';
import { ApiKeySetup } from './ApiKeySetup';
import { useHasApiKey } from './useApiKey';

const KEY_SETUP_POSTPONED = 'mobile.apiKeySetupPostponed';

export function KeyGate({ children }: { children: ReactNode }) {
  const context = useDatabase();
  const { hasKey, refresh } = useHasApiKey();
  const [postponed, setPostponed] = useState(
    () => getSetting(context, KEY_SETUP_POSTPONED, z.boolean()) ?? false,
  );
  if (hasKey === null) return null;
  if (!hasKey && !postponed) {
    return (
      <ApiKeySetup
        onDone={refresh}
        onLater={() => {
          setSetting(context, KEY_SETUP_POSTPONED, true);
          setPostponed(true);
        }}
      />
    );
  }
  return children;
}

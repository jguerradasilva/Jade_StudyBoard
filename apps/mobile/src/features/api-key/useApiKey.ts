import { useCallback, useEffect, useState } from 'react';

import { keyVault } from '../../platform/key-vault';

/** Whether a key is stored. Null while the Keystore is being read. */
export function useHasApiKey(): { hasKey: boolean | null; refresh: () => void } {
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const refresh = useCallback(() => {
    keyVault.read().then(
      (key) => {
        setHasKey(key !== null);
      },
      () => {
        setHasKey(false);
      },
    );
  }, []);
  useEffect(refresh, [refresh]);
  return { hasKey, refresh };
}

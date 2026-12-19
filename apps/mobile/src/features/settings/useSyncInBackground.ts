import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useAppData } from '../../db/DatabaseProvider';

/**
 * Syncs when the app opens, when it comes back to the front and when it goes to the background
 * (F25, ADR 013). Without a folder nothing runs.
 */
export function useSyncInBackground(): void {
  const { syncer } = useAppData();
  useEffect(() => {
    const run = () => {
      // The outcome is recorded for the Settings screen; nothing to do with it here.
      syncer.run().catch(() => undefined);
    };
    run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' || state === 'active') run();
    });
    return () => {
      subscription.remove();
    };
  }, [syncer]);
}

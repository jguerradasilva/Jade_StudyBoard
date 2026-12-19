import type { DbContext } from '@jade/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import { onDataChanged } from './changes';

import { useDatabase } from './DatabaseProvider';

/**
 * Reads from core each time the screen comes into view, so a change made on another screen
 * shows when the user comes back, and after a sync. Core's reads are synchronous.
 */
export function useCoreQuery<T>(read: (context: DbContext) => T): {
  value: T;
  refresh: () => void;
} {
  const context = useDatabase();
  const [value, setValue] = useState(() => read(context));
  const refresh = useCallback(() => {
    setValue(read(context));
  }, [context, read]);
  useFocusEffect(refresh);
  useEffect(() => onDataChanged(refresh), [refresh]);
  return { value, refresh };
}

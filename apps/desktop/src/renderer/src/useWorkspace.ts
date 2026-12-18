import type { WorkspaceSummary } from '@jade/core';
import { useCallback, useEffect, useState } from 'react';

import { call, messageOf } from './api';

export interface Workspace {
  /** Null until the first answer arrives. */
  summary: WorkspaceSummary | null;
  error: string | null;
  refresh: () => Promise<void>;
}

/** The numbers of the sidebar. They are read again when the window gets the focus back. */
export function useWorkspace(): Workspace {
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSummary(await call('workspace:summary', null));
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  return { summary, error, refresh };
}

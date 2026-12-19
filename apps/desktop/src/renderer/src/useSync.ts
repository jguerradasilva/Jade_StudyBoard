import { useCallback, useEffect, useState } from 'react';

import type { SyncView } from '../../shared/ipc';
import { call, messageOf } from './api';

/**
 * The sync status of this computer (F25). It follows the syncs the main process runs on its own
 * (on open, on close) and calls `onSynced` after each, so the screens show the merged data.
 */
export function useSync(onSynced: () => void) {
  const [sync, setSync] = useState<SyncView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    call('sync:status', null).then(
      (status) => {
        if (live) setSync(status);
      },
      (caught: unknown) => {
        if (live) setProblem(messageOf(caught));
      },
    );
    const stop = window.jade.on('sync:changed', (status) => {
      setSync(status);
      onSynced();
    });
    return () => {
      live = false;
      stop();
    };
  }, [onSynced]);

  /** Runs one action of the sync and shows its answer; shows `running` meanwhile. */
  const act = useCallback(async (channel: 'sync:now' | 'sync:chooseFolder' | 'sync:stop') => {
    setProblem(null);
    if (channel === 'sync:now') setSync((now) => (now ? { ...now, running: true } : now));
    try {
      setSync(await call(channel, null));
    } catch (caught) {
      setProblem(messageOf(caught));
      setSync(await call('sync:status', null).catch(() => null));
    }
  }, []);

  return { sync, problem, act };
}

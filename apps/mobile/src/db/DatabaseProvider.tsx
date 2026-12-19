// Opens the database once and hands its context to every screen. A failure to open is shown
// instead of the app: nothing works without the data.
import { DatabaseTooNewError, type DbContext } from '@jade/core';
import { createContext, useContext, useState, type ReactNode } from 'react';

import { Message } from '../ui/Message';
import { readOrCreateDeviceId } from '../platform/device';
import { openAppDatabase } from './open';

export interface AppData {
  context: DbContext;
  /** The id of this device, recorded on every review. */
  deviceId: string;
}

const DatabaseContext = createContext<AppData | null>(null);

type Opened = { ok: true; data: AppData } | { ok: false; message: string };

function open(): Opened {
  try {
    const { context } = openAppDatabase();
    const deviceId = readOrCreateDeviceId(() => context.ids.next('device'));
    return { ok: true, data: { context, deviceId } };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof DatabaseTooNewError
          ? 'Your data was saved by a newer version of Jade Flashcards. Update the app and try again.'
          : 'The database could not be opened. Your data was not changed.',
    };
  }
}

export function DatabaseProvider({ children }: { children: ReactNode }) {
  const [opened] = useState(open);
  if (!opened.ok)
    return <Message title="Jade Flashcards cannot open your data" body={opened.message} />;
  return <DatabaseContext.Provider value={opened.data}>{children}</DatabaseContext.Provider>;
}

export function useAppData(): AppData {
  const data = useContext(DatabaseContext);
  if (!data) throw new Error('useAppData is used outside DatabaseProvider');
  return data;
}

export function useDatabase(): DbContext {
  return useAppData().context;
}

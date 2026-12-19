// Opens the database once and hands its context to every screen. A failure to open is shown
// instead of the app: nothing works without the data.
import { DatabaseTooNewError, type DbContext } from '@jade/core';
import { createContext, useContext, useState, type ReactNode } from 'react';

import { Message } from '../ui/Message';
import { openAppDatabase } from './open';

const DatabaseContext = createContext<DbContext | null>(null);

type Opened = { ok: true; context: DbContext } | { ok: false; message: string };

function open(): Opened {
  try {
    return { ok: true, context: openAppDatabase().context };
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
  return <DatabaseContext.Provider value={opened.context}>{children}</DatabaseContext.Provider>;
}

export function useDatabase(): DbContext {
  const context = useContext(DatabaseContext);
  if (!context) throw new Error('useDatabase is used outside DatabaseProvider');
  return context;
}

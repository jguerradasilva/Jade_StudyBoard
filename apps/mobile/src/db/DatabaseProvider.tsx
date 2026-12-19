// Opens the database once and hands its context to every screen. A failure to open is shown
// instead of the app: nothing works without the data.
import {
  createChatRelayQueue,
  createDrafter,
  type ChatRelayQueue,
  createFolderSyncer,
  DatabaseTooNewError,
  type DbContext,
  type Drafter,
  type FolderSyncer,
} from '@jade/core';
import { createContext, useContext, useState, type ReactNode } from 'react';

import { Message } from '../ui/Message';
import { createClaudeApi } from '../platform/claude';
import { readOrCreateDeviceId } from '../platform/device';
import { keyVault } from '../platform/key-vault';
import { describeSyncError, syncAccess } from '../platform/sync-folder';
import { notifyDataChanged } from './changes';
import { openAppDatabase } from './open';

export interface AppData {
  context: DbContext;
  /** The id of this device, recorded on every review. */
  deviceId: string;
  /** Draft requests, one at a time, with the key from the vault (core's drafter). */
  drafter: Drafter;
  /** Syncs with the folder the user chose (F25). */
  syncer: FolderSyncer;
  /** The prompt waiting for the Claude chat, in the chat mode (ADR 022). */
  chat: ChatRelayQueue;
}

const DatabaseContext = createContext<AppData | null>(null);

type Opened = { ok: true; data: AppData } | { ok: false; message: string };

function open(): Opened {
  try {
    const { context } = openAppDatabase();
    const deviceId = readOrCreateDeviceId(() => context.ids.next('device'));
    const chat = createChatRelayQueue();
    const drafter = createDrafter({
      context,
      readKey: () => keyVault.read(),
      createClaudeApi,
      chat,
    });
    const syncer = createFolderSyncer({
      context,
      device: { id: deviceId, name: 'Android phone', platform: 'android' },
      access: syncAccess,
      describeError: describeSyncError,
      onSynced: notifyDataChanged,
    });
    return { ok: true, data: { context, deviceId, drafter, syncer, chat } };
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

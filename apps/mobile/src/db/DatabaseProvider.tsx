// Opens the database once and hands its context to every screen. A failure to open is shown
// instead of the app: nothing works without the data.
import {
  createChatRelayQueue,
  createDrafter,
  type ChatRelayQueue,
  createFolderSyncer,
  createPomodoroTimer,
  type PomodoroTimer,
  DatabaseTooNewError,
  getDevicePreferences,
  PROVIDER_NAMES,
  interfaceLanguage,
  resolveLocale,
  setLocale,
  sweepMediaFiles,
  type DbContext,
  type Drafter,
  type FolderSyncer,
} from '@jade/core';
import { createContext, useContext, useState, type ReactNode } from 'react';

import { Message } from '../ui/Message';
import { createClaudeApi } from '../platform/claude';
import { readOrCreateDeviceId } from '../platform/device';
import { keyVaultOf } from '../platform/key-vault';
import { mediaStore } from '../platform/media-store';
import { describeSyncError, syncAccess, syncMediaAccess } from '../platform/sync-folder';
import { notifyDataChanged } from './changes';
import { openAppDatabase } from './open';
import { systemLanguageTag, t, useT } from '../i18n';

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
  /** The Pomodoro timer of this phone (ADR 025). It outlives every screen. */
  pomodoro: PomodoroTimer;
}

const DatabaseContext = createContext<AppData | null>(null);

type Opened = { ok: true; data: AppData } | { ok: false; message: string };

function open(): Opened {
  const systemTag = systemLanguageTag();
  setLocale(resolveLocale(systemTag));
  try {
    const { context } = openAppDatabase();
    setLocale(interfaceLanguage(context, systemTag));
    const deviceId = readOrCreateDeviceId(() => context.ids.next('device'));
    const chat = createChatRelayQueue({
      assistant: () => PROVIDER_NAMES[getDevicePreferences(context).provider].assistant,
    });
    const drafter = createDrafter({
      context,
      readKey: (provider) => keyVaultOf(provider).read(),
      createClaudeApi,
      chat,
    });
    const syncer = createFolderSyncer({
      context,
      device: { id: deviceId, name: 'Android phone', platform: 'android' },
      access: syncAccess,
      media: { access: syncMediaAccess, store: mediaStore },
      describeError: describeSyncError,
      onSynced: notifyDataChanged,
    });
    const pomodoro = createPomodoroTimer({ context, deviceId });
    // Media files no card names any more go, now that nothing is being attached (ADR 030).
    void sweepMediaFiles(context, mediaStore).catch(() => undefined);
    return { ok: true, data: { context, deviceId, drafter, syncer, chat, pomodoro } };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof DatabaseTooNewError ? t().database.tooNew : t().database.failed,
    };
  }
}

export function DatabaseProvider({ children }: { children: ReactNode }) {
  const [opened] = useState(open);
  const text = useT();
  if (!opened.ok) return <Message title={text.database.cannotOpen} body={opened.message} />;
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

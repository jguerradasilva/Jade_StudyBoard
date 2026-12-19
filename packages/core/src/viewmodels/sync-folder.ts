// Sync through a folder the user's cloud drive keeps in step (F25, ADR 013). Each device writes
// only its own file in the folder and reads every other sync file there, so no device ever
// overwrites what another wrote. Both apps list the folder, hand the texts here, and write back
// the one text this returns: the rules and the messages are the same on both.
import { asc } from 'drizzle-orm';
import { z } from 'zod';

import type { DbContext } from '../db/database';
import { getSetting, setSetting } from '../db/repositories/settings';
import { devices } from '../db/schema';
import { deviceIdSchema } from '../schema/ids';
import type { DevicePlatform, SyncFileProblem } from '../sync/file';
import type { SyncCounts } from '../sync/merge';
import { syncWithFile, type ThisDevice } from '../sync/store';

const KEY_FOLDER = 'device.syncFolder';
const KEY_LAST_SYNC = 'device.lastSync';

/** The largest sync file read. A file this large is far beyond MVP use and is skipped. */
export const MAX_SYNC_FILE_BYTES = 64 * 1024 * 1024;

const SYNC_FILE_NAME = /^jade-sync-.*\.json$/i;

/** The file this device writes in the sync folder. */
export function syncFileName(deviceId: string): string {
  return `jade-sync-${deviceIdSchema.parse(deviceId)}.json`;
}

/**
 * Whether a file of the folder is read as a sync file. Copies the cloud provider makes on a
 * conflict ("jade-sync-device_… (1).json") are read too: the merge takes what they add.
 */
export function isSyncFileName(name: string): boolean {
  return SYNC_FILE_NAME.test(name);
}

export interface SyncFolderFile {
  name: string;
  text: string;
}

export interface LastSync {
  at: string;
  ok: boolean;
  /** A sentence for the user: what changed, or why nothing was written. */
  message: string;
}

const lastSyncSchema = z.strictObject({ at: z.string(), ok: z.boolean(), message: z.string() });

export interface SyncDeviceView {
  id: string;
  name: string;
  platform: DevicePlatform;
  lastSyncAt: string | null;
  isThisDevice: boolean;
}

export interface SyncStatus {
  /** Where this device syncs: a path on the desktop, a folder address on Android. */
  folder: string | null;
  lastSync: LastSync | null;
  /** Devices that took part in the sync, this one first. */
  devices: SyncDeviceView[];
}

export function getSyncFolder(context: DbContext): string | null {
  return getSetting(context, KEY_FOLDER, z.string().min(1));
}

/** Null stops syncing on this device. The folder and its files stay as they are. */
export function setSyncFolder(context: DbContext, folder: string | null): void {
  setSetting(context, KEY_FOLDER, folder ?? '');
  if (folder === null) setSetting(context, KEY_LAST_SYNC, false);
}

export function getSyncStatus(context: DbContext, thisDeviceId: string): SyncStatus {
  const folder = getSyncFolder(context);
  const known = context.db.select().from(devices).orderBy(asc(devices.createdAt)).all();
  const list = known
    .filter((device) => device.deletedAt === null)
    .map((device) => ({
      id: device.id,
      name: device.name,
      platform: device.platform,
      lastSyncAt: device.lastSyncAt,
      isThisDevice: device.id === thisDeviceId,
    }))
    .sort((a, b) => Number(b.isThisDevice) - Number(a.isThisDevice));
  return {
    folder,
    lastSync: folder === null ? null : getSetting(context, KEY_LAST_SYNC, lastSyncSchema),
    devices: list,
  };
}

/** Records a sync that could not run, for example because the folder could not be read. */
export function recordSyncFailure(context: DbContext, message: string): void {
  setSetting(context, KEY_LAST_SYNC, { at: context.clock.now().toISOString(), ok: false, message });
}

export type FolderSyncResult =
  | {
      ok: true;
      /** The text to write to `fileName` in the folder, or null when nothing changed. */
      write: { fileName: string; text: string } | null;
      message: string;
      pulled: SyncCounts;
      sent: SyncCounts;
    }
  | { ok: false; message: string; issues: string[] };

const KIND_WORDS: Record<keyof SyncCounts, [string, string]> = {
  collections: ['collection', 'collections'],
  sources: ['source', 'sources'],
  cards: ['card', 'cards'],
  reviewLogs: ['review', 'reviews'],
  devices: ['device', 'devices'],
};

function describeCounts(counts: SyncCounts): string | null {
  const parts = (Object.keys(KIND_WORDS) as (keyof SyncCounts)[])
    .filter((kind) => kind !== 'devices' && kind !== 'sources' && counts[kind] > 0)
    .map((kind) => {
      const [one, many] = KIND_WORDS[kind];
      return `${String(counts[kind])} ${counts[kind] === 1 ? one : many}`;
    });
  return parts.length === 0 ? null : parts.join(', ');
}

const PROBLEM_SENTENCES: Record<SyncFileProblem | 'contains-api-key', string> = {
  'not-json': 'The sync file of this device is damaged, so nothing was synced or written.',
  'newer-version':
    'The sync file was written by a newer version of Jade Flashcards. Update the app on this device to sync.',
  invalid: 'The sync file of this device is not valid, so nothing was synced or written.',
  'contains-api-key':
    'Something in your collections looks like an API key, so the sync file was not written.',
};

/**
 * One sync with the files of the folder. Files that are not sync files, or larger than
 * `MAX_SYNC_FILE_BYTES`, should be left out by the caller; any that come anyway are ignored here.
 * Records the outcome for `getSyncStatus`.
 */
export function syncFolder(
  context: DbContext,
  input: { device: ThisDevice; files: readonly SyncFolderFile[] },
): FolderSyncResult {
  const own = syncFileName(input.device.id);
  const files = input.files.filter((file) => isSyncFileName(file.name));
  const target = files.find((file) => file.name.toLowerCase() === own.toLowerCase()) ?? null;
  const others = files.filter((file) => file !== target);

  const result = syncWithFile(context, {
    target: target?.text ?? null,
    others,
    device: input.device,
  });
  const at = context.clock.now().toISOString();

  if (!result.ok) {
    const message = PROBLEM_SENTENCES[result.reason];
    setSetting(context, KEY_LAST_SYNC, { at, ok: false, message });
    return { ok: false, message, issues: result.issues };
  }

  const pulled = describeCounts(result.pulled);
  const pushed = describeCounts(result.sent);
  const sentences = [
    pulled === null ? null : `Received ${pulled}.`,
    pushed === null ? null : `Sent ${pushed}.`,
    pulled === null && pushed === null ? 'Everything was already in sync.' : null,
    result.skipped.length > 0
      ? `${String(result.skipped.length)} ${
          result.skipped.length === 1 ? 'file was' : 'files were'
        } skipped: ${result.skipped.map((entry) => entry.name).join(', ')}.`
      : null,
  ].filter((sentence): sentence is string => sentence !== null);
  const message = sentences.join(' ');
  setSetting(context, KEY_LAST_SYNC, { at, ok: true, message });
  return {
    ok: true,
    write: result.fileText === null ? null : { fileName: own, text: result.fileText },
    message,
    pulled: result.pulled,
    sent: result.sent,
  };
}

/** The file access of the platform, for one folder. Core never touches files itself. */
export interface SyncFolderAccess {
  /** The sync files of the folder (see `isSyncFileName`), each at most `MAX_SYNC_FILE_BYTES`. */
  list: (folder: string) => Promise<SyncFolderFile[]>;
  /** Replaces the file at once: readers see the old text or the new, never a part. */
  write: (folder: string, fileName: string, text: string) => Promise<void>;
}

export interface FolderSyncer {
  status: () => SyncStatus & { running: boolean };
  /**
   * Syncs with the folder when one is set. A call while a sync runs waits for that one and
   * does not start another.
   */
  run: () => Promise<SyncStatus & { running: boolean }>;
}

/** Runs the syncs of one device: one at a time, with the outcome recorded for the status. */
export function createFolderSyncer(options: {
  context: DbContext;
  device: ThisDevice;
  access: SyncFolderAccess;
  /** Says why the folder could not be read or written, in a sentence for the user. */
  describeError: (error: unknown) => string;
  /** Called after each sync, so the interface can show the new data. */
  onSynced?: () => void;
}): FolderSyncer {
  const { context, device, access, describeError } = options;
  let running: Promise<void> | null = null;

  const status = () => ({ ...getSyncStatus(context, device.id), running: running !== null });

  /** One sync; false when there was nothing to do. */
  const once = async (): Promise<boolean> => {
    const folder = getSyncFolder(context);
    if (folder === null) return false;
    try {
      const files = await access.list(folder);
      // The folder may have been changed or forgotten while it was read.
      if (getSyncFolder(context) !== folder) return false;
      const result = syncFolder(context, { device, files });
      if (result.ok && result.write) {
        await access.write(folder, result.write.fileName, result.write.text);
      }
    } catch (error) {
      recordSyncFailure(context, describeError(error));
    }
    return true;
  };

  return {
    status,
    run: async () => {
      running ??= once().then(
        (synced) => {
          running = null;
          // After clearing the running state, so a status read in the callback is final.
          if (synced) options.onSynced?.();
        },
        (error: unknown) => {
          running = null;
          throw error;
        },
      );
      await running;
      return status();
    },
  };
}

/** When a sync happened, for a status line: "just now", "5 min ago", "3 h ago" or the date. */
export function describeSyncTime(at: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000);
  if (Number.isNaN(minutes)) return 'at an unknown time';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${String(minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${String(hours)} h ago`;
  return `on ${at.slice(0, 10)}`;
}

/** The one line the sidebar or the Today screen shows about the sync. */
export function syncSummary(
  status: { folder: string | null; lastSync: LastSync | null; running: boolean },
  now: Date,
): { tone: 'off' | 'ok' | 'problem'; text: string } {
  if (status.folder === null) return { tone: 'off', text: 'Sync is not set up' };
  if (status.running) return { tone: 'ok', text: 'Syncing…' };
  if (status.lastSync === null) return { tone: 'off', text: 'Not synced yet' };
  if (!status.lastSync.ok) return { tone: 'problem', text: 'Sync failed: see Settings' };
  return { tone: 'ok', text: `Synced ${describeSyncTime(status.lastSync.at, now)}` };
}

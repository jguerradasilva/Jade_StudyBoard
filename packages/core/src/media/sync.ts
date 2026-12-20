// The media files of the cards in the sync folder (ADR 030). The sync file carries what each
// card says about its media; the files themselves sit beside it, in a `media` subfolder, under
// the names they have on every device (`<sha256>.<format>`). After the data is merged, a device
// puts there what the folder lacks and takes from there what its cards name.
//
// Nothing is ever removed from the folder: a device cannot know that no other device still
// needs a file. Removing the subfolder by hand is safe; each device puts back what it uses.
import type { DbContext } from '../db/database';
import type { MediaStore } from '../ports';
import { MEDIA_LIMITS, mediaFileName, sniffMediaFormats, type MediaFile } from '../schema/media';
import { listMediaInUse, sha256Hex } from './files';

/** The name of the subfolder, in every sync folder. */
export const SYNC_MEDIA_FOLDER = 'media';

/** The `media` subfolder of a sync folder, as the platform reaches it. */
export interface SyncMediaAccess {
  /** The files of the subfolder with their sizes. No subfolder yet: an empty list. */
  list: (folder: string) => Promise<{ name: string; bytes: number }[]>;
  read: (folder: string, name: string) => Promise<Uint8Array>;
  /** Makes the subfolder when it is not there. */
  write: (folder: string, name: string, bytes: Uint8Array) => Promise<void>;
}

export interface MediaSyncCounts {
  /** Files this device took from the folder. */
  received: number;
  /** Files this device put in the folder. */
  sent: number;
  /** Files the cards name that are neither here nor (whole) in the folder yet. */
  waiting: number;
}

/** True when the bytes are the file the card describes: its length, its hash and its format. */
function isTheFile(file: MediaFile, bytes: Uint8Array): boolean {
  return (
    bytes.length === file.bytes &&
    sniffMediaFormats(bytes.subarray(0, 16)).includes(file.format) &&
    sha256Hex(bytes) === file.sha256
  );
}

/**
 * Brings the media files of this device and of the folder in step, one file at a time. A file
 * that cannot be read or written now, or that is still being uploaded by another device (it
 * does not match its name yet), is left for the next sync and counted as waiting. A device that
 * has the file writes it again over a copy of another length.
 */
export async function syncMediaFiles(
  context: DbContext,
  input: { folder: string; access: SyncMediaAccess; store: MediaStore },
): Promise<MediaSyncCounts> {
  const { folder, access, store } = input;
  const counts: MediaSyncCounts = { received: 0, sent: 0, waiting: 0 };
  const wanted = listMediaInUse(context);
  if (wanted.length === 0) return counts;

  const inFolder = new Map<string, number>();
  for (const entry of await access.list(folder)) inFolder.set(entry.name, entry.bytes);

  for (const file of wanted) {
    const name = mediaFileName(file);
    const here = await store.has(file);
    const there = inFolder.get(name);
    try {
      if (here && there !== file.bytes) {
        // Not in the folder, or there with another length: a write that failed half way leaves
        // such a file under the final name, and only a device with the whole file can repair it.
        await access.write(folder, name, await store.read(file));
        counts.sent += 1;
      } else if (!here && there !== undefined) {
        // The size is checked before the read: a file of another length is not the one.
        const bytes =
          there === file.bytes && there <= MEDIA_LIMITS.maxFileBytes
            ? await access.read(folder, name)
            : null;
        if (bytes !== null && isTheFile(file, bytes)) {
          await store.write(file, bytes);
          counts.received += 1;
        } else {
          counts.waiting += 1;
        }
      } else if (!here) {
        counts.waiting += 1;
      }
    } catch {
      counts.waiting += 1;
    }
  }
  return counts;
}

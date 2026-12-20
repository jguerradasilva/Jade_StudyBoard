// The files the user saves and opens (F17): an export goes to the share sheet, where the user
// picks Drive, Files or an app; an import comes from the system file picker.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';

const JSON_TYPE = 'application/json';
const ZIP_TYPE = 'application/zip';
/** What a file manager may call an export file or a package. */
const IMPORT_TYPES = [
  JSON_TYPE,
  'text/plain',
  ZIP_TYPE,
  'application/x-zip-compressed',
  'application/octet-stream',
];

/** A new, empty folder of the cache: what was there is from an earlier export or import. */
function freshFolder(name: string): Directory {
  const folder = new Directory(Paths.cache, name);
  if (folder.exists) folder.delete();
  folder.create();
  return folder;
}

/**
 * Writes the text to a file of the app's cache and offers it in the share sheet. The file stays
 * until the next export, as the receiving app may read it after the sheet closes.
 */
export async function shareTextFile(fileName: string, text: string): Promise<void> {
  const file = new File(freshFolder('exports'), fileName);
  file.create();
  await file.write(text);
  await shareAsync(file.uri, { mimeType: JSON_TYPE, dialogTitle: fileName });
}

/**
 * Writes a package (ADR 030) to a file of the cache, piece by piece as `write` hands them over,
 * and offers it in the share sheet. A package that fails half way is not offered.
 */
export async function sharePackage<Result>(
  fileName: string,
  write: (sink: (chunk: Uint8Array) => Promise<void>) => Promise<Result>,
): Promise<Result> {
  const file = new File(freshFolder('exports'), fileName);
  file.create();
  const handle = file.open(FileMode.WriteOnly);
  let result: Result;
  try {
    result = await write((chunk) => handle.writeBytes(chunk));
  } catch (error) {
    handle.close();
    file.delete();
    throw error;
  }
  handle.close();
  await shareAsync(file.uri, { mimeType: ZIP_TYPE, dialogTitle: fileName });
  return result;
}

/** A file read by ranges, as core reads an export file or a package. */
export interface OpenedImport {
  size: number;
  read: (offset: number, length: number) => Promise<Uint8Array>;
  close: () => void;
}

/**
 * An export file or a package the user picks. It is copied to the cache first: a file of a cloud
 * drive cannot be read by ranges where it is, and a package is too large to hold in memory.
 * Null: the user closed the picker.
 */
export async function openImportFile(): Promise<OpenedImport | null> {
  const picked = await File.pickFileAsync({ mimeTypes: IMPORT_TYPES });
  if (picked.canceled) return null;
  const folder = freshFolder('imports');
  const copy = new File(folder, 'import');
  await picked.result.copy(copy);
  const handle = copy.open(FileMode.ReadOnly);
  return {
    size: handle.size ?? copy.size,
    read: (offset, length) => {
      handle.offset = offset;
      return handle.readBytes(length);
    },
    close: () => {
      handle.close();
      if (folder.exists) folder.delete();
    },
  };
}

export type PickedMedia =
  { ok: true; name: string; bytes: Uint8Array } | { ok: false; reason: 'too-large' };

/** A video or audio file the user picks, whole. Null: the user closed the picker. */
export async function pickMediaFile(maxBytes: number): Promise<PickedMedia | null> {
  const picked = await File.pickFileAsync({ mimeTypes: ['video/*', 'audio/*'] });
  if (picked.canceled) return null;
  const file = picked.result;
  if (file.size > maxBytes) return { ok: false, reason: 'too-large' };
  const bytes = await file.bytes();
  // The size may be unknown before the file is read.
  if (bytes.length > maxBytes) return { ok: false, reason: 'too-large' };
  return { ok: true, name: file.name, bytes };
}

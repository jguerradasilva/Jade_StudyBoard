// The files the user saves and opens (F17): an export goes to the share sheet, where the user
// picks Drive, Files or an app; an import comes from the system file picker.
import { Directory, File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';

const JSON_TYPE = 'application/json';

/**
 * Writes the text to a file of the app's cache and offers it in the share sheet. The file stays
 * until the next export, as the receiving app may read it after the sheet closes.
 */
export async function shareTextFile(fileName: string, text: string): Promise<void> {
  const folder = new Directory(Paths.cache, 'exports');
  if (folder.exists) folder.delete();
  folder.create();
  const file = new File(folder, fileName);
  file.create();
  await file.write(text);
  await shareAsync(file.uri, { mimeType: JSON_TYPE, dialogTitle: fileName });
}

export type OpenedFile = { ok: true; text: string } | { ok: false; tooLarge: true };

/** A JSON file the user picks, as text. Null: the user closed the picker. */
export async function openTextFile(maxBytes: number): Promise<OpenedFile | null> {
  const picked = await File.pickFileAsync({ mimeTypes: [JSON_TYPE, 'text/plain'] });
  if (picked.canceled) return null;
  const file = picked.result;
  if (file.size > maxBytes) return { ok: false, tooLarge: true };
  const text = await file.text();
  // The size may be unknown before the file is read.
  if (text.length > maxBytes) return { ok: false, tooLarge: true };
  return { ok: true, text };
}

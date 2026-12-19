// The files the user saves and opens (F17): an export goes to the share sheet, where the user
// picks Drive, Files or an app; an import comes from the system file picker.
import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';

const JSON_TYPE = 'application/json';

/** Writes the text to a file of the app's cache and offers it in the share sheet. */
export async function shareTextFile(fileName: string, text: string): Promise<void> {
  const file = new File(Paths.cache, fileName);
  if (file.exists) file.delete();
  file.create();
  await file.write(text);
  try {
    await shareAsync(file.uri, { mimeType: JSON_TYPE, dialogTitle: fileName });
  } finally {
    // The share sheet has its own copy once it returns.
    if (file.exists) file.delete();
  }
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

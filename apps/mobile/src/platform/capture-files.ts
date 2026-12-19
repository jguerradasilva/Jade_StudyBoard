// The screenshot of a capture whose drafts wait for a decision, kept in the app's own files so
// Regenerate can send it again (F20). It goes once the drafts are saved or discarded, or with its
// collection. Nothing here leaves the phone; Android backups leave the cache out.
import { Directory, File, Paths } from 'expo-file-system';

const folder = () => new Directory(Paths.cache, 'captures');
const fileOf = (captureId: string) => new File(folder(), `${captureId}.jpg.b64`);

export async function saveScreenshot(captureId: string, base64: string): Promise<void> {
  const dir = folder();
  if (!dir.exists) dir.create({ intermediates: true });
  const file = fileOf(captureId);
  if (file.exists) file.delete();
  file.create();
  await file.write(base64);
}

/** The screenshot in base64, or null when there is none (any more). */
export async function loadScreenshot(captureId: string): Promise<string | null> {
  const file = fileOf(captureId);
  return file.exists ? file.text() : null;
}

export function removeCaptureFiles(captureId: string): void {
  const file = fileOf(captureId);
  if (file.exists) file.delete();
}

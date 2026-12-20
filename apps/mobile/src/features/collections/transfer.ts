// Export and import of a collection (F17) on the phone: core builds and checks the file, the
// share sheet and the file picker move it.
import {
  exportCollection,
  importTooLargeIssue,
  importCollection,
  MAX_IMPORT_FILE_BYTES,
  type DbContext,
} from '@jade/core';

import { openTextFile, shareTextFile } from '../../platform/user-files';

export async function shareCollection(
  context: DbContext,
  collectionId: string,
  includeScheduling: boolean,
): Promise<{ cardCount: number; reviewCount: number }> {
  const exported = exportCollection(context, { collectionId, includeScheduling });
  // The phone does not write packages yet (ADR 030, the Android step): its export is the JSON
  // alone, in which the cards still name their media files.
  await shareTextFile(exported.fileName.replace(/\.zip$/, '.json'), exported.text);
  return { cardCount: exported.cardCount, reviewCount: exported.reviewCount };
}

export type PickedImport =
  | { status: 'cancelled' }
  | { status: 'refused'; issues: string[] }
  | { status: 'imported'; collectionId: string; name: string; cardCount: number };

/** Asks for an export file and imports it as a new collection (ADR 008). */
export async function importPickedFile(context: DbContext): Promise<PickedImport> {
  const opened = await openTextFile(MAX_IMPORT_FILE_BYTES);
  if (opened === null) return { status: 'cancelled' };
  if (!opened.ok) return { status: 'refused', issues: [importTooLargeIssue()] };
  const result = importCollection(context, opened.text);
  if (!result.ok) return { status: 'refused', issues: result.issues };
  return {
    status: 'imported',
    collectionId: result.collectionId,
    name: result.name,
    cardCount: result.cardCount,
  };
}

// Export and import of a collection (F17) on the phone: core builds and checks the file, the
// share sheet and the file picker move it. A collection whose cards have media files travels as
// a package (ADR 030); core writes and reads it, one file at a time.
import {
  exportCollection,
  importCollectionFile,
  writeCollectionPackage,
  type DbContext,
} from '@jade/core';

import { mediaStore } from '../../platform/media-store';
import { openImportFile, sharePackage, shareTextFile } from '../../platform/user-files';

export interface SharedCollection {
  cardCount: number;
  reviewCount: number;
  /** Media files the cards name, and how many of them this phone did not have to give. */
  mediaCount: number;
  missingMedia: number;
}

export async function shareCollection(
  context: DbContext,
  collectionId: string,
  includeScheduling: boolean,
): Promise<SharedCollection> {
  const exported = exportCollection(context, { collectionId, includeScheduling });
  const counts = { cardCount: exported.cardCount, reviewCount: exported.reviewCount };
  if (exported.mediaFiles.length === 0) {
    await shareTextFile(exported.fileName, exported.text);
    return { ...counts, mediaCount: 0, missingMedia: 0 };
  }
  const { missing } = await sharePackage(exported.fileName, (sink) =>
    writeCollectionPackage({
      text: exported.text,
      files: exported.mediaFiles,
      store: mediaStore,
      sink,
    }),
  );
  return { ...counts, mediaCount: exported.mediaFiles.length, missingMedia: missing };
}

export type PickedImport =
  | { status: 'cancelled' }
  | { status: 'refused'; issues: string[] }
  | {
      status: 'imported';
      collectionId: string;
      name: string;
      cardCount: number;
      /** Media files the cards name that did not come with the file. */
      missingMedia: number;
    };

/** Asks for an export file or a package and imports it as a new collection (ADR 008). */
export async function importPickedFile(context: DbContext): Promise<PickedImport> {
  const opened = await openImportFile();
  if (opened === null) return { status: 'cancelled' };
  try {
    const result = await importCollectionFile(context, { source: opened, store: mediaStore });
    if (!result.ok) return { status: 'refused', issues: result.issues };
    return {
      status: 'imported',
      collectionId: result.collectionId,
      name: result.name,
      cardCount: result.cardCount,
      missingMedia: result.missingMedia,
    };
  } finally {
    opened.close();
  }
}

/** The screen of a collection just imported, told what its file lacked. */
export function importedRoute(imported: { collectionId: string; missingMedia: number }): string {
  const route = `/collection/${imported.collectionId}`;
  return imported.missingMedia > 0
    ? `${route}?missingMedia=${String(imported.missingMedia)}`
    : route;
}

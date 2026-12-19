// The package of a collection with media (ADR 030): a zip with `collection.json`, the export
// file of the collection, and `media/<sha256>.<format>`, the files its cards name.
import { coreMessages } from '../i18n/index';
import type { MediaFileRef, MediaStore } from '../ports';
import {
  MEDIA_LIMITS,
  mediaFileName,
  mediaFormatOfName,
  sniffMediaFormats,
  type MediaFile,
} from '../schema/media';
import { sha256Hex } from './files';
import {
  createZipWriter,
  readZipDirectory,
  readZipEntry,
  utf8Decode,
  ZipFormatError,
  ZipTooLargeError,
  type ZipSource,
} from './zip';

export const PACKAGE_JSON_NAME = 'collection.json';
export const PACKAGE_MEDIA_DIR = 'media/';

/** Thrown when a package would pass what a zip without zip64 can hold. */
export class PackageTooLargeError extends Error {
  constructor() {
    super(coreMessages().media.packageTooLarge);
    this.name = 'PackageTooLargeError';
  }
}

/**
 * Writes the package to `sink`, one file at a time. A file that is not on this device (not
 * synced yet) is left out and counted: the cards still say what they had.
 */
export async function writeCollectionPackage(input: {
  /** The text of the export file. */
  text: string;
  files: readonly MediaFileRef[];
  store: MediaStore;
  sink: (chunk: Uint8Array) => Promise<void>;
}): Promise<{ written: number; missing: number }> {
  const zip = createZipWriter(input.sink);
  let written = 0;
  let missing = 0;
  try {
    await zip.add(PACKAGE_JSON_NAME, new TextEncoder().encode(input.text), { compress: true });
    for (const file of input.files) {
      if (!(await input.store.has(file))) {
        missing += 1;
        continue;
      }
      // Video and audio are compressed already: deflating them again only costs time.
      await zip.add(`${PACKAGE_MEDIA_DIR}${mediaFileName(file)}`, await input.store.read(file));
      written += 1;
    }
    await zip.end();
  } catch (error) {
    if (error instanceof ZipTooLargeError) throw new PackageTooLargeError();
    throw error;
  }
  return { written, missing };
}

export type OpenedPackage =
  | {
      ok: true;
      /** The text of `collection.json`. */
      text: string;
      /**
       * Stores the media files of the package that `wanted` names and this device lacks. Each
       * is checked against its name and its first bytes; one that is missing, too large or not
       * what it says is left out. Answers with how many of `wanted` are not on the device after.
       */
      storeMedia: (wanted: readonly MediaFile[], store: MediaStore) => Promise<{ missing: number }>;
    }
  | { ok: false; message: string };

/**
 * Opens a package. Nothing is stored by opening it. `maxJsonBytes` is the largest
 * `collection.json` that is read.
 */
export async function openCollectionPackage(
  source: ZipSource,
  maxJsonBytes: number,
): Promise<OpenedPackage> {
  const say = coreMessages().media;
  try {
    const entries = await readZipDirectory(source);
    // A package zipped again by hand often gains one folder around everything.
    const json =
      entries.find((entry) => entry.name === PACKAGE_JSON_NAME) ??
      entries.find((entry) => /^[^/]+\/collection\.json$/.test(entry.name));
    if (!json) return { ok: false, message: say.packageNoCollection };
    const prefix = json.name.slice(0, json.name.length - PACKAGE_JSON_NAME.length);
    const text = utf8Decode(await readZipEntry(source, json, maxJsonBytes));
    const byName = new Map(entries.map((entry) => [entry.name, entry]));

    return {
      ok: true,
      text,
      storeMedia: async (wanted, store) => {
        let missing = 0;
        for (const file of wanted) {
          if (await store.has(file)) continue;
          const entry = byName.get(`${prefix}${PACKAGE_MEDIA_DIR}${mediaFileName(file)}`);
          let bytes: Uint8Array | null = null;
          if (entry) {
            try {
              bytes = await readZipEntry(source, entry, MEDIA_LIMITS.maxFileBytes);
            } catch (error) {
              if (!(error instanceof ZipFormatError)) throw error;
            }
          }
          const format = mediaFormatOfName(mediaFileName(file));
          if (
            bytes === null ||
            format === null ||
            sha256Hex(bytes) !== file.sha256 ||
            !sniffMediaFormats(bytes.subarray(0, 16)).includes(format)
          ) {
            missing += 1;
            continue;
          }
          await store.write(file, bytes);
        }
        return { missing };
      },
    };
  } catch (error) {
    if (error instanceof ZipFormatError) return { ok: false, message: say.packageNotZip };
    throw error;
  }
}

/** True when a file starts as a zip does. An export file of plain JSON starts with "{". */
export function looksLikeZip(head: Uint8Array): boolean {
  return head[0] === 0x50 && head[1] === 0x4b && (head[2] === 0x03 || head[2] === 0x05);
}

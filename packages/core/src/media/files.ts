// The video and audio files of the cards (ADR 030): what is accepted, how a file gets its name,
// and which files are in use. The bytes live in the platform's `MediaStore`; the cards hold the
// descriptors.
import { sha256 } from '@noble/hashes/sha2.js';
import { and, isNotNull, isNull, or } from 'drizzle-orm';

import type { DbContext } from '../db/database';
import { cards } from '../db/schema';
import { coreMessages } from '../i18n/index';
import type { MediaFileRef, MediaStore } from '../ports';
import {
  MEDIA_LIMITS,
  mediaFileName,
  mediaFileSchema,
  mediaFormatOfName,
  mediaLinkSchema,
  sniffMediaFormats,
  type Media,
  type MediaFile,
  type MediaFormat,
  type MediaLink,
} from '../schema/media';

const HEX = '0123456789abcdef';

/** The SHA-256 of the bytes, in lowercase hex: the name a media file is kept under. */
export function sha256Hex(bytes: Uint8Array): string {
  let text = '';
  for (const byte of sha256(bytes)) text += `${HEX[byte >> 4] ?? ''}${HEX[byte & 15] ?? ''}`;
  return text;
}

export type MediaCheck = { ok: true; format: MediaFormat } | { ok: false; message: string };

/**
 * Whether a file can be attached to a card: its size, the format its name says and the format
 * its first bytes show, which must agree. `head` is the start of the file, twelve bytes or more.
 */
export function checkMediaFile(input: {
  name: string;
  bytes: number;
  head: Uint8Array;
}): MediaCheck {
  const say = coreMessages().media;
  if (input.bytes === 0) return { ok: false, message: say.fileEmpty };
  if (input.bytes > MEDIA_LIMITS.maxFileBytes) {
    return { ok: false, message: say.fileTooLarge(MEDIA_LIMITS.maxFileBytes / 1024 / 1024) };
  }
  const format = mediaFormatOfName(input.name);
  if (format === null) return { ok: false, message: say.fileNotMedia };
  if (!sniffMediaFormats(input.head).includes(format)) {
    return { ok: false, message: say.fileMismatch(format) };
  }
  return { ok: true, format };
}

export type MediaResult<T extends Media> = { ok: true; media: T } | { ok: false; message: string };

/** Keeps a file the user picked and answers with what a card says about it. */
export async function attachMediaFile(
  store: MediaStore,
  input: { name: string; bytes: Uint8Array },
): Promise<MediaResult<MediaFile>> {
  const checked = checkMediaFile({
    name: input.name,
    bytes: input.bytes.length,
    head: input.bytes.subarray(0, 16),
  });
  if (!checked.ok) return checked;
  const media = mediaFileSchema.parse({
    kind: 'file',
    format: checked.format,
    sha256: sha256Hex(input.bytes),
    bytes: input.bytes.length,
    // The name is for the user to recognise the file; a path is not part of it.
    name: (input.name.split(/[\\/]/).pop() ?? '').slice(-MEDIA_LIMITS.maxNameLength),
  });
  await store.write(media, input.bytes);
  return { ok: true, media };
}

/** Reads an address the user typed: a YouTube video or a media file on the web. */
export function readMediaLink(text: string): MediaResult<MediaLink> {
  const parsed = mediaLinkSchema.safeParse({ kind: 'link', url: text.trim() });
  if (parsed.success) return { ok: true, media: parsed.data };
  return { ok: false, message: coreMessages().media.linkNotAccepted };
}

/** The files named by the cards that are not deleted, each once. */
export function listMediaInUse(context: DbContext): MediaFile[] {
  const rows = context.db
    .select({ question: cards.questionMedia, explanation: cards.explanationMedia })
    .from(cards)
    .where(
      and(
        isNull(cards.deletedAt),
        or(isNotNull(cards.questionMedia), isNotNull(cards.explanationMedia)),
      ),
    )
    .all();
  const found = new Map<string, MediaFile>();
  for (const row of rows) {
    for (const item of [row.question, row.explanation]) {
      if (item?.kind === 'file') found.set(mediaFileName(item), item);
    }
  }
  return [...found.values()];
}

/**
 * Removes the files no card names: of deleted cards, of media that was replaced, and of an
 * attachment that was never saved. Run when the app starts, before any editor is open.
 * Answers with how many were removed.
 */
export async function sweepMediaFiles(context: DbContext, store: MediaStore): Promise<number> {
  const inUse = new Set(listMediaInUse(context).map(mediaFileName));
  let removed = 0;
  for (const file of await store.list()) {
    if (inUse.has(mediaFileName(file))) continue;
    await store.remove(file);
    removed += 1;
  }
  return removed;
}

/** A `MediaStore` in memory, for tests and for a run of the app without a data directory. */
export function createMemoryMediaStore(): MediaStore & { size: () => number } {
  const files = new Map<string, { ref: MediaFileRef; bytes: Uint8Array }>();
  return {
    has: (file) => Promise.resolve(files.has(mediaFileName(file))),
    read: (file) => {
      const found = files.get(mediaFileName(file));
      return found
        ? Promise.resolve(found.bytes)
        : Promise.reject(new Error(`no media file ${mediaFileName(file)}`));
    },
    write: (file, bytes) => {
      const name = mediaFileName(file);
      if (!files.has(name)) {
        files.set(name, { ref: { sha256: file.sha256, format: file.format }, bytes });
      }
      return Promise.resolve();
    },
    remove: (file) => {
      files.delete(mediaFileName(file));
      return Promise.resolve();
    },
    list: () => Promise.resolve([...files.values()].map((entry) => entry.ref)),
    size: () => files.size,
  };
}

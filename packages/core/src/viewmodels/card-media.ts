// The media of a card (ADR 030), without any screen: how a screen sets it and what it needs to
// play it. Both apps go through these; each brings its own player and its own `MediaStore`.
import type { DbContext } from '../db/database';
import { RecordNotFoundError } from '../db/errors';
import { setCardMedia } from '../db/repositories/cards';
import { coreMessages } from '../i18n/index';
import { attachMediaFile } from '../media/files';
import type { MediaStore } from '../ports';
import type { Card } from '../schema/card';
import {
  linkPlayerOf,
  MEDIA_LIMITS,
  mediaFileName,
  mediaSchema,
  mediaTypeOf,
  type Media,
  type MediaSide,
  type MediaType,
} from '../schema/media';

export type CardMediaResult = { ok: true; card: Card } | { ok: false; message: string };

/**
 * Sets the media of the question or of the explanation of a saved card, or removes it (`null`).
 * A file is attached first (`attachMediaFile`): a card never names a file this device lacks
 * because of an edit made here.
 */
export async function saveCardMedia(
  context: DbContext,
  store: MediaStore,
  input: { cardId: string; side: MediaSide; media: Media | null },
): Promise<CardMediaResult> {
  const say = coreMessages().media;
  const parsed = mediaSchema.nullable().safeParse(input.media);
  if (!parsed.success) return { ok: false, message: say.linkNotAccepted };
  const media = parsed.data;
  if (media?.kind === 'file' && !(await store.has(media))) {
    return { ok: false, message: say.fileGone };
  }
  try {
    return { ok: true, card: setCardMedia(context, input.cardId, input.side, media) };
  } catch (error) {
    if (error instanceof RecordNotFoundError)
      return { ok: false, message: coreMessages().cardGone };
    throw error;
  }
}

/** A file the user picked, as the app's file picker hands it over. */
export type PickedMediaFile =
  | { ok: true; name: string; bytes: Uint8Array }
  /** Larger than the picker was told to read. */
  | { ok: false; reason: 'too-large' };

/** Keeps a picked file and sets it as the media of one side of a saved card. */
export async function attachCardMedia(
  context: DbContext,
  store: MediaStore,
  input: { cardId: string; side: MediaSide; picked: PickedMediaFile },
): Promise<CardMediaResult> {
  if (!input.picked.ok) {
    return {
      ok: false,
      message: coreMessages().media.fileTooLarge(MEDIA_LIMITS.maxFileBytes / 1024 / 1024),
    };
  }
  const attached = await attachMediaFile(store, input.picked);
  if (!attached.ok) return attached;
  return saveCardMedia(context, store, {
    cardId: input.cardId,
    side: input.side,
    media: attached.media,
  });
}

/** What a screen needs to play one media item. */
export type MediaPlayerView =
  /** A file of the app: `fileName` is its name in the media store, `label` the user's name. */
  | { kind: 'file'; type: MediaType; fileName: string; label: string; size: string }
  /** A YouTube video: played from `embedUrl`, in an isolated view, when the user asks. */
  | { kind: 'youtube'; videoId: string; embedUrl: string; url: string }
  /** A video or audio file on the web. */
  | { kind: 'remote'; type: MediaType; url: string };

export function mediaPlayerOf(media: Media): MediaPlayerView {
  if (media.kind === 'file') {
    return {
      kind: 'file',
      type: mediaTypeOf(media.format),
      fileName: mediaFileName(media),
      label: media.name,
      size: describeBytes(media.bytes),
    };
  }
  const player = linkPlayerOf(media.url);
  // A stored link always has a player (the schema checks); an address it cannot read any more
  // is shown as a video to open.
  if (player === null) return { kind: 'remote', type: 'video', url: media.url };
  return player.player === 'youtube'
    ? { kind: 'youtube', videoId: player.videoId, embedUrl: player.embedUrl, url: media.url }
    : { kind: 'remote', type: player.type, url: player.url };
}

/** A size for a person: "840 KB", "12.4 MB". */
export function describeBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

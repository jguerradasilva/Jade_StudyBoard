// Video and audio on a card (ADR 030): what an item is, which files and links are accepted, and
// how a link is played. The bytes of a file never pass through here; see `media/`.
import { z } from 'zod';

import { LIMITS } from './common';
import { coreMessages } from '../i18n/index';

/** The file formats a card can carry. The first two are video, the others audio. */
export const MEDIA_FORMATS = ['mp4', 'webm', 'mp3', 'm4a', 'ogg', 'wav'] as const;
export type MediaFormat = (typeof MEDIA_FORMATS)[number];
export type MediaType = 'video' | 'audio';

const VIDEO_FORMATS: readonly MediaFormat[] = ['mp4', 'webm'];

export const MEDIA_LIMITS = {
  /** A clip for a card, not a lecture: a longer video is better as a link. */
  maxFileBytes: 50 * 1024 * 1024,
  maxNameLength: 200,
} as const;

export const MEDIA_CONTENT_TYPES: Record<MediaFormat, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
};

export function mediaTypeOf(format: MediaFormat): MediaType {
  return VIDEO_FORMATS.includes(format) ? 'video' : 'audio';
}

function isMediaFormat(text: string): text is MediaFormat {
  return (MEDIA_FORMATS as readonly string[]).includes(text);
}

/** The format an address or a file name ends in, or null. */
export function mediaFormatOfName(name: string): MediaFormat | null {
  const match = /\.([a-z0-9]{2,4})$/i.exec(name);
  const extension = match?.[1]?.toLowerCase();
  return extension !== undefined && isMediaFormat(extension) ? extension : null;
}

/** A file kept by the app, named by the SHA-256 of its bytes. */
export const mediaFileSchema = z.object({
  kind: z.literal('file'),
  format: z.enum(MEDIA_FORMATS),
  sha256: z.string().regex(/^[0-9a-f]{64}$/, { error: 'must be a SHA-256 in lowercase hex' }),
  bytes: z.number().int().min(1).max(MEDIA_LIMITS.maxFileBytes),
  /** The name the file had when it was attached, for the user to recognise it. */
  name: z.string().max(MEDIA_LIMITS.maxNameLength),
});

/**
 * The address a player names as its `Referer` when it embeds YouTube: that player asks every app
 * that embeds it for one (ADR 030). It names the app and nothing of the user.
 */
export const MEDIA_PLAYER_REFERRER = 'https://io.github.jguerradasilva.jadeflashcards';

/** How a link is played. */
export type LinkPlayer =
  /** The embed page of YouTube, on its domain without cookies. */
  | { player: 'youtube'; videoId: string; embedUrl: string }
  /** An address of a media file, played by the system's own player. */
  | { player: 'file'; type: MediaType; url: string };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/** "90", "90s", "1m30s", "1h2m3s" → seconds. Null for anything else. */
function startSeconds(text: string | null): number | null {
  if (text === null) return null;
  const match = /^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s?)?$/.exec(text);
  if (!match || text === '') return null;
  const [hours, minutes, seconds] = [match[1], match[2], match[3]].map((part) =>
    part === undefined ? 0 : Number(part),
  );
  const total = (hours ?? 0) * 3600 + (minutes ?? 0) * 60 + (seconds ?? 0);
  return total > 0 && total < 24 * 3600 ? total : null;
}

function youtubeIdOf(url: URL): string | null {
  if (url.hostname === 'youtu.be') return url.pathname.slice(1).split('/')[0] ?? null;
  if (!YOUTUBE_HOSTS.has(url.hostname)) return null;
  if (url.pathname === '/watch') return url.searchParams.get('v');
  const match = /^\/(?:embed|shorts|live|v)\/([^/]+)/.exec(url.pathname);
  return match?.[1] ?? null;
}

/**
 * How the app plays an address, or null when it is not one the app accepts: HTTPS only, a
 * YouTube video in any of its usual forms, or an address that ends in a media extension.
 */
export function linkPlayerOf(address: string): LinkPlayer | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;

  const videoId = youtubeIdOf(url);
  if (videoId !== null) {
    if (!YOUTUBE_ID.test(videoId)) return null;
    const start = startSeconds(url.searchParams.get('t') ?? url.searchParams.get('start'));
    const query = new URLSearchParams({ rel: '0', playsinline: '1' });
    if (start !== null) query.set('start', String(start));
    return {
      player: 'youtube',
      videoId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?${query.toString()}`,
    };
  }

  const format = mediaFormatOfName(url.pathname);
  if (format === null) return null;
  return { player: 'file', type: mediaTypeOf(format), url: url.toString() };
}

/** An address the app plays on request (see `linkPlayerOf`). */
export const mediaLinkSchema = z.object({
  kind: z.literal('link'),
  url: z
    .string()
    .max(LIMITS.maxUrlLength)
    .refine((value) => linkPlayerOf(value) !== null, {
      error: () => coreMessages().media.linkNotAccepted,
    }),
});

export const mediaSchema = z.discriminatedUnion('kind', [mediaFileSchema, mediaLinkSchema]);

/** The media of a card: at most one item with the question and one with the explanation. */
export const cardMediaSchema = z.object({
  question: mediaSchema.nullable(),
  explanation: mediaSchema.nullable(),
});

export type MediaFile = z.infer<typeof mediaFileSchema>;
export type MediaLink = z.infer<typeof mediaLinkSchema>;
export type Media = z.infer<typeof mediaSchema>;
export type CardMedia = z.infer<typeof cardMediaSchema>;
export type MediaSide = keyof CardMedia;

export const MEDIA_SIDES: readonly MediaSide[] = ['question', 'explanation'];

/** A card with nothing attached. A new object each time: callers may fill it. */
export function noMedia(): CardMedia {
  return { question: null, explanation: null };
}

export function hasMedia(media: CardMedia | undefined): boolean {
  return media !== undefined && (media.question !== null || media.explanation !== null);
}

/** The files of a card's media, links left out. */
export function mediaFilesOf(media: CardMedia | undefined): MediaFile[] {
  if (!media) return [];
  return MEDIA_SIDES.map((side) => media[side]).filter(
    (item): item is MediaFile => item?.kind === 'file',
  );
}

/** `<sha256>.<format>`: the name of a file in the media directory, in a package and in the sync folder. */
export function mediaFileName(file: Pick<MediaFile, 'sha256' | 'format'>): string {
  return `${file.sha256}.${file.format}`;
}

/** The reverse of `mediaFileName`, or null for any other name. */
export function parseMediaFileName(name: string): Pick<MediaFile, 'sha256' | 'format'> | null {
  const match = /^([0-9a-f]{64})\.([a-z0-9]{2,4})$/.exec(name);
  const [sha256, format] = [match?.[1], match?.[2]];
  if (sha256 === undefined || format === undefined || !isMediaFormat(format)) return null;
  return { sha256, format };
}

const ascii = (bytes: Uint8Array, from: number, text: string): boolean => {
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[from + index] !== text.charCodeAt(index)) return false;
  }
  return true;
};

/**
 * The container a file is in, read from its first bytes (twelve are enough): the family of
 * formats it can be. An extension alone says nothing about what a file holds.
 */
export function sniffMediaFormats(head: Uint8Array): readonly MediaFormat[] {
  // ISO base media: "ftyp" after the box size. An .m4a is the same container with audio only.
  if (ascii(head, 4, 'ftyp')) return ['mp4', 'm4a'];
  // EBML, the container of WebM.
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return ['webm'];
  if (ascii(head, 0, 'OggS')) return ['ogg'];
  if (ascii(head, 0, 'RIFF') && ascii(head, 8, 'WAVE')) return ['wav'];
  // An ID3 tag, or the sync word of an MPEG audio frame.
  if (ascii(head, 0, 'ID3')) return ['mp3'];
  if (head[0] === 0xff && head[1] !== undefined && (head[1] & 0xe0) === 0xe0) return ['mp3'];
  return [];
}

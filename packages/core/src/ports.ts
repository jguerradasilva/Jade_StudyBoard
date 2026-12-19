/**
 * Capabilities that core needs from the platform. The apps provide them; core never reaches for
 * a global clock or a global source of randomness, so every rule can be tested with fixed values.
 */

import type { MediaFormat } from './schema/media';

export interface Clock {
  now(): Date;
}

export interface RandomSource {
  /** Cryptographically strong random bytes. */
  bytes(length: number): Uint8Array;
}

/** The part of an `AbortSignal` that core looks at. Core only passes the signal on. */
export interface CancelSignal {
  readonly aborted: boolean;
}

/**
 * The `fetch` of the platform. Core hands it to the Anthropic SDK and uses it for the requests
 * to the other providers (ADR 028), so the Android app can supply a `fetch` that can read a
 * response as a stream.
 */
export type PlatformFetch = (input: never, init?: never) => Promise<unknown>;

/** A media file by what names it: the SHA-256 of its bytes and its format (ADR 030). */
export interface MediaFileRef {
  sha256: string;
  format: MediaFormat;
}

/**
 * Where the video and audio files of the cards are kept on this device (ADR 030): a directory
 * of the app's data on both apps. A file is at most `MEDIA_LIMITS.maxFileBytes`, so it is read
 * and written whole.
 */
export interface MediaStore {
  has(file: MediaFileRef): Promise<boolean>;
  /** Rejects when the file is not there. */
  read(file: MediaFileRef): Promise<Uint8Array>;
  /** Writing a file that is there already changes nothing: the name says what it holds. */
  write(file: MediaFileRef, bytes: Uint8Array): Promise<void>;
  /** Removing a file that is not there is not an error. */
  remove(file: MediaFileRef): Promise<void>;
  list(): Promise<MediaFileRef[]>;
}

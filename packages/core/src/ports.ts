/**
 * Capabilities that core needs from the platform. The apps provide them; core never reaches for
 * a global clock or a global source of randomness, so every rule can be tested with fixed values.
 */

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

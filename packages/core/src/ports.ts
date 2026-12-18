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

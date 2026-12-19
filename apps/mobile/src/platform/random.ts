// Randomness for ids (ULIDs) and for the shuffle of options: from the system's secure source,
// through expo-crypto, because Hermes has no `crypto.getRandomValues` of its own.
import type { RandomSource } from '@jade/core';
import { getRandomBytes } from 'expo-crypto';

export const systemRandom: RandomSource = { bytes: (length) => getRandomBytes(length) };

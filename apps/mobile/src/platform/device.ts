// The id of this device, recorded on every review (ADR 003). It is kept in the Android Keystore
// through expo-secure-store, outside the database: a database restored from a backup on a new
// phone does not bring the identity of the old one, and the new phone gets an id of its own.
import { deviceIdSchema } from '@jade/core';
import { getItem, setItem } from 'expo-secure-store';

const KEY = 'jade.deviceId';

/** The stored id, or a new one made with `newId` and stored. A stored value that is not an id is replaced. */
export function readOrCreateDeviceId(newId: () => string): string {
  const stored = deviceIdSchema.safeParse(getItem(KEY));
  if (stored.success) return stored.data;
  const deviceId = deviceIdSchema.parse(newId());
  setItem(KEY, deviceId);
  return deviceId;
}

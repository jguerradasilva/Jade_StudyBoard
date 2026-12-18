// The id of this device, recorded on every review (ADR 003). It lives in a file of its own,
// outside the database, so a database that is copied or restored on another machine does not
// bring the identity of the first one with it.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { deviceIdSchema } from '@jade/core';
import { z } from 'zod';

const fileSchema = z.object({ deviceId: deviceIdSchema });

/**
 * Reads the id from `file`, or makes one with `newId` and stores it. A file that cannot be read
 * as an id is replaced: the reviews already recorded keep the old id, which is harmless.
 */
export function readOrCreateDeviceId(file: string, newId: () => string): string {
  try {
    const stored = fileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    if (stored.success) return stored.data.deviceId;
  } catch {
    // No file yet, or not JSON: a new id is written below.
  }
  const deviceId = deviceIdSchema.parse(newId());
  mkdirSync(dirname(file), { recursive: true });
  // Written whole or not at all: a half-written file would mean a new identity on the next start.
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify({ deviceId })}\n`, { mode: 0o600 });
  renameSync(temporary, file);
  return deviceId;
}

// The database of the app: one file in the app's private storage, opened once.
import { tables } from '@jade/core';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { openDatabaseSync } from 'expo-sqlite';

import { systemRandom } from '../platform/random';
import { prepareDatabase, type ReadyDatabase } from './core-database';

export const DATABASE_NAME = 'jade.db';

export function openAppDatabase(): ReadyDatabase {
  const sqlite = openDatabaseSync(DATABASE_NAME);
  // Readers do not block the writer, and a crash cannot leave a half-written page behind.
  sqlite.execSync('PRAGMA journal_mode = WAL');
  return prepareDatabase(drizzle(sqlite, { schema: tables }), systemRandom);
}

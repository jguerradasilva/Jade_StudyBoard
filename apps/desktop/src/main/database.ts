import { randomBytes } from 'node:crypto';

import {
  configureConnection,
  createIdFactory,
  migrate,
  tables,
  type Clock,
  type DbContext,
  type RandomSource,
} from '@jade/core';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';

export const systemClock: Clock = { now: () => new Date() };

export const systemRandom: RandomSource = { bytes: (length) => randomBytes(length) };

export interface OpenDatabase {
  context: DbContext;
  /** Tags of the migrations that this start applied. */
  migrated: string[];
  close: () => void;
}

/**
 * Opens the database file (or creates it) and brings it to the current schema. Throws
 * `DatabaseTooNewError` when the file was written by a newer version of the app.
 */
export function openDatabase(file: string, clock: Clock = systemClock): OpenDatabase {
  const sqlite = new Database(file);
  try {
    // Readers do not block the writer, and a crash cannot leave a half-written page behind.
    sqlite.pragma('journal_mode = WAL');
    const db = drizzle(sqlite, { schema: tables });
    configureConnection(db);
    const migrated = migrate(db, clock);
    return {
      context: { db, clock, ids: createIdFactory(clock, systemRandom) },
      migrated,
      close: () => {
        sqlite.close();
      },
    };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}
